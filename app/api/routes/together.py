"""Character profiles, preference cards, recurring dates and single-day homepage reminders for the current pair."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, get_pair_for_user
from app.core.database import get_db
from app.models import User
from app.services import (
    counterpart,
    ensure_pair_event,
    ensure_pair_meeting_session,
    gift_is_wrapped,
    meeting_date_for_event,
    pair_love_started_on,
    submission_state,
)
from app.special_days import DayItem, festivals, milestones, personal_days
from app.together_models import Keepsake, MemberCard, CharacterProfile

router = APIRouter(prefix="/together", tags=["together"])
Current = Annotated[User, Depends(get_current_user)]
DB = Annotated[Session, Depends(get_db)]


class Card(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")
    birthday: str | None = Field(None, pattern=r"^\d{2}-\d{2}$")
    personality: str = Field("", max_length=300)
    bio: str = Field("", max_length=300)
    food: str = Field("", max_length=300)
    likes: str = Field("", max_length=300)
    other: str = Field("", max_length=300)

    @field_validator("birthday")
    @classmethod
    def birthday_exists(cls, value: str | None) -> str | None:
        if value:
            date.fromisoformat("2000-" + value)
        return value


class Cards(BaseModel):
    mine: Card
    partner: Card
    lulu_user_id: int


@router.get("/cards")
def cards(user: Current, db: DB) -> Cards:
    pair = get_pair_for_user(db, user.id)

    def read(uid: int) -> Card:
        row = db.get(MemberCard, (pair.id, uid))
        card = Card.model_validate(row) if row else Card()
        profile = db.get(CharacterProfile, (pair.id, uid))
        if profile:
            card.personality = profile.personality
            card.bio = profile.bio
        return card

    return Cards(mine=read(user.id), partner=read(counterpart(pair, user).id), lulu_user_id=pair.user_a_id)


@router.put("/cards")
def save_card(payload: Card, user: Current, db: DB) -> Cards:
    pair = get_pair_for_user(db, user.id)
    db.merge(MemberCard(pair_id=pair.id, user_id=user.id, **payload.model_dump(exclude={"personality", "bio"})))
    if payload.model_fields_set & {"personality", "bio"}:
        db.merge(CharacterProfile(pair_id=pair.id, user_id=user.id, personality=payload.personality, bio=payload.bio))
    db.commit()
    return cards(user, db)


class DayInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=60)
    day: date | None = None
    event_id: int | None = Field(None, gt=0)
    meeting_id: int | None = Field(None, gt=0)


@router.get("/days")
def calendar_days(user: Current, db: DB, year: int = Query(ge=1901, le=2099), on_day: date | None = None) -> list[DayItem]:
    pair = get_pair_for_user(db, user.id)
    if on_day and on_day.year != year:
        raise HTTPException(422, "日期与日历年份不匹配")
    days = personal_days(db, pair, year, only=on_day) + milestones(pair_love_started_on(pair), year)
    days.extend(DayItem(day=d, label=label, kind="festival") for d, label in festivals(year))
    if on_day:
        return [item for item in days if item.day == on_day]
    return sorted(days, key=lambda item: item.day)


@router.post("/days")
def keep_day(payload: DayInput, user: Current, db: DB) -> DayItem:
    pair = get_pair_for_user(db, user.id)
    day = payload.day
    if sum(value is not None for value in (day, payload.meeting_id, payload.event_id)) != 1:
        raise HTTPException(422, "请选择一个日期或来源")
    if payload.event_id:
        event = ensure_pair_event(db, payload.event_id, pair)
        if gift_is_wrapped(event) or not submission_state(db, event, user, pair).unlocked:
            raise HTTPException(409, "等双方都能看到时再纪念吧")
        day = meeting_date_for_event(event)
    elif payload.meeting_id:
        day = ensure_pair_meeting_session(db, payload.meeting_id, pair).started_on
    if day is None or not 1901 <= day.year <= 2099:
        raise HTTPException(422, "日期超出日历范围")
    item = Keepsake(
        pair_id=pair.id, day=day, label=payload.label, event_id=payload.event_id, meeting_id=payload.meeting_id
    )
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "已经记下这个日子了") from None
    return DayItem(
        id=item.id,
        day=day,
        original=day,
        kind="custom",
        label=item.label,
        event_id=item.event_id,
        meeting_id=item.meeting_id,
    )


class Rename(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=60)


def own_day(day_id: int, user: User, db: Session) -> Keepsake:
    pair = get_pair_for_user(db, user.id)
    item = db.get(Keepsake, day_id)
    if not item or item.pair_id != pair.id:
        raise HTTPException(404, "没有找到这个纪念日")
    return item


@router.patch("/days/{day_id}", status_code=204)
def rename_day(day_id: int, payload: Rename, user: Current, db: DB) -> Response:
    own_day(day_id, user, db).label = payload.label
    db.commit()
    return Response(status_code=204)


@router.delete("/days/{day_id}", status_code=204)
def remove_day(day_id: int, user: Current, db: DB) -> Response:
    db.delete(own_day(day_id, user, db))
    db.commit()
    return Response(status_code=204)
