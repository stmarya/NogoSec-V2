# backend/app/routes/auth_email.py


import os
import hmac
import hashlib
import json
import base64
import time
from typing import Dict, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, EmailStr
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.services.audit import log_event

router = APIRouter(prefix="/auth", tags=["Auth"])

# Fail-closed: jangan pernah ada default "change-me" untuk signing secret.
SECRET_KEY = os.getenv("SECRET_KEY")
if not SECRET_KEY or SECRET_KEY.strip().lower() in {"change-me", "changeme", "default", "secret"} or len(SECRET_KEY) < 32:
    raise RuntimeError(
        "SECRET_KEY must be set to a strong random value (>= 32 chars). "
        "Set it in environment / .env and rotate if previously weak."
    )

# Dev-only escape hatch (explicit opt-in)
ALLOW_RETURN_EMAIL_CHANGE_TOKEN = os.getenv("ALLOW_RETURN_EMAIL_CHANGE_TOKEN", "0") == "1"


def _b64e(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).decode().rstrip("=")


def _b64d(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _sign(payload: Dict[str, Any], exp_seconds: int = 1800) -> str:
    data = dict(payload)
    data["exp"] = int(time.time()) + exp_seconds
    raw = json.dumps(data, separators=(",", ":"), sort_keys=True).encode()
    sig = hmac.new(SECRET_KEY.encode(), raw, hashlib.sha256).digest()
    return _b64e(raw) + "." + _b64e(sig)


def _unsign(token: str) -> Dict[str, Any]:
    try:
        raw_b64, sig_b64 = token.split(".", 1)
        raw = _b64d(raw_b64)
        sig = _b64d(sig_b64)

        expected = hmac.new(SECRET_KEY.encode(), raw, hashlib.sha256).digest()
        if not hmac.compare_digest(sig, expected):
            raise ValueError("Bad signature")

        data = json.loads(raw.decode())
        if int(data.get("exp", 0)) < int(time.time()):
            raise ValueError("Token expired")

        return data
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or expired token")


class EmailChangeReq(BaseModel):
    new_email: EmailStr


class EmailChangeConfirm(BaseModel):
    token: str


@router.post("/email-change/request")
async def request_email_change(
    body: EmailChangeReq,
    request: Request,
    return_token: int = Query(0, ge=0, le=1),
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    new_email = body.new_email.strip().lower()
    if new_email == str(getattr(user, "email", "")).strip().lower():
        raise HTTPException(status_code=400, detail="New email must be different")

    # Unik email
    row = await session.execute(
        text(
            "SELECT 1 FROM users "
            "WHERE email = :e AND id <> :uid AND deleted_at IS NULL "
            "LIMIT 1"
        ),
        {"e": new_email, "uid": int(user.id)},
    )
    if row.scalar() is not None:
        raise HTTPException(status_code=409, detail="Email already in use")

    # Build token
    token = _sign(
        {
            "purpose": "email_change",
            "sub": int(user.id),
            "new_email": new_email,
            "nonce": os.urandom(16).hex(),
        },
        exp_seconds=1800,  # 30 menit
    )

    # Tenant best-effort: sesuaikan kalau sumber tenant_id kamu berbeda
    tenant_id = getattr(user, "tenant_id", None)

    # FIX Sonar + konsistensi audit:
    # kirim tenant_id & request sebagai argumen (positional) agar analyzer tidak salah deteksi.
    await log_event(
        session,
        "email_change_requested",
        int(user.id),
        tenant_id,
        request,
        {"new_email": new_email},
    )

    # Dev-only: jangan bocorkan token di staging/prod
    if return_token:
        if not ALLOW_RETURN_EMAIL_CHANGE_TOKEN:
            raise HTTPException(status_code=403, detail="return_token is disabled")
        return {"status": "ok", "token": token}

    # TODO: kirim email berisi link konfirmasi (mailer)
    return {"status": "ok"}


@router.post("/email-change/confirm")
async def confirm_email_change(
    body: EmailChangeConfirm,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    data = _unsign(body.token)
    if data.get("purpose") != "email_change":
        raise HTTPException(status_code=400, detail="Invalid token purpose")

    sub = int(data.get("sub"))
    if sub != int(user.id):
        raise HTTPException(status_code=403, detail="Token does not belong to you")

    new_email = str(data.get("new_email") or "").strip().lower()
    if not new_email:
        raise HTTPException(status_code=400, detail="Missing new_email in token")

    # Pastikan tetap unik saat confirm
    row = await session.execute(
        text(
            "SELECT 1 FROM users "
            "WHERE email = :e AND id <> :uid AND deleted_at IS NULL "
            "LIMIT 1"
        ),
        {"e": new_email, "uid": int(user.id)},
    )
    if row.scalar() is not None:
        raise HTTPException(status_code=409, detail="Email already in use")

    # Update
    await session.execute(
        text("UPDATE users SET email = :e WHERE id = :uid"),
        {"e": new_email, "uid": int(user.id)},
    )
    await session.commit()

    tenant_id = getattr(user, "tenant_id", None)

    await log_event(
        session,
        "email_changed",
        int(user.id),
        tenant_id,
        request,
        {"new_email": new_email},
    )

    return {"status": "ok", "email": new_email}
