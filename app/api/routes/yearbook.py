"""Shared yearbook drafts referencing only currently visible journal photos, with optimistic revision checks."""

from datetime import date
from uuid import uuid4

from fastapi import APIRouter, HTTPException, Path
from pydantic import BaseModel, Field
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import get_pair_for_user
from app.api.routes.together import Current, DB
from app.journal import build_journal
from app.schemas import JournalOut
from app.together_models import YearSelection

router = APIRouter(prefix="/together/yearbook", tags=["together"])


class Pick(BaseModel):
    image_id: int | None = Field(None, gt=0)
    caption: str = Field("", max_length=100)


class Draft(BaseModel):
    revision: str | None = Field(None, max_length=32)
    picks: dict[str, Pick] = Field(max_length=12)


class Yearbook(Draft):
    journal: JournalOut


def candidates(journal: JournalOut) -> dict[str, set[int]]:
    return {
        month.month: {image.id for entry in month.entries for image in entry.images} for month in journal.months
    }


def load(year: int, user: Current, db: DB) -> tuple[int, JournalOut]:
    pair = get_pair_for_user(db, user.id)
    journal = build_journal(
        db,
        pair,
        user,
        scope="range",
        start=date(year, 1, 1),
        end=date(year, 12, 31),
        meeting_id=None,
    )
    # Never send hidden entries or extra conversations into the selection UI.
    for month in journal.months:
        month.entries = [entry for entry in month.entries if entry.images]
        for entry in month.entries:
            entry.comments = []
            entry.description = None
            entry.gift = None
    journal.months = [month for month in journal.months if month.entries]
    journal.meetings = []
    journal.stats.entry_count = sum(len(month.entries) for month in journal.months)
    journal.stats.meeting_count = journal.stats.gift_count = 0
    return pair.id, journal


@router.get("/{year}")
def yearbook(user: Current, db: DB, year: int = Path(ge=1901, le=2099)) -> Yearbook:
    pair_id, journal = load(year, user, db)
    row = db.get(YearSelection, (pair_id, year))
    valid = candidates(journal)
    picks = {}
    if row:
        for month, pick in row.picks.items():
            if month in valid and (pick["image_id"] is None or pick["image_id"] in valid[month]):
                picks[month] = pick
    return Yearbook(journal=journal, revision=row.revision if row else None, picks=picks)


@router.put("/{year}")
def save_yearbook(payload: Draft, user: Current, db: DB, year: int = Path(ge=1901, le=2099)) -> Draft:
    pair_id, journal = load(year, user, db)
    valid = candidates(journal)
    for month, pick in payload.picks.items():
        if month not in valid or (pick.image_id is not None and pick.image_id not in valid[month]):
            raise HTTPException(422, "照片已变动，请重新选择")
        if pick.image_id is None:
            pick.caption = ""
    revision = uuid4().hex
    picks = {key: value.model_dump() for key, value in payload.picks.items()}
    if payload.revision is None:
        db.add(YearSelection(pair_id=pair_id, year=year, revision=revision, picks=picks))
    else:
        changed = db.execute(
            update(YearSelection)
            .where(
                YearSelection.pair_id == pair_id,
                YearSelection.year == year,
                YearSelection.revision == payload.revision,
            )
            .values(revision=revision, picks=picks)
        )
        if not changed.rowcount:
            raise HTTPException(409, "选片已更新，请先重新加载")
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "选片已更新，请先重新加载") from None
    return Draft(revision=revision, picks=payload.picks)
