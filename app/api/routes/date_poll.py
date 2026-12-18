"""One active date poll per couple, with independent answers and atomic handoff to meeting creation."""

from datetime import date
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, BackgroundTasks, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, update
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import get_pair_for_user
from app.api.routes.meeting_sessions import create_meeting_session
from app.api.routes.together import Current, DB
from app.schemas import MeetingSessionCreate, MeetingSessionOut
from app.services import counterpart, local_today
from app.together_models import DatePoll

router = APIRouter(prefix="/together/poll", tags=["together"])
Choice = Literal["yes", "maybe", "no"]


class Option(BaseModel):
    started_on: date
    ended_on: date


class PollInput(BaseModel):
    options: list[Option] = Field(min_length=2, max_length=8)


class AdditionalDate(Option):
    revision: str = Field(min_length=32, max_length=32)


class Vote(BaseModel):
    revision: str = Field(min_length=32, max_length=32)
    index: int = Field(ge=0, lt=8)
    choice: Choice


class PollOut(PollInput):
    revision: str
    mine: list[Choice | None]
    partner: list[Choice | None]


class Confirm(MeetingSessionCreate):
    revision: str = Field(min_length=32, max_length=32)


def conflict() -> HTTPException:
    return HTTPException(409, "投票已经更新，请重新查看")


def present(row: DatePoll, uid: int, other: int) -> PollOut:
    def answers(key: int):
        return [row.votes.get(str(key), {}).get(str(i)) for i in range(len(row.options))]

    return PollOut(revision=row.revision, options=row.options, mine=answers(uid), partner=answers(other))


@router.get("")
def poll(user: Current, db: DB) -> PollOut | None:
    pair = get_pair_for_user(db, user.id)
    row = db.get(DatePoll, pair.id)
    return present(row, user.id, counterpart(pair, user).id) if row else None


@router.post("", status_code=201)
def start_poll(payload: PollInput, user: Current, db: DB) -> PollOut:
    pair = get_pair_for_user(db, user.id)
    options = payload.options
    if len({(o.started_on, o.ended_on) for o in options}) != len(options):
        raise HTTPException(422, "候选日期不能重复")
    if any(not local_today() <= o.started_on <= o.ended_on for o in options):
        raise HTTPException(422, "请检查候选日期")
    row = DatePoll(
        pair_id=pair.id, revision=uuid4().hex, options=payload.model_dump(mode="json")["options"], votes={}
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict() from None
    return present(row, user.id, counterpart(pair, user).id)


@router.post("/options")
def add_option(payload: AdditionalDate, user: Current, db: DB) -> PollOut:
    pair = get_pair_for_user(db, user.id)
    row = db.get(DatePoll, pair.id, with_for_update=True)
    if not row or row.revision != payload.revision:
        raise conflict()
    dates = payload.model_dump(mode="json", exclude={"revision"})
    if (
        dates in row.options
        or len(row.options) >= 8
        or not local_today() <= payload.started_on <= payload.ended_on
    ):
        raise HTTPException(422, "请检查候选日期")
    changed = db.execute(
        update(DatePoll)
        .where(
            DatePoll.pair_id == pair.id,
            DatePoll.revision == payload.revision,
        )
        .values(options=[*row.options, dates], revision=uuid4().hex)
    )
    if not changed.rowcount:
        raise conflict()
    db.commit()
    return present(row, user.id, counterpart(pair, user).id)


@router.put("")
def vote(payload: Vote, user: Current, db: DB) -> PollOut:
    pair = get_pair_for_user(db, user.id)
    row = db.get(DatePoll, pair.id, with_for_update=True)
    if not row or row.revision != payload.revision:
        raise conflict()
    if payload.index >= len(row.options):
        raise HTTPException(422, "没有这个候选日期")
    if row.options[payload.index]["started_on"] < local_today().isoformat():
        raise HTTPException(422, "这个日期已经过去了")
    key = str(user.id)
    votes = {**row.votes, key: {**row.votes.get(key, {}), str(payload.index): payload.choice}}
    changed = db.execute(
        update(DatePoll)
        .where(
            DatePoll.pair_id == pair.id,
            DatePoll.revision == payload.revision,
        )
        .values(votes=votes, revision=uuid4().hex)
    )
    if not changed.rowcount:
        raise conflict()
    db.commit()
    return present(row, user.id, counterpart(pair, user).id)


def consume(db: DB, pair_id: int, revision: str) -> None:
    removed = db.execute(delete(DatePoll).where(DatePoll.pair_id == pair_id, DatePoll.revision == revision))
    if not removed.rowcount:
        raise conflict()


@router.delete("/{revision}", status_code=204)
def cancel(revision: str, user: Current, db: DB) -> Response:
    consume(db, get_pair_for_user(db, user.id).id, revision)
    db.commit()
    return Response(status_code=204)


@router.post("/confirm")
def confirm(payload: Confirm, background: BackgroundTasks, user: Current, db: DB) -> MeetingSessionOut:
    pair = get_pair_for_user(db, user.id)
    row = db.get(DatePoll, pair.id, with_for_update=True)
    if not row or row.revision != payload.revision:
        raise conflict()
    dates = payload.model_dump(mode="json", include={"started_on", "ended_on"})
    if dates not in row.options or payload.started_on < local_today():
        raise HTTPException(422, "请选择仍然有效的候选日期")
    index = str(row.options.index(dates))
    if any(row.votes.get(str(uid), {}).get(index) != "yes" for uid in (pair.user_a_id, pair.user_b_id)):
        raise conflict()
    # The meeting route commits both changes together, preserving merge and notification rules.
    consume(db, pair.id, payload.revision)
    return create_meeting_session(payload, background, user, db)
