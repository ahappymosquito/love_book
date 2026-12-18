"""Exercise retired features, calendar recurrence, homepage filtering, character ownership and yearbook privacy."""

from datetime import date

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


def test_retired_questions_and_polls_are_unreachable(client, pair_tokens):
    a, _ = headers(pair_tokens)
    for path in ("/together/question", "/together/poll", "/together/poll/options", "/together/poll/confirm"):
        assert client.get(path, headers=a).status_code == 404
        assert client.post(path, headers=a, json={}).status_code == 404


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


def test_home_calendar_filters_by_date_and_repeats_keepsakes(client, pair_tokens):
    a, b = headers(pair_tokens)
    c = other_book(client)
    client.put("/together/cards", headers=a, json={"birthday": "12-25"}).raise_for_status()
    for day in ("2025-12-25", "2026-12-24", "2027-12-25", "2024-02-29"):
        client.post("/together/days", headers=b, json={"day": day, "label": day}).raise_for_status()
    url = "/together/days?year=2026&on_day=2026-12-25"
    result = client.get(url, headers=a).json()
    assert all(item["day"] == "2026-12-25" for item in result)
    assert {"birthday", "custom", "festival"} <= {item["kind"] for item in result}
    assert [item["label"] for item in result if item["kind"] == "custom"] == ["2025-12-25"]
    assert not any(item["kind"] in ("custom", "birthday") for item in client.get(url, headers=c).json())
    assert "2024-02-29" in client.get("/together/days?year=2026&on_day=2026-02-28", headers=b).text
    assert client.get("/together/days?year=2026&on_day=2027-01-01", headers=a).status_code == 422
    jan = milestones(date(2025, 1, 31), 2025)
    assert not any(day.kind == "month" and day.day.month == 2 for day in jan)
    assert any(day.kind == "month" and day.day == date(2025, 3, 31) for day in jan)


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
        "/together/cards",
        "/together/days?year=2026",
        "/together/yearbook/2026",
    ]
    for path in paths:
        assert client.get(path).status_code == 401
    session = db_session
    session.get(Pair, pair_tokens["pair_id"]).dissolved_at = utc_now()
    session.commit()
    for path in paths:
        assert client.get(path, headers=a).status_code == 410
