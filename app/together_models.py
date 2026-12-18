"""Pair-owned records for archived prompt links, character profiles, keepsake dates and annual photo selections."""

from datetime import date

from sqlalchemy import JSON, Date, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class QuestionDay(Base):
    __tablename__ = "question_days"
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id", ondelete="CASCADE"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), unique=True)


class MemberCard(Base):
    __tablename__ = "member_cards"
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    birthday: Mapped[str | None] = mapped_column(String(5))
    food: Mapped[str] = mapped_column(String(300), default="")
    likes: Mapped[str] = mapped_column(String(300), default="")
    other: Mapped[str] = mapped_column(String(300), default="")


class Keepsake(Base):
    __tablename__ = "keepsakes"
    __table_args__ = (UniqueConstraint("pair_id", "event_id"), UniqueConstraint("pair_id", "meeting_id"))
    id: Mapped[int] = mapped_column(primary_key=True)
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id", ondelete="CASCADE"), index=True)
    label: Mapped[str] = mapped_column(String(60))
    day: Mapped[date] = mapped_column(Date)
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    meeting_id: Mapped[int | None] = mapped_column(ForeignKey("meeting_sessions.id", ondelete="CASCADE"))


class CharacterProfile(Base):
    __tablename__ = "character_profiles"
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    personality: Mapped[str] = mapped_column(String(300), default="")
    bio: Mapped[str] = mapped_column(String(300), default="")


class YearSelection(Base):
    __tablename__ = "year_selections"
    pair_id: Mapped[int] = mapped_column(ForeignKey("pairs.id", ondelete="CASCADE"), primary_key=True)
    year: Mapped[int] = mapped_column(primary_key=True)
    revision: Mapped[str] = mapped_column(String(32))
    picks: Mapped[dict] = mapped_column(JSON)
