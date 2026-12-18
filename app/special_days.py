"""Local Gregorian, Chinese lunar and solar-term calendars plus recurring dates for a shared book."""

from calendar import monthrange
from datetime import date, timedelta
from functools import lru_cache

from lunar_python import Lunar
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Event, MeetingSession, Pair
from app.together_models import Keepsake, MemberCard

FIXED = {
    (1, 1): "元旦",
    (2, 14): "情人节",
    (3, 8): "妇女节",
    (3, 12): "植树节",
    (3, 14): "白色情人节",
    (4, 1): "愚人节",
    (4, 22): "世界地球日",
    (5, 1): "劳动节",
    (5, 4): "青年节",
    (5, 20): "520",
    (5, 21): "521 告白日",
    (6, 1): "儿童节",
    (7, 1): "建党节",
    (8, 1): "建军节",
    (9, 10): "教师节",
    (10, 1): "国庆节",
    (10, 31): "万圣夜",
    (11, 1): "万圣节",
    (11, 11): "双十一",
    (12, 24): "平安夜",
    (12, 25): "圣诞节",
    (12, 31): "跨年夜",
}
LUNAR = {
    (1, 1): "春节",
    (1, 15): "元宵节",
    (2, 2): "龙抬头",
    (5, 5): "端午节",
    (7, 7): "七夕",
    (7, 15): "中元节",
    (8, 15): "中秋节",
    (9, 9): "重阳节",
    (12, 8): "腊八节",
    (12, 23): "北方小年",
    (12, 24): "南方小年",
}


class DayItem(BaseModel):
    day: date
    label: str
    kind: str
    id: int | None = None
    event_id: int | None = None
    meeting_id: int | None = None
    original: date | None = None


@lru_cache(maxsize=12)
def festivals(year: int) -> tuple[tuple[date, str], ...]:
    items = [(date(year, m, d), name) for (m, d), name in FIXED.items()]
    for month, weekday, nth, name in [(5, 6, 2, "母亲节"), (6, 6, 3, "父亲节"), (11, 3, 4, "感恩节")]:
        first = date(year, month, 1)
        items.append((first + timedelta(days=(weekday - first.weekday()) % 7 + 7 * (nth - 1)), name))
    for (m, d), name in LUNAR.items():
        for lunar_year in [year - 1, year] if m == 12 else [year]:
            day = date.fromisoformat(Lunar.fromYmd(lunar_year, m, d).getSolar().toYmd())
            if day.year == year:
                items.append((day, name))
            if (m, d) == (1, 1):
                items.append((day - timedelta(days=1), "除夕"))
    terms = Lunar.fromYmd(year, 1, 1).getJieQiTable()
    for key, name in [("清明", "清明节"), ("DONG_ZHI", "冬至")]:
        items.append((date.fromisoformat(terms[key].toYmd()), name))
    return tuple(sorted(items))


def yearly(year: int, month: int, day: int) -> date:
    return date(year, month, min(day, monthrange(year, month)[1]))


def milestones(start: date, year: int) -> list[DayItem]:
    items = []
    first, last = date(year, 1, 1), date(year, 12, 31)
    # The first day is day one. A week/anniversary is completed on the same weekday/date.
    for step, offset, unit, kind in [(100, -1, "天", "hundred"), (7, 0, "周", "week")]:
        n = max(1, ((first - start).days - offset + step - 1) // step)
        while (day := start + timedelta(days=step * n + offset)) <= last:
            count = n * step if kind == "hundred" else n
            items.append(DayItem(day=day, label=f"在一起 {count} {unit}", kind=kind))
            n += 1
    for number in (520, 1314):
        day = start + timedelta(days=number - 1)
        if day.year == year:
            items.append(DayItem(day=day, label=f"在一起 {number} 天", kind="hundred"))
    if year > start.year:
        items.append(
            DayItem(day=yearly(year, start.month, start.day), label=f"相爱 {year - start.year} 周年", kind="year")
        )
    for month in range(1, 13):
        count = (year - start.year) * 12 + month - start.month
        if count > 0 and count % 12 and start.day <= monthrange(year, month)[1]:
            items.append(DayItem(day=date(year, month, start.day), label=f"相爱 {count} 个月", kind="month"))
    return items


def personal_days(db: Session, pair: Pair, year: int, *, only: date | None = None) -> list[DayItem]:
    from app.services import gift_is_wrapped, submission_state

    result = []
    for card in db.scalars(select(MemberCard).where(MemberCard.pair_id == pair.id)):
        if card.birthday:
            owner = pair.user_a if card.user_id == pair.user_a_id else pair.user_b
            month, day = map(int, card.birthday.split("-"))
            result.append(
                DayItem(day=yearly(year, month, day), label=f"{owner.display_name}的生日", kind="birthday")
            )
    for item in db.scalars(select(Keepsake).where(Keepsake.pair_id == pair.id)):
        if item.day.year > year or (only and yearly(year, item.day.month, item.day.day) != only):
            continue
        if item.event_id:
            event = db.get(Event, item.event_id)
            if not event or event.pair_id != pair.id or gift_is_wrapped(event):
                continue
            if not submission_state(db, event, pair.user_a, pair).unlocked:
                continue
        if item.meeting_id:
            meeting = db.get(MeetingSession, item.meeting_id)
            if not meeting or meeting.pair_id != pair.id:
                continue
        result.append(
            DayItem(
                day=yearly(year, item.day.month, item.day.day),
                label=item.label,
                kind="custom",
                id=item.id,
                original=item.day,
                event_id=item.event_id,
                meeting_id=item.meeting_id,
            )
        )
    return result
