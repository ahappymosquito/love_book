"""Verify the diary lifecycle, author-only corrections, historical dates, private uploads and per-book isolation."""

from sqlalchemy import select

from app.models import Event, Image
from app.services import local_today
from tests.test_api import sample_png_bytes
from tests.test_together import headers, other_book


def create(client, token):
    response = client.post(
        "/meeting-sessions",
        headers=token,
        json={
            "title": "看海的周末",
            "started_on": "2025-05-03",
            "ended_on": "2025-05-04",
        },
    )
    response.raise_for_status()
    return f"/meeting-diary/{response.json()['id']}"


def test_diary_collects_then_publishes_once(client, db_session, pair_tokens):
    a, b = headers(pair_tokens)
    c = other_book(client)
    path = create(client, a)
    history = client.get("/todos/plan?include_history=true", headers=b).json()
    assert history["meetings"][0]["title"] == "看海的周末"
    assert client.post(path + "/publish", headers=a).status_code == 409
    assert client.get(path, headers=c).status_code == 404
    data = {
        "day": "2025-05-04",
        "topic": "food",
        "body": "鱼汤",
        "request_id": "unique-001",
    }
    upload = {"photos": ("sea.png", sample_png_bytes(), "image/png")}
    for _ in range(2):
        response = client.post(path + "/notes", headers=a, data=data, files=upload)
        assert response.status_code == 201, response.text
        assert len(response.json()["notes"]) == 1
    note = response.json()["notes"][0]
    photo = f"/meeting-diary/photos/{note['id']}/0/"
    assert (
        client.get(photo + "thumb", headers=b).headers["content-type"] == "image/jpeg"
    )
    assert client.get(photo + "file", headers=b).content == sample_png_bytes()
    assert client.get(photo + "file", headers=c).status_code == 404
    assert client.post(path + "/notes", headers=c, data=data).status_code == 404
    assert client.post(path + "/publish", headers=c).status_code == 404
    client.post(
        path + "/notes",
        headers=b,
        data={
            "day": "2025-05-03",
            "topic": "stay",
            "body": "海边民宿",
            "mood": "开心",
            "request_id": "unique-002",
        },
    ).raise_for_status()
    assert db_session.scalar(select(Event)) is None
    result = client.post(path + "/publish", headers=b).json()
    event_id = result["summary_id"]
    assert event_id and all(row["summary_id"] == event_id for row in result["notes"])
    assert client.post(path + "/publish", headers=a).json() == result
    event = db_session.get(Event, event_id)
    assert event.description.index("海边民宿") < event.description.index("鱼汤")
    assert event.title == "看海的周末" and "开心" in event.description
    assert event.meeting_session_id == history["meetings"][0]["id"]
    image = db_session.scalar(select(Image))
    assert (
        image.storage_key
        and image.thumb_storage_key
        and not image.data
        and not image.thumb_data
    )
    assert (
        client.get(f"/images/{image.id}/file", headers=a).content == sample_png_bytes()
    )
    client.post(
        path + "/notes",
        headers=a,
        data=dict(data, body="冰淇淋", request_id="unique-003"),
    ).raise_for_status()
    assert client.post(path + "/publish", headers=a).json()["summary_id"] == event_id
    db_session.expire_all()
    assert "冰淇淋" in event.description and event.description.count("鱼汤") == 1
    assert (
        len(list(db_session.scalars(select(Event))))
        == len(list(db_session.scalars(select(Image))))
        == 1
    )
    assert client.delete(f"/events/{event_id}", headers=b).status_code == 204
    assert client.get(path, headers=a).json()["summary_id"] is None
    assert client.post(path + "/publish", headers=a).json()["summary_id"]
    assert client.get(photo + "file", headers=b).content == sample_png_bytes()


def test_diary_validation_and_file_cleanup(client, pair_tokens, tmp_path):
    a, _ = headers(pair_tokens)
    path = create(client, a)
    data = {
        "day": "2025-05-04",
        "topic": "play",
        "body": "看海",
        "request_id": "unique-004",
    }
    for invalid in ({"body": " "}, {"topic": "invalid"}, {"day": "2025-05-05"}):
        assert (
            client.post(path + "/notes", headers=a, data=data | invalid).status_code
            == 422
        )
    png = ("photos", ("photo.png", sample_png_bytes(), "image/png"))
    for files in ([png] * 7, [png, ("photos", ("bad.png", b"error", "image/png"))]):
        assert (
            client.post(path + "/notes", headers=a, data=data, files=files).status_code
            == 422
        )
        assert not any(p.is_file() for p in (tmp_path / "media").rglob("*"))
    assert client.get(path, headers=a).json()["notes"] == []


