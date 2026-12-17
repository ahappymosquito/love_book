"""Device opt-in, persistent VAPID identity and best-effort encrypted alerts for the other partner."""

import base64
import hashlib
import json
import logging
import os
from pathlib import Path
import re
from tempfile import NamedTemporaryFile

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, field_validator
from pywebpush import WebPushException, webpush
from requests import Session as HttpSession
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.dependencies import bearer_scheme, find_pair_for_user, get_current_user
from app.core.config import get_settings
from app.core.database import SessionLocal, get_db
from app.models import DeviceToken, PushSubscription, User
from app.services import token_is_expired

router = APIRouter(prefix="/push", tags=["push"])
logger = logging.getLogger(__name__)

# Only browser-owned push services. Never follow redirects from a client-supplied endpoint.
ENDPOINT = re.compile(
    r"https://(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com"
    r"|[a-z0-9-]+\.notify\.windows\.com)/[a-zA-Z0-9_~%:+/.?=&-]+"
)


def fingerprint(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def key_path() -> Path:
    """Publish the complete private key atomically, including on concurrent first requests."""
    folder = Path(get_settings().media_root) / ".push"
    path = folder / "vapid.pem"
    if not path.exists():
        folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        key = ec.generate_private_key(ec.SECP256R1())
        with NamedTemporaryFile(dir=folder, delete=False) as temp:
            temp.write(key.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
            ))
        try:
            os.link(temp.name, path)
        except FileExistsError:
            pass
        finally:
            Path(temp.name).unlink(missing_ok=True)
    return path


class Endpoint(BaseModel):
    endpoint: str = Field(max_length=2048)

    @field_validator("endpoint")
    @classmethod
    def allowed(cls, value: str) -> str:
        if not ENDPOINT.fullmatch(value):
            raise ValueError("Unsupported push service")
        return value


class Subscription(Endpoint):
    p256dh: str = Field(pattern=r"^[A-Za-z0-9_-]{87}$")
    auth: str = Field(pattern=r"^[A-Za-z0-9_-]{22}$")

    @field_validator("p256dh")
    @classmethod
    def valid_point(cls, value: str) -> str:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), base64.urlsafe_b64decode(value + "="))
        return value


@router.get("/key")
def public_key(response: Response, user: User = Depends(get_current_user)) -> dict[str, str]:
    response.headers["Cache-Control"] = "no-store"
    key = serialization.load_pem_private_key(key_path().read_bytes(), password=None)
    public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return {"public_key": base64.urlsafe_b64encode(public).decode().rstrip("=")}


@router.put("/subscription", status_code=204)
def subscribe(
    payload: Subscription, user: User = Depends(get_current_user),
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme), db: Session = Depends(get_db),
) -> Response:
    digest = fingerprint(payload.endpoint)
    row = db.get(PushSubscription, digest)
    if row and row.user_id != user.id:
        raise HTTPException(status_code=409, detail="请先关闭此设备的旧提醒")
    if not row:
        row = PushSubscription(endpoint_hash=digest, user_id=user.id)
        db.add(row)
    row.endpoint, row.p256dh, row.auth = payload.endpoint, payload.p256dh, payload.auth
    row.session_hash = fingerprint(credentials.credentials)
    db.commit()
    return Response(status_code=204)


@router.delete("/subscription", status_code=204)
def unsubscribe(
    payload: Endpoint, user: User = Depends(get_current_user), db: Session = Depends(get_db),
) -> Response:
    db.execute(delete(PushSubscription).where(
        PushSubscription.endpoint_hash == fingerprint(payload.endpoint), PushSubscription.user_id == user.id
    ))
    db.commit()
    return Response(status_code=204)


def _deliver(row: PushSubscription, path: str) -> None:
    with HttpSession() as http:
        http.max_redirects = 0
        webpush(
            subscription_info={"endpoint": row.endpoint, "keys": {"p256dh": row.p256dh, "auth": row.auth}},
            data=json.dumps({"path": path}),
            vapid_private_key=str(key_path()),
            vapid_claims={"sub": get_settings().app_web_url.rstrip("/")},
            ttl=3600, timeout=6, requests_session=http,
        )


@router.post("/test", status_code=204)
def test_delivery(
    payload: Endpoint, user: User = Depends(get_current_user),
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme), db: Session = Depends(get_db),
) -> Response:
    row = db.get(PushSubscription, fingerprint(payload.endpoint))
    if not row or row.user_id != user.id or row.session_hash != fingerprint(credentials.credentials):
        raise HTTPException(status_code=404, detail="请在本机重新开启提醒")
    if not get_settings().is_production:
        raise HTTPException(status_code=503, detail="仅正式环境可以发送提醒")
    try:
        _deliver(row, "/me")
    except Exception as error:
        logger.warning("Device test failed (%s)", type(error).__name__)
        raise HTTPException(status_code=503, detail="暂时无法发送测试提醒") from None
    return Response(status_code=204)


def notify_partner(user_id: int, path: str) -> None:
    """Runs after commit. Development may use a production database, so never deliver from it."""
    if not get_settings().is_production:
        return
    try:
        with SessionLocal() as db:
            rows = db.scalars(select(PushSubscription).where(PushSubscription.user_id == user_id)).all()
            if not rows:
                return
            pair = find_pair_for_user(db, user_id)
            sessions = {
                fingerprint(token.token) for token in db.scalars(select(DeviceToken).where(DeviceToken.user_id == user_id))
                if not token_is_expired(token)
            } if pair and not pair.dissolved_at else set()
            for row in rows:
                if row.session_hash not in sessions or not ENDPOINT.fullmatch(row.endpoint):
                    db.delete(row)
                    continue
                try:
                    _deliver(row, path)
                except WebPushException as error:
                    code = getattr(error.response, "status_code", None)
                    if code in (404, 410):
                        db.delete(row)
                    else:
                        logger.warning("Push service rejected delivery, status=%s", code)
                except Exception as error:
                    logger.warning("Push delivery failed (%s)", type(error).__name__)
            db.commit()
    except Exception as error:
        logger.warning("Push unavailable (%s)", type(error).__name__)
