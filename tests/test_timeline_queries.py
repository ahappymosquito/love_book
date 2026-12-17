"""Guard timeline query counts and ensure batched previews agree with detail visibility."""

from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.models import Comment, Event, Image, MeetingSession, Pair, VisibilityMode
from tests.conftest import auth


def test_timeline_query_budget_and_visibility(client: TestClient, pair_tokens: dict, db_session: Session) -> None:
    pair = db_session.scalar(select(Pair))
    for index in range(100):
        day = date(2025, 1, 1) + timedelta(days=index)
        meeting = MeetingSession(pair_id=pair.id, created_by_id=pair.user_a_id, title=str(index),
                                 started_on=day, ended_on=day)
        entry = Event(pair_id=pair.id, creator_id=pair.user_a_id, title=str(index), meeting_session=meeting,
                      visibility_mode=VisibilityMode.mutual_submit if index < 2 else VisibilityMode.public)
        db_session.add(entry)
        if index < 3:
            db_session.flush()
            for order in (2, 1):
                db_session.add(Image(event_id=entry.id, author_id=pair.user_a_id, sort_order=order,
                                     width=100 * order, height=100))
            if index == 1:
                db_session.add(Comment(event_id=entry.id, author_id=pair.user_b_id, text="OK"))
    db_session.commit()
    engine = db_session.get_bind()
    queries = []

    def count_queries(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith("SELECT"):
            queries.append(statement)

    headers = auth(pair_tokens["user_b_token"])
    event.listen(engine, "before_cursor_execute", count_queries)
    try:
        for path in ("/events", "/meeting-sessions"):
            db_session.expunge_all()
            queries.clear()
            response = client.get(path, headers=headers)
            assert response.status_code == 200
            assert len(response.json()) == 100
            assert len(queries) <= 12, (path, len(queries))
            if path == "/events":
                entries = {row["title"]: row for row in response.json()}
            else:
                assert all(row["event_count"] == 1 for row in response.json())
    finally:
        event.remove(engine, "before_cursor_execute", count_queries)

    assert entries["0"]["image_count"] == 0 and entries["0"]["preview_image"] is None
    assert entries["1"]["image_count"] == 2 and entries["1"]["preview_image"]["width"] == 100
    for key in ("0", "1", "2"):
        row = entries[key]
        detail = client.get(f"/events/{row['id']}", headers=headers).json()
        assert row == {field: detail[field] for field in row}
