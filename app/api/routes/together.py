"""Authenticated daily questions, personal preference cards and recurring dates for the current pair."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import get_current_user, get_pair_for_user
from app.api.routes.contents import create_comment
from app.core.database import get_db
from app.models import Event, EventKind, User, VisibilityMode, utc_now
from app.schemas import CommentCreate, EventDetail
from app.services import (
    counterpart,
    ensure_pair_event,
    ensure_pair_meeting_session,
    event_detail,
    find_meeting_for_date,
    gift_is_wrapped,
    local_today,
    meeting_date_for_event,
    pair_love_started_on,
    submission_state,
)
from app.special_days import DayItem, festivals, milestones, personal_days
from app.together_models import Keepsake, MemberCard, QuestionDay

router = APIRouter(prefix="/together", tags=["together"])
Current = Annotated[User, Depends(get_current_user)]
DB = Annotated[Session, Depends(get_db)]

QUESTIONS = (
    "最近哪个瞬间，让你觉得我们特别像一队？",
    "如果明天一起放假，醒来后想做的第一件事是什么？",
    "今天路上看到什么，想指给我看？",
    "第一次见面时，有哪个小细节你一直记得？",
    "哪次原本不顺利的约会，现在想起来却很好笑？",
    "最近我做过哪件小事，让你松了一口气？",
    "想和我再吃一次哪顿饭？",
    "今天如果只能留下一张照片，你会选哪一张？",
    "下次见面想教我做什么？",
    "如果给我们的故事选一首片尾曲，你会选什么？",
    "最近什么时候特别想抱抱我？",
    "哪句只有我们懂的话，值得记在这里？",
    "想到有我的家，你最先想到哪样东西？",
    "哪件事你希望我们十年后还在一起做？",
    "最近最想听我夸夸你什么？",
    "还记得我们第一次一起笑个不停是因为什么吗？",
    "如果安排一场零花费约会，你会带我去哪儿？",
    "最近有没有一句谢谢，还没来得及说？",
    "想让我尝尝你小时候最喜欢的什么？",
    "你最喜欢我们一起消磨时间的哪种方式？",
    "今天要是能替我分担一件小事，你想选什么？",
    "如果为这个月画一张明信片，你会画什么？",
    "我做什么小动作时，你总会偷偷笑？",
    "最近哪首歌里有我们的影子？",
    "有哪个平凡的下午，你想和我再过一遍？",
    "我们一起养成了什么小习惯？",
    "下个季节，最想和我一起做什么？",
    "今天最想让我知道的一件事是什么？",
    "我们的哪张合照最像真实的我们？",
    "有什么小事，是认识我以后你才开始喜欢的？",
    "如果把今天装进一个信封，你会在封面写什么？",
)


class QuestionOut(BaseModel):
    day: date
    prompt: str
    event_id: int | None = None
    answered: bool = False


class Answer(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    day: date
    text: str = Field(min_length=1, max_length=1500)


def prompt(day: date, pair_id: int) -> str:
    return QUESTIONS[(day.toordinal() + pair_id) % len(QUESTIONS)]


@router.get("/question")
def question(user: Current, db: DB) -> QuestionOut:
    pair = get_pair_for_user(db, user.id)
    day = local_today()
    link = db.get(QuestionDay, (pair.id, day))
    if not link:
        return QuestionOut(day=day, prompt=prompt(day, pair.id))
    event = ensure_pair_event(db, link.event_id, pair)
    state = submission_state(db, event, user, pair)
    return QuestionOut(day=day, prompt=event.title, event_id=event.id, answered=state.current_user_submitted)


@router.post("/question")
def answer(payload: Answer, background: BackgroundTasks, user: Current, db: DB) -> EventDetail:
    pair = get_pair_for_user(db, user.id)
    key = (pair.id, payload.day)
    # Avoid InnoDB gap locks on a day with no answers yet. The unique pair/day key arbitrates creation.
    link = db.get(QuestionDay, key)
    if link:
        link = db.get(QuestionDay, key, with_for_update=True, populate_existing=True)
    if not link:
        if payload.day != local_today():
            raise HTTPException(409, "今天的问题换了，请重新打开")
        meeting = find_meeting_for_date(db, pair.id, payload.day)
        event = Event(
            pair_id=pair.id,
            creator_id=user.id,
            title=prompt(payload.day, pair.id),
            visibility_mode=VisibilityMode.mutual_submit,
            occurred_at=utc_now(),
            event_kind=EventKind.offline_meeting if meeting else EventKind.memory,
            meeting_session_id=meeting.id if meeting else None,
        )
        db.add(event)
        try:
            db.flush()
            link = QuestionDay(pair_id=pair.id, day=payload.day, event_id=event.id)
            db.add(link)
            db.flush()
        except IntegrityError:
            # Both partners may submit the first answer at once. Discard the losing event too.
            db.rollback()
            link = db.get(QuestionDay, key, with_for_update=True)
            if not link:
                raise
    event = ensure_pair_event(db, link.event_id, pair)
    if not submission_state(db, event, user, pair).current_user_submitted:
        # The regular comment path commits the event, day and answer atomically and masks notifications.
        create_comment(event.id, CommentCreate(text=payload.text), background, user, db)
    return event_detail(db, event, user, pair)


class Card(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True, extra="forbid")
    birthday: str | None = Field(None, pattern=r"^\d{2}-\d{2}$")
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


@router.get("/cards")
def cards(user: Current, db: DB) -> Cards:
    pair = get_pair_for_user(db, user.id)

    def read(uid: int) -> Card:
        row = db.get(MemberCard, (pair.id, uid))
        return Card.model_validate(row) if row else Card()

    return Cards(mine=read(user.id), partner=read(counterpart(pair, user).id))


@router.put("/cards")
def save_card(payload: Card, user: Current, db: DB) -> Cards:
    pair = get_pair_for_user(db, user.id)
    db.merge(MemberCard(pair_id=pair.id, user_id=user.id, **payload.model_dump()))
    db.commit()
    return cards(user, db)


class DayInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    label: str = Field(min_length=1, max_length=60)
    day: date | None = None
    event_id: int | None = Field(None, gt=0)
    meeting_id: int | None = Field(None, gt=0)


@router.get("/days")
def calendar_days(user: Current, db: DB, year: int = Query(ge=1901, le=2099)) -> list[DayItem]:
    pair = get_pair_for_user(db, user.id)
    days = personal_days(db, pair, year) + milestones(pair_love_started_on(pair), year)
    days.extend(DayItem(day=d, label=label, kind="festival") for d, label in festivals(year))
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
