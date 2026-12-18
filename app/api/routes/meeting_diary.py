"""Save, correct and summarize a pair's meeting notes and private photos across multiple visits."""

from dataclasses import asdict
from datetime import date, datetime, time, timezone
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select, update

from app.api.dependencies import get_pair_for_user
from app.api.image_uploads import (
    discard_media_files,
    discard_media_on_error,
    save_uploaded_image,
)
from app.api.routes.together import Current, DB
from app.core.config import get_settings
from app.media_remote import remote_media_response
from app.meeting_notes import MeetingNote
from app.models import (
    Event,
    EventKind,
    Image,
    MeetingSession,
    Pair,
    VisibilityMode,
    utc_now,
)
from app.services import MEETING_TZ, local_today
from app.storage import (
    PRIVATE_MEDIA_CACHE_HEADERS,
    MediaStorageError,
    image_extension_for_mime,
    read_media_file,
)

router = APIRouter(prefix="/meeting-diary", tags=["meeting-diary"])
Topic = Literal["food", "play", "stay", "mood", "photo"]
TOPICS = {
    "food": "吃了什么",
    "play": "去了哪里",
    "stay": "住在哪里",
    "mood": "那时的心情",
    "photo": "照片",
}


class NoteOut(BaseModel):
    id: int
    author_id: int
    day: date
    topic: Topic
    body: str
    mood: str
    photo_count: int
    summary_id: int | None


class DiaryOut(BaseModel):
    notes: list[NoteOut]
    summary_id: int | None


def selected(
    db: DB, pair: Pair, meeting_id: int, *, write: bool = False
) -> MeetingSession:
    query = select(MeetingSession).where(
        MeetingSession.id == meeting_id, MeetingSession.pair_id == pair.id
    )
    if write:
        # SQLite ignores FOR UPDATE. Take its write lock before reading these notes.
        if db.get_bind().dialect.name == "sqlite":
            db.execute(
                update(MeetingSession)
                .where(
                    MeetingSession.id == meeting_id, MeetingSession.pair_id == pair.id
                )
                .values(updated_at=MeetingSession.updated_at)
            )
        query = query.with_for_update()
    meeting = db.scalar(query)
    if not meeting:
        raise HTTPException(404, "没有找到这次见面")
    if meeting.started_on is None or meeting.ended_on is None:
        raise HTTPException(409, "请先确定见面日期")
    return meeting


def rows(db: DB, meeting: MeetingSession, *, lock: bool = False) -> list[MeetingNote]:
    query = (
        select(MeetingNote)
        .where(
            MeetingNote.pair_id == meeting.pair_id,
            MeetingNote.day.between(meeting.started_on, meeting.ended_on),
        )
        .order_by(MeetingNote.day, MeetingNote.created_at, MeetingNote.id)
    )
    return list(db.scalars(query.with_for_update() if lock else query))


def describe(notes: list[MeetingNote]) -> DiaryOut:
    return DiaryOut(
        notes=[
            NoteOut(
                id=n.id,
                author_id=n.author_id,
                day=n.day,
                topic=n.topic,
                body=n.body,
                mood=n.mood,
                photo_count=len(n.photos),
                summary_id=n.summary_id,
            )
            for n in notes
        ],
        summary_id=next((n.summary_id for n in notes if n.summary_id), None),
    )


@router.get("/{meeting_id}")
def get_diary(meeting_id: int, user: Current, db: DB) -> DiaryOut:
    pair = get_pair_for_user(db, user.id)
    return describe(rows(db, selected(db, pair, meeting_id)))


