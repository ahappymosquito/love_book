"""Exercise question privacy, calendar recurrence, profile ownership, meeting polls and yearbook isolation."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from threading import Barrier

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.core.database import Base, get_db
from app.main import app

from app.services import local_today
from app.special_days import festivals, milestones
from tests.conftest import auth
from tests.test_api import sample_png_bytes


def headers(tokens):
    return auth(tokens["user_a_token"]), auth(tokens["user_b_token"])


def other_book(client):
    response = client.post(
        "/admin/pairs",
        headers={"X-Admin-Key": "test-admin-key"},
        json={"user_a_display_name": "C", "user_b_display_name": "D"},
    )
    return headers(response.json())[0]


def test_one_question_per_day_and_visibility(client, pair_tokens):
    a, b = headers(pair_tokens)
    url = "/together/question"
    q = client.get(url, headers=a).json()
    assert q == client.get(url, headers=b).json()
    assert not q["event_id"] and not client.get("/events", headers=a).json()
    assert client.post(url, headers=a, json={"day": q["day"], "text": "   "}).status_code == 422
    payload = {"day": q["day"], "text": "只有我知道的答案"}
    event = client.post(url, headers=a, json=payload).json()
    eid = event["id"]
    assert client.post(url, headers=a, json=payload).json()["id"] == eid
    assert client.get(url, headers=a).json()["answered"]
    assert not client.get(url, headers=b).json()["answered"]
    assert payload["text"] not in client.get(f"/events/{eid}", headers=b).text
    assert payload["text"] not in client.get("/journal", headers=b).text
    assert client.patch(f"/events/{eid}", headers=a, json={"visibility_mode": "public"}).status_code == 409
    assert client.post("/together/days", headers=a, json={"label": "问答", "event_id": eid}).status_code == 409
    answered = client.post(url, headers=b, json={"day": q["day"], "text": "我也记得"}).json()
    assert answered["submission_state"]["unlocked"] and answered["question_day"] == q["day"]
    assert str(answered).count(payload["text"]) == 1
    assert len(client.get("/events", headers=b).json()) == 1
    assert client.delete(f"/events/{eid}", headers=a).status_code == 204
    assert client.get(url, headers=b).json()["event_id"] is None


def test_festivals_and_milestones():
    days = {(str(d), label) for d, label in festivals(2026)}
    assert {
        ("2026-02-16", "除夕"),
        ("2026-02-17", "春节"),
        ("2026-04-05", "清明节"),
        ("2026-08-19", "七夕"),
        ("2026-09-25", "中秋节"),
        ("2026-12-25", "圣诞节"),
        ("2026-05-10", "母亲节"),
        ("2026-06-21", "父亲节"),
    } <= days
    items = {(str(d.day), d.label) for d in milestones(date(2025, 1, 1), 2025)}
    assert ("2025-04-10", "在一起 100 天") in items
    assert ("2025-07-19", "在一起 200 天") in items
    assert ("2025-01-08", "在一起 1 周") in items
    assert any(d.day == date(2025, 2, 28) and d.kind == "year" for d in milestones(date(2024, 2, 29), 2025))


def test_cards_days_and_pair_isolation(client, pair_tokens):
    a, b = headers(pair_tokens)
    c = other_book(client)
    assert client.put("/together/cards", headers=a, json={"birthday": "02-30"}).status_code == 422
    client.put("/together/cards", headers=a, json={"food": "少糖", "birthday": "02-29"}).raise_for_status()
    assert client.get("/together/cards", headers=b).json()["partner"]["food"] == "少糖"
    assert "少糖" not in client.get("/together/cards", headers=c).text
    days = "/together/days?year=2027"
    assert any(d["day"] == "2027-02-28" and d["kind"] == "birthday" for d in client.get(days, headers=b).json())
    eid = client.post("/events", headers=a, json={"title": "初见", "occurred_at": "2025-01-01T16:30:00Z"}).json()[
        "id"
    ]
    payload = {"event_id": eid, "label": "初见"}
    item = client.post("/together/days", headers=b, json=payload).json()
    assert item["day"] == "2025-01-02"
    assert client.post("/together/days", headers=a, json=payload).status_code == 409
    path = f"/together/days/{item['id']}"
    assert client.delete(path, headers=c).status_code == 404
    assert client.patch(path, headers=a, json={"label": "初次相遇"}).status_code == 204
    assert "初次相遇" in client.get(days, headers=b).text
    client.patch(f"/events/{eid}", headers=a, json={"visibility_mode": "mutual_submit"}).raise_for_status()
    assert "初次相遇" not in client.get(days, headers=b).text
    assert client.delete(path, headers=b).status_code == 204
    assert client.get(f"/events/{eid}", headers=a).status_code == 200


def test_poll_confirmation_is_atomic(client, pair_tokens):
    a, b = headers(pair_tokens)
    url = "/together/poll"
    options = [
        {
            "started_on": str(local_today() + timedelta(days=d)),
            "ended_on": str(local_today() + timedelta(days=d + 1)),
        }
        for d in (4, 10)
    ]
    row = client.post(url, headers=a, json={"options": options}).json()
    assert client.get(url, headers=other_book(client)).json() is None
    assert client.get("/meeting-sessions", headers=b).json() == []
    first = {"revision": row["revision"], "index": 0, "choice": "yes"}
    row = client.put(url, headers=a, json=first).json()
    assert row["mine"] == ["yes", None] and row["partner"] == [None, None]
    assert client.put(url, headers=b, json=first).status_code == 409
    plan = {"title": "周末见", **options[0], "revision": row["revision"]}
    assert client.post(url + "/confirm", headers=b, json=plan).status_code == 409
    row = client.put(url, headers=b, json={**first, "revision": row["revision"]}).json()
    plan["revision"] = row["revision"]
    assert client.post(url + "/confirm", headers=b, json=plan).json()["title"] == "周末见"
    assert client.post(url + "/confirm", headers=a, json=plan).status_code == 409
    assert len(client.get("/meeting-sessions", headers=a).json()) == 1
    assert client.get(url, headers=a).json() is None


def test_yearbook_rechecks_photos_and_rejects_stale_drafts(client, pair_tokens):
    a, b = headers(pair_tokens)
    url = "/together/yearbook/2025"
    event = client.post("/events", headers=a, json={"title": "湖边", "occurred_at": "2025-06-30T16:12:00Z"}).json()
    path = f"/events/{event['id']}"
    image = client.post(
        path + "/images", headers=a, files={"file": ("lake.png", sample_png_bytes(), "image/png")}
    ).json()
    draft = {"picks": {"2025-07": {"image_id": image["id"], "caption": "风很轻"}}}
    assert client.put(url, headers=other_book(client), json=draft).status_code == 422
    assert client.put(url, headers=a, json=draft).status_code == 200
    assert client.put(url, headers=b, json=draft).status_code == 409
    assert client.get(url, headers=b).json()["picks"] == draft["picks"]
    client.patch(path, headers=a, json={"visibility_mode": "mutual_submit"}).raise_for_status()
    year = client.get(url, headers=b).json()
    assert year["picks"] == {} and year["journal"]["months"] == []
    assert client.put(url, headers=b, json=draft).status_code == 422


def test_concurrent_first_answers_use_one_entry(client, tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'concurrent.sqlite'}", connect_args={"timeout": 5})
    Base.metadata.create_all(engine)
    previous = app.dependency_overrides[get_db]

    def session():
        with Session(engine, autoflush=False) as db:
            yield db

    app.dependency_overrides[get_db] = session
    try:
        pair = client.post(
            "/admin/pairs",
            headers={"X-Admin-Key": "test-admin-key"},
            json={"user_a_display_name": "A", "user_b_display_name": "B"},
        ).json()
        a, b = headers(pair)
        barrier = Barrier(2, timeout=10)

        def submit(args):
            identity, message = args
            barrier.wait()
            response = client.post(
                "/together/question", headers=identity, json={"day": local_today().isoformat(), "text": message}
            )
            response.raise_for_status()
            return response.json()["id"]

        with ThreadPoolExecutor(max_workers=2) as executor:
            first, second = executor.map(submit, [(a, "第一个回答"), (b, "另一个回答")])
        assert first == second
        assert len(client.get("/events", headers=a).json()) == 1
        details = client.get(f"/events/{first}", headers=b).json()
        assert {comment["text"] for comment in details["contents"]["comments"]} == {"第一个回答", "另一个回答"}
    finally:
        app.dependency_overrides[get_db] = previous
        engine.dispose()


def test_poll_add_dates_preserves_votes_and_never_creates_meeting_on_cancel(client, pair_tokens):
    a, b = headers(pair_tokens)
    path = "/together/poll"
    options = [
        {"started_on": str(local_today() + timedelta(days=i)), "ended_on": str(local_today() + timedelta(days=i))}
        for i in (1, 2, 3)
    ]
    assert client.post(path, headers=a, json={"options": [options[0], options[0]]}).status_code == 422
    poll = client.post(path, headers=a, json={"options": options[:2]}).json()
    voted = client.put(path, headers=a, json={"revision": poll["revision"], "index": 0, "choice": "maybe"}).json()
    added = client.post(path + "/options", headers=b, json={**options[-1], "revision": voted["revision"]}).json()
    assert added["partner"] == ["maybe", None, None]
    assert client.delete(path + "/" + voted["revision"], headers=a).status_code == 409
    assert client.delete(path + "/" + added["revision"], headers=b).status_code == 204
    assert client.get("/meeting-sessions", headers=a).json() == []


def test_meeting_keepsake_tracks_merges_and_cancellation(client, pair_tokens):
    a, b = headers(pair_tokens)

    def create(start, end):
        return client.post(
            "/meeting-sessions",
            headers=a,
            json={
                "title": "冬日",
                "started_on": f"2025-01-0{start}",
                "ended_on": f"2025-01-0{end}",
            },
        ).json()["id"]

    first = create(1, 2)
    later = create(4, 5)
    client.post("/together/days", headers=b, json={"meeting_id": later, "label": "第一次看雪"}).raise_for_status()
    create(2, 4)
    days = "/together/days?year=2026"
    kept = [item for item in client.get(days, headers=b).json() if item["kind"] == "custom"]
    assert len(kept) == 1 and kept[0]["meeting_id"] == first
    client.delete(f"/meeting-sessions/{first}", headers=a).raise_for_status()
    assert "第一次看雪" not in client.get(days, headers=b).text


def test_closed_book_and_unauthenticated_visitors_cannot_read_together(client, pair_tokens, db_session):
    from app.models import Pair, utc_now

    a, _ = headers(pair_tokens)
    paths = [
        "/together/question",
        "/together/cards",
        "/together/days?year=2026",
        "/together/poll",
        "/together/yearbook/2026",
    ]
    for path in paths:
        assert client.get(path).status_code == 401
    session = db_session
    session.get(Pair, pair_tokens["pair_id"]).dissolved_at = utc_now()
    session.commit()
    for path in paths:
        assert client.get(path, headers=a).status_code == 410