def test_role_identity_and_self_edited_profile(client, pair_tokens):
    a, b = headers(pair_tokens)
    profile = {"personality": "慢热", "bio": "我喜欢画画", "food": "不吃辣"}
    mine = client.put("/together/cards", headers=a, json=profile).json()
    other = client.get("/together/cards", headers=b).json()
    assert mine["lulu_user_id"] == other["lulu_user_id"] == pair_tokens["user_a"]["id"]
    assert other["partner"] == mine["mine"]
    assert all(other["partner"][key] == value for key, value in profile.items())
    assert not other["mine"]["bio"]
    assert "慢热" not in client.get("/together/cards", headers=other_book(client)).text


def test_only_author_can_change_unpublished_notes(client, pair_tokens, tmp_path):
    a, b = headers(pair_tokens)
    path = create(client, a)
    payload = {"day": "2025-05-04", "topic": "play", "body": "海", "mood": ""}
    upload = {"photos": ("sea.png", sample_png_bytes(), "image/png")}
    response = client.post(
        path + "/notes",
        headers=a,
        data=dict(payload, request_id="unique-006"),
        files=upload,
    )
    edit = path + "/notes/" + str(response.json()["notes"][0]["id"])
    assert client.patch(edit, headers=b, json=payload).status_code == 404
    assert client.delete(edit, headers=b).status_code == 404
    assert (
        client.patch(edit, headers=a, json=dict(payload, day="2025-05-05")).status_code
        == 422
    )
    note = client.patch(edit, headers=a, json=dict(payload, body="日落")).json()[
        "notes"
    ][0]
    assert note["body"] == "日落" and note["photo_count"] == 1
    assert client.delete(edit, headers=a).json()["notes"] == []
    assert not any(p.is_file() for p in (tmp_path / "media").rglob("*"))
    response = client.post(
        path + "/notes", headers=a, data=dict(payload, request_id="unique-007")
    )
    edit = path + "/notes/" + str(response.json()["notes"][0]["id"])
    client.post(path + "/publish", headers=b).raise_for_status()
    assert client.patch(edit, headers=a, json=payload).status_code == 409
    assert client.delete(edit, headers=a).status_code == 409


def test_recording_today_does_not_send_a_planning_invitation(
    client, pair_tokens, monkeypatch
):
    a, _ = headers(pair_tokens)
    calls = []
    monkeypatch.setattr(
        "app.api.routes.meeting_sessions.notify_meeting_planned",
        lambda **kw: calls.append(kw),
    )
    monkeypatch.setattr(
        "app.api.routes.meeting_sessions.notify_partner",
        lambda *args: calls.append(args),
    )
    day = local_today().isoformat()
    response = client.post(
        "/meeting-sessions",
        headers=a,
        json={
            "purpose": "diary",
            "started_on": day,
            "ended_on": day,
            "title": "今天",
        },
    )
    assert response.status_code == 201
    assert not calls


def test_merge_and_cancel_keep_notes_available_in_their_original_date_range(
    client, pair_tokens
):
    a, b = headers(pair_tokens)
    path = create(client, a)
    data = {
        "day": "2025-05-04",
        "topic": "food",
        "body": "鱼汤",
        "request_id": "unique-009",
    }
    client.post(path + "/notes", headers=a, data=data).raise_for_status()
    merged = client.post(
        "/meeting-sessions",
        headers=b,
        json={
            "title": "多住一晚",
            "started_on": "2025-05-04",
            "ended_on": "2025-05-05",
        },
    ).json()
    assert path == f"/meeting-diary/{merged['id']}"
    assert len(client.get(path, headers=b).json()["notes"]) == 1
    client.delete(f"/meeting-sessions/{merged['id']}", headers=b).raise_for_status()
    new_path = create(client, a)
    assert client.get(new_path, headers=b).json()["notes"][0]["body"] == "鱼汤"
