"""FastAPI factory for the shared book, questions, date votes, yearbooks, push and reminder loops.

Each daily reminder scan (blocking DB + SMTP) runs in a worker thread with its own session so it never
stalls the event loop. Startup warns, or refuses in production, when ADMIN_KEY is still the default.
"""

from collections.abc import AsyncGenerator
import asyncio
from contextlib import suppress
from contextlib import asynccontextmanager
from datetime import datetime
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import admin, admin_auth, auth, contents, cycles, events, game, habits, journal, love_receipts, meeting_sessions, quotes, todos, users
from app.core.config import get_settings
from app.api.routes import date_poll, together, yearbook
from app.core.database import SessionLocal, init_db
from app.cycle_reminders import scan_cycle_reminders, seconds_until_next_cycle_reminder
from app.habits import reminder_target_date, scan_habit_reminders, seconds_until_next_reminder
from app.version import APP_GIT_SHA, APP_VERSION
from app.web_push import router as push_router

logger = logging.getLogger(__name__)


def run_habit_reminder_scan() -> int:
    with SessionLocal() as db:
        return scan_habit_reminders(db, reminder_target_date())


def run_cycle_reminder_scan() -> int:
    with SessionLocal() as db:
        return scan_cycle_reminders(db, datetime.now().astimezone().date())


async def habit_reminder_loop() -> None:
    while True:
        await asyncio.sleep(seconds_until_next_reminder())
        try:
            await asyncio.to_thread(run_habit_reminder_scan)
        except Exception:
            logger.exception("Habit reminder scan failed; the daily loop will continue")


async def cycle_reminder_loop() -> None:
    while True:
        await asyncio.sleep(seconds_until_next_cycle_reminder())
        try:
            await asyncio.to_thread(run_cycle_reminder_scan)
        except Exception:
            logger.exception("Cycle reminder scan failed; the daily loop will continue")


def warn_if_default_admin_key() -> None:
    settings = get_settings()
    if not settings.admin_key_is_default:
        return
    if settings.is_production:
        logger.error("ADMIN_KEY is still the default placeholder; admin endpoints are disabled until it is changed")
    else:
        logger.warning("ADMIN_KEY is the default placeholder; set a strong ADMIN_KEY before exposing this server")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    warn_if_default_admin_key()
    init_db()
    reminder_tasks = [asyncio.create_task(habit_reminder_loop()), asyncio.create_task(cycle_reminder_loop())]
    try:
        yield
    finally:
        for task in reminder_tasks:
            task.cancel()
        for task in reminder_tasks:
            with suppress(asyncio.CancelledError):
                await task


def create_app() -> FastAPI:
    app = FastAPI(title="Pair Events API", version=APP_VERSION, lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["system"])
    def health() -> dict[str, str]:
        """Expose the exact application version and immutable source revision."""
        return {"status": "ok", "version": APP_VERSION, "git_sha": APP_GIT_SHA}

    app.include_router(admin_auth.router)
    app.include_router(admin.router)
    app.include_router(auth.router)
    app.include_router(push_router)
    app.include_router(game.router)
    app.include_router(habits.router)
    app.include_router(cycles.router)
    app.include_router(todos.router)
    app.include_router(todos.image_router)
    app.include_router(love_receipts.router)
    app.include_router(love_receipts.image_router)
    app.include_router(events.router)
    app.include_router(meeting_sessions.router)
    app.include_router(journal.router)
    app.include_router(together.router)
    app.include_router(date_poll.router)
    app.include_router(yearbook.router)
    app.include_router(quotes.router)
    app.include_router(contents.router)
    app.include_router(users.router)

    return app


app = create_app()
