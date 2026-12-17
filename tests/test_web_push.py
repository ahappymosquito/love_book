"""Exercise device ownership, locked content, VAPID encryption and subscription expiry without external delivery."""

import base64
from datetime import timedelta
from unittest.mock import Mock

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from requests import Response
from sqlalchemy.orm import Session

from app import web_push
from app.models import DeviceToken, PushSubscription, utc_now
from tests.conftest import auth


def subscription() -> dict:
    public = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    return {
        "endpoint": "https://web.push.apple.com/test-only",
        "auth": base64.urlsafe_b64encode(bytes(range(16))).decode().rstrip("="),
        "p256dh": base64.urlsafe_b64encode(public).decode().rstrip("="),
    }


def test_device_access_and_endpoint_validation(client: TestClient, pair_tokens: dict) -> None:
    a, b = auth(pair_tokens["user_a_token"]), auth(pair_tokens["user_b_token"])
    assert client.get("/push/key").status_code == 401
    key = client.get("/push/key", headers=a).json()["public_key"]
    assert len(key) == 87 and key == client.get("/push/key", headers=b).json()["public_key"]
    data = subscription()
    route = "/push/subscription"
    for invalid in ("https://example.org/a", "https://web.push.apple.com.example.org/a", "http://web.push.apple.com/a"):
        assert client.put(route, headers=a, json={**data, "endpoint": invalid}).status_code == 422
    assert client.put(route, headers=a, json={**data, "p256dh": "A" * 87}).status_code == 422
    assert client.put(route, headers=a, json=data).status_code == 204
    assert client.put(route, headers=a, json=data).status_code == 204
    assert client.request("DELETE", route, headers=b, json=data).status_code == 204
    assert client.put(route, headers=b, json=data).status_code == 409
    assert client.request("DELETE", route, headers=a, json=data).status_code == 204
    assert client.put(route, headers=b, json=data).status_code == 204


def test_push_delivery_and_cleanup(client: TestClient, pair_tokens: dict, db_session: Session, monkeypatch) -> None:
    a, b = auth(pair_tokens["user_a_token"]), auth(pair_tokens["user_b_token"])
    data = subscription()
    assert client.put("/push/subscription", headers=b, json=data).status_code == 204
    digest = web_push.fingerprint(data["endpoint"])
    recipient = db_session.get(PushSubscription, digest).user_id
    monkeypatch.setattr(web_push, "SessionLocal", lambda: Session(db_session.get_bind()))
    response = Response()
    response.status_code = 201
    response._content = b""
    transport = Mock(return_value=response)
    monkeypatch.setattr(web_push.HttpSession, "post", transport)
    settings = web_push.get_settings()
    settings.app_env = "development"
    web_push.notify_partner(recipient, "/timeline/1")
    transport.assert_not_called()
    settings.app_env = "production"
    settings.app_web_url = "https://book.example.org"
    event = client.post("/events", headers=a, json={"title": "private-title", "visibility_mode": "mutual_submit"})
    assert event.status_code == 201
    transport.assert_called_once()
    delivery = transport.call_args.kwargs
    assert delivery["headers"]["content-encoding"] == "aes128gcm"
    assert delivery["headers"]["authorization"].startswith("vapid ")
    assert b"private-title" not in delivery["data"] and b"timeline" not in delivery["data"]
    post = Mock()
    monkeypatch.setattr(web_push, "webpush", post)
    path = f"/events/{event.json()['id']}/comments"
    assert client.post(path, headers=b, json={"text": "mine"}).status_code == 201
    post.assert_not_called()
    assert client.post(path, headers=a, json={"text": "other"}).status_code == 201
    assert post.call_args.kwargs["data"] == '{"path": "/timeline/%s"}' % event.json()["id"]
    response.status_code = 410
    post.side_effect = web_push.WebPushException("gone", response=response)
    web_push.notify_partner(recipient, "/timeline/1")
    db_session.expire_all()
    assert db_session.get(PushSubscription, digest) is None
    assert client.put("/push/subscription", headers=b, json=data).status_code == 204
    db_session.get(DeviceToken, pair_tokens["user_b_token"]).expires_at = utc_now() - timedelta(days=1)
    db_session.commit()
    post.reset_mock()
    web_push.notify_partner(recipient, "/timeline/1")
    post.assert_not_called()
    assert db_session.get(PushSubscription, digest) is None