@router.post("/{meeting_id}/notes", status_code=201)
def add_note(
    meeting_id: int,
    user: Current,
    db: DB,
    day: Annotated[date, Form()],
    topic: Annotated[Topic, Form()],
    request_id: Annotated[
        str, Form(min_length=8, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    ],
    body: Annotated[str, Form(max_length=1500)] = "",
    mood: Annotated[str, Form(max_length=20)] = "",
    photos: Annotated[list[UploadFile] | None, File()] = None,
) -> DiaryOut:
    pair = get_pair_for_user(db, user.id)
    body, mood = body.strip(), mood.strip()
    if not (body or mood or photos) or len(photos or []) > 6:
        raise HTTPException(422, "写点什么或选一张照片，每次最多六张")
    meeting = selected(db, pair, meeting_id, write=True)
    if not meeting.started_on <= day <= meeting.ended_on or day > local_today():
        raise HTTPException(422, "请选择这次见面中已经到来的日子")
    previous = db.scalar(
        select(MeetingNote)
        .where(
            MeetingNote.pair_id == pair.id,
            MeetingNote.author_id == user.id,
            MeetingNote.request_id == request_id,
        )
        .with_for_update()
    )
    if previous:
        if (
            previous.day,
            previous.topic,
            previous.body,
            previous.mood,
            len(previous.photos),
        ) != (day, topic, body, mood, len(photos or [])):
            raise HTTPException(409, "这次记录的内容已经变化")
        return describe(rows(db, meeting))

    def keys(mime: str) -> tuple[str, str]:
        base = f"meeting/images/{pair.id}/{uuid4().hex}"
        return base + image_extension_for_mime(mime), base + "-thumb.jpg"

    written: list[str] = []
    images = []
    with discard_media_on_error(db, written):
        for upload in photos or []:
            stored = save_uploaded_image(upload, keys)
            written.extend(stored.keys)
            images.append(asdict(stored))
        db.add(
            MeetingNote(
                pair_id=pair.id,
                author_id=user.id,
                day=day,
                topic=topic,
                body=body,
                mood=mood,
                request_id=request_id,
                photos=images,
            )
        )
        db.commit()
    return describe(rows(db, meeting))


class Correction(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    day: date
    topic: Topic
    body: str = Field(max_length=1500)
    mood: str = Field(max_length=20)


def editable(
    db: DB, user: Current, meeting: MeetingSession, note_id: int
) -> MeetingNote:
    note = db.scalar(
        select(MeetingNote)
        .where(
            MeetingNote.id == note_id,
            MeetingNote.author_id == user.id,
            MeetingNote.pair_id == meeting.pair_id,
            MeetingNote.day.between(meeting.started_on, meeting.ended_on),
        )
        .with_for_update()
    )
    if not note:
        raise HTTPException(404, "没有找到你的这段记录")
    if note.summary_id:
        raise HTTPException(409, "这段记录已汇总")
    return note


@router.patch("/{meeting_id}/notes/{note_id}")
def correct(
    meeting_id: int, note_id: int, payload: Correction, user: Current, db: DB
) -> DiaryOut:
    meeting = selected(db, get_pair_for_user(db, user.id), meeting_id, write=True)
    note = editable(db, user, meeting, note_id)
    if (
        not meeting.started_on <= payload.day <= meeting.ended_on
        or payload.day > local_today()
    ):
        raise HTTPException(422, "请选择这次见面中已经到来的日子")
    if not (payload.body or payload.mood or note.photos):
        raise HTTPException(422, "请留下一点内容")
    note.day, note.topic, note.body, note.mood = (
        payload.day,
        payload.topic,
        payload.body,
        payload.mood,
    )
    db.commit()
    return describe(rows(db, meeting))


@router.delete("/{meeting_id}/notes/{note_id}")
def remove(meeting_id: int, note_id: int, user: Current, db: DB) -> DiaryOut:
    meeting = selected(db, get_pair_for_user(db, user.id), meeting_id, write=True)
    note = editable(db, user, meeting, note_id)
    keys = [
        photo[key]
        for photo in note.photos
        for key in ("storage_key", "thumb_storage_key")
    ]
    db.delete(note)
    db.commit()
    discard_media_files(keys)
    return describe(rows(db, meeting))


@router.get("/photos/{note_id}/{index}/{size}")
def view_photo(
    note_id: int,
    index: int,
    size: Literal["thumb", "file"],
    request: Request,
    user: Current,
    db: DB,
) -> Response:
    pair = get_pair_for_user(db, user.id)
    note = db.get(MeetingNote, note_id)
    if not note or note.pair_id != pair.id or not 0 <= index < len(note.photos):
        raise HTTPException(404, "没有找到照片")
    photo = note.photos[index]
    thumb = size == "thumb"
    try:
        data = read_media_file(photo["thumb_storage_key" if thumb else "storage_key"])
    except MediaStorageError as exc:
        raise HTTPException(500, "暂时无法读取照片") from exc
    if data is None:
        if (remote := remote_media_response(request)) is not None:
            return remote
        raise HTTPException(404, "暂时找不到这张照片")
    return Response(
        content=data,
        media_type="image/jpeg" if thumb else photo["mime_type"],
        headers=dict(PRIVATE_MEDIA_CACHE_HEADERS),
    )


def story_text(notes: list[MeetingNote], pair: Pair) -> str:
    lines = []
    last = None
    for note in notes:
        if last != note.day:
            lines.append(f"{note.day.month} 月 {note.day.day} 日")
            last = note.day
        author = pair.user_a if note.author_id == pair.user_a_id else pair.user_b
        content = [
            note.body,
            note.mood,
            f"{len(note.photos)} 张照片" if note.photos else "",
        ]
        lines.append(
            f"{author.display_name} · {TOPICS[note.topic]}\n"
            + " · ".join(part for part in content if part)
        )
    return "\n\n".join(lines)


@router.post("/{meeting_id}/publish")
def publish(meeting_id: int, user: Current, db: DB) -> DiaryOut:
    pair = get_pair_for_user(db, user.id)
    meeting = selected(db, pair, meeting_id, write=True)
    notes = rows(db, meeting, lock=True)
    if not notes:
        raise HTTPException(409, "先留下一段约会记录吧")
    pending = [note for note in notes if not note.summary_id]
    if not pending:
        return describe(notes)
    ids = {note.summary_id for note in notes if note.summary_id}
    event = (
        db.scalar(
            select(Event)
            .where(
                Event.pair_id == pair.id,
                Event.id.in_(ids),
                Event.meeting_session_id == meeting_id,
            )
            .order_by(Event.id)
            .with_for_update()
        )
        if ids
        else None
    )
    if event and (
        event.visibility_mode != VisibilityMode.public
        or event.event_kind != EventKind.offline_meeting
    ):
        raise HTTPException(409, "请先确认原手账对两个人都可见")
    if event is None:
        occurred = datetime.combine(pending[0].day, time(12), MEETING_TZ).astimezone(
            timezone.utc
        )
        event = Event(
            pair_id=pair.id,
            creator_id=user.id,
            title=meeting.title,
            occurred_at=min(occurred, utc_now()),
            meeting_session_id=meeting_id,
            event_kind=EventKind.offline_meeting,
            visibility_mode=VisibilityMode.public,
        )
        db.add(event)
        db.flush()
    # Re-sort backdated entries when the generated story is intact. Preserve any hand-edited text.
    previous = [note for note in notes if note.summary_id == event.id]
    if previous and event.description == story_text(previous, pair):
        event.description = story_text(
            [note for note in notes if note.summary_id in (None, event.id)], pair
        )
    else:
        event.description = "\n\n".join(
            filter(None, [event.description, story_text(pending, pair)])
        )
    if len(event.description.encode("utf-8")) > 65535:
        raise HTTPException(422, "内容太长，请先精简文字")
    order = db.scalar(
        select(func.max(Image.sort_order)).where(Image.event_id == event.id)
    )
    order = 0 if order is None else order + 1
    for note in pending:
        for photo in note.photos:
            db.add(
                Image(
                    event_id=event.id,
                    author_id=note.author_id,
                    sort_order=order,
                    storage_backend=get_settings().media_storage,
                    **photo,
                )
            )
            order += 1
        note.summary_id = event.id
    result = describe(notes)
    result.summary_id = event.id
    db.commit()
    return result
