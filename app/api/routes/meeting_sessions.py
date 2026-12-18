"""Shared meeting dates for diary entries or invitations, merging, event classification and linked anniversaries.

Planning a brand-new meeting that has not ended yet sends email and optional push alerts (merges into an existing
meeting do not). Cancelling a meeting detaches its plan todos and clears their day/time; merging moves them onto the
surviving meeting. Rescheduling clears only slots outside the final merged dates. Lists batch event statistics.
"""

from datetime import datetime

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, get_pair_for_user
from app.core.database import get_db
from app.emailer import notify_meeting_planned
from app.web_push import notify_partner
from app.models import Event, MeetingSession, TodoItem, User
from app.together_models import Keepsake
from app.schemas import MeetingSessionCreate, MeetingSessionOut, MeetingSessionUpdate
from app.services import (
    MEETING_TZ,
    active_token_for_user,
    counterpart,
    ensure_pair_meeting_session,
    meeting_creation_key,
    meeting_ranges_overlap,
    meeting_event_stats,
    meeting_session_time_range,
    reconcile_pair_meeting_ranges,
)

router = APIRouter(prefix="/meeting-sessions", tags=["meeting-sessions"])


def _meeting_session_out(db: Session, meeting_session: MeetingSession) -> MeetingSessionOut:
    event_count = db.scalar(select(func.count(Event.id)).where(Event.meeting_session_id == meeting_session.id)) or 0
    started_at, ended_at = meeting_session_time_range(db, meeting_session.id)
    return MeetingSessionOut.model_validate(meeting_session).model_copy(
        update={"event_count": event_count, "started_at": started_at, "ended_at": ended_at}
    )


@router.get("", response_model=list[MeetingSessionOut])
def list_meeting_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[MeetingSessionOut]:
    pair = get_pair_for_user(db, current_user.id)
    sessions = db.execute(select(MeetingSession).where(MeetingSession.pair_id == pair.id)).scalars().all()
    stats = meeting_event_stats(db, pair.id)
    result = []
    for meeting in sessions:
        count, start, end = stats.get(meeting.id, (0, None, None))
        result.append(MeetingSessionOut.model_validate(meeting).model_copy(
            update={"event_count": count, "started_at": start, "ended_at": end}
        ))
    return sorted(result, key=lambda item: (item.started_at or item.created_at, item.created_at, item.id), reverse=True)


@router.post("", response_model=MeetingSessionOut, status_code=status.HTTP_201_CREATED)
def create_meeting_session(
    payload: MeetingSessionCreate,
    background: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MeetingSessionOut:
    pair = get_pair_for_user(db, current_user.id)
    if payload.started_on > payload.ended_on:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Meeting start date must not be after end date")
    meeting_session = MeetingSession(
        pair_id=pair.id,
        title=payload.title,
        started_on=payload.started_on,
        ended_on=payload.ended_on,
        created_by_id=current_user.id,
    )
    db.add(meeting_session)
    db.flush()
    candidates = db.execute(select(MeetingSession).where(MeetingSession.pair_id == pair.id)).scalars().all()
    overlapping = [candidate for candidate in candidates if meeting_ranges_overlap(candidate, meeting_session)]
    canonical_id = min(overlapping, key=meeting_creation_key).id
    is_new = canonical_id == meeting_session.id
    reconcile_pair_meeting_ranges(db, pair.id)
    db.commit()
    canonical = db.get(MeetingSession, canonical_id)
    if canonical is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Meeting merge failed")
    if payload.purpose == "plan" and is_new and canonical.ended_on is not None and canonical.ended_on >= datetime.now(MEETING_TZ).date():
        partner = counterpart(pair, current_user)
        background.add_task(notify_partner, partner.id, f"/todo?meeting={canonical.id}")
        background.add_task(
            notify_meeting_planned,
            recipient_email=partner.email,
            recipient_name=partner.display_name,
            recipient_token=active_token_for_user(db, partner.id),
            actor_name=current_user.display_name,
            meeting_id=canonical.id,
            meeting_title=canonical.title,
            started_on=canonical.started_on,
            ended_on=canonical.ended_on,
        )
    return _meeting_session_out(db, canonical)


@router.patch("/{session_id}", response_model=MeetingSessionOut)
def update_meeting_session(
    session_id: int,
    payload: MeetingSessionUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MeetingSessionOut:
    pair = get_pair_for_user(db, current_user.id)
    meeting_session = ensure_pair_meeting_session(db, session_id, pair)
    updates = payload.model_dump(exclude_unset=True)
    if updates.get("started_on"):
        db.execute(update(Keepsake).where(Keepsake.meeting_id == session_id).values(day=updates["started_on"]))
    next_started_on = updates.get("started_on", meeting_session.started_on)
    next_ended_on = updates.get("ended_on", meeting_session.ended_on)
    if next_started_on is None or next_ended_on is None or next_started_on > next_ended_on:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Meeting date range is invalid")
    for field, value in updates.items():
        setattr(meeting_session, field, value)
    db.flush()
    candidates = db.execute(select(MeetingSession).where(MeetingSession.pair_id == pair.id)).scalars().all()
    overlapping = [candidate for candidate in candidates if meeting_ranges_overlap(candidate, meeting_session)]
    canonical_id = min(overlapping, key=meeting_creation_key).id
    remaining = reconcile_pair_meeting_ranges(db, pair.id)
    canonical = next((meeting for meeting in remaining if meeting.id == canonical_id), None)
    if canonical is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Meeting merge failed")
    if "started_on" in updates or "ended_on" in updates:
        db.execute(
            TodoItem.__table__.update()
            .where(
                TodoItem.meeting_session_id == canonical.id,
                ~TodoItem.scheduled_on.between(canonical.started_on, canonical.ended_on),
            )
            .values(scheduled_on=None, start_minute=None, end_minute=None)
        )
    db.commit()
    return _meeting_session_out(db, canonical)


@router.delete("/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_meeting_session(
    session_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    pair = get_pair_for_user(db, current_user.id)
    meeting_session = ensure_pair_meeting_session(db, session_id, pair)
    db.execute(
        TodoItem.__table__.update()
        .where(TodoItem.meeting_session_id == meeting_session.id)
        .values(meeting_session_id=None, scheduled_on=None, start_minute=None, end_minute=None)
    )
    db.execute(delete(Keepsake).where(Keepsake.meeting_id == meeting_session.id))
    db.delete(meeting_session)
    db.flush()
    reconcile_pair_meeting_ranges(db, pair.id)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
