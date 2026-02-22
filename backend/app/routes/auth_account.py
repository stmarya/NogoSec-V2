# backend/app/routes/auth_account.py


import datetime as dt
from typing import Optional, List, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from jose import JWTError, ExpiredSignatureError, jwt

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.security import verify_password, hash_password
from app.core.config import settings
from app.services.audit import log_event

router = APIRouter(prefix="/auth", tags=["Auth-Account"])


# -----------------------------
# Models
# -----------------------------
class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1)
    new_password: str = Field(min_length=12)


class EmailChangeRequestIn(BaseModel):
    new_email: EmailStr


class EmailChangeConfirmIn(BaseModel):
    token: str = Field(min_length=10)


class SessionOut(BaseModel):
    session_id: str
    user_agent: Optional[str] = None
    ip: Optional[str] = None
    created_at: Optional[dt.datetime] = None
    last_seen_at: Optional[dt.datetime] = None
    revoked: bool = False
    is_current: bool = False


# -----------------------------
# Helpers
# -----------------------------
JWT_TYPE_EMAIL_CHANGE = "email_change"
EMAIL_CHANGE_TTL_MIN = 60


def _utcnow() -> dt.datetime:
    # ✅ Sonar S6903 fix: timezone-aware
    return dt.datetime.now(dt.timezone.utc)


def _get_current_session_id(request: Request) -> Optional[str]:
    """
    Ambil session id dari:
    1) cookie 'session_id' (kalau ada),
    2) header Authorization Bearer AT (claim 'sid') kalau ada.
    """
    try:
        sid = request.cookies.get("session_id")
        if sid:
            return sid
    except Exception:
        pass

    try:
        auth = request.headers.get("Authorization") or ""
        if auth.lower().startswith("bearer "):
            token = auth.split(" ", 1)[1].strip()
            # Signature verified (python-jose) — kalau gagal, fallback None.
            payload = jwt.decode(
                token,
                settings.SECRET_KEY,
                algorithms=[settings.ALGORITHM],
                options={
                    "verify_signature": True,
                    "verify_aud": False,
                    "verify_iss": False,
                },
            )
            sid_val = payload.get("sid")
            return str(sid_val) if sid_val else None
    except Exception:
        pass

    return None


# -----------------------------
# Password
# -----------------------------
@router.post("/change-password", status_code=200)
async def change_password(
    payload: ChangePasswordIn,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    row = (
        await session.execute(
            text("SELECT password_hash FROM users WHERE id=:uid AND deleted_at IS NULL"),
            {"uid": int(user.id)},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="User not found")

    if not verify_password(payload.current_password, row["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    new_hash = hash_password(payload.new_password)
    await session.execute(
        text("UPDATE users SET password_hash=:ph, updated_at=now() WHERE id=:uid"),
        {"ph": new_hash, "uid": int(user.id)},
    )
    await session.commit()

    await log_event(
        session,
        "password_changed",
        actor_user_id=int(user.id),
        tenant_id=None,
        request=request,
    )
    return {"message": "Password updated"}


# -----------------------------
# Email change (verified)
# -----------------------------
@router.post("/email-change/request", status_code=200)
async def email_change_request(
    payload: EmailChangeRequestIn,
    request: Request,
    return_token: int = 0,  # 0/1 untuk dev
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    exists = (
        await session.execute(
            text(
                "SELECT 1 FROM users "
                "WHERE lower(email)=lower(:e) AND id<>:uid AND deleted_at IS NULL"
            ),
            {"e": str(payload.new_email), "uid": int(user.id)},
        )
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Email already in use")

    now = _utcnow()
    exp = now + dt.timedelta(minutes=EMAIL_CHANGE_TTL_MIN)

    token = jwt.encode(
        {
            "sub": str(user.id),
            "type": JWT_TYPE_EMAIL_CHANGE,
            "new": str(payload.new_email),
            "iat": int(now.timestamp()),
            "exp": int(exp.timestamp()),
        },
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )

    await log_event(
        session,
        "email_change_requested",
        actor_user_id=int(user.id),
        tenant_id=None,
        request=request,
        details={"new_email": str(payload.new_email)},
    )

    if return_token:
        return {"token": token, "expires_in_minutes": EMAIL_CHANGE_TTL_MIN}

    return {"message": "Verification email sent (dev: token available if return_token=1)"}


@router.post("/email-change/confirm", status_code=200)
async def email_change_confirm(
    payload: EmailChangeConfirmIn,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    try:
        data = jwt.decode(
            payload.token,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM],
            options={
                "verify_signature": True,
                "verify_aud": False,
                "verify_iss": False,
            },
        )
    except ExpiredSignatureError:
        raise HTTPException(status_code=400, detail="Token expired")
    except JWTError:
        raise HTTPException(status_code=400, detail="Invalid token")

    if data.get("type") != JWT_TYPE_EMAIL_CHANGE:
        raise HTTPException(status_code=400, detail="Invalid token type")

    uid = int(data.get("sub") or 0)
    if uid != int(user.id):
        raise HTTPException(status_code=403, detail="Token does not belong to this user")

    new_email = data.get("new")
    if not new_email:
        raise HTTPException(status_code=400, detail="Invalid token payload")

    exists = (
        await session.execute(
            text(
                "SELECT 1 FROM users "
                "WHERE lower(email)=lower(:e) AND id<>:uid AND deleted_at IS NULL"
            ),
            {"e": str(new_email), "uid": int(user.id)},
        )
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="Email already in use")

    await session.execute(
        text("UPDATE users SET email=:e, updated_at=now() WHERE id=:uid"),
        {"e": str(new_email), "uid": int(user.id)},
    )
    await session.commit()

    await log_event(
        session,
        "email_changed",
        actor_user_id=int(user.id),
        tenant_id=None,
        request=request,
        details={"new_email": str(new_email)},
    )
    return {"message": "Email updated"}


# -----------------------------
# Sessions (devices)
# -----------------------------
@router.get("/sessions", response_model=List[SessionOut])
async def list_sessions(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    current_sid = _get_current_session_id(request)
    rows = (
        await session.execute(
            text(
                """
                SELECT session_id, user_agent, ip, created_at, last_seen_at,
                       (revoked_at IS NOT NULL) AS revoked
                FROM user_sessions
                WHERE user_id=:uid
                ORDER BY COALESCE(last_seen_at, created_at) DESC
                """
            ),
            {"uid": int(user.id)},
        )
    ).mappings().all()

    out: List[SessionOut] = []
    for r in rows:
        out.append(
            SessionOut(
                session_id=r["session_id"],
                user_agent=r["user_agent"],
                ip=r["ip"],
                created_at=r["created_at"],
                last_seen_at=r["last_seen_at"],
                revoked=bool(r["revoked"]),
                is_current=bool(current_sid and r["session_id"] == current_sid),
            )
        )
    return out


@router.delete("/sessions/{session_id}", status_code=204)
async def revoke_session(
    session_id: str,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # ✅ Pylance rowcount fix: RETURNING + len()
    res = await session.execute(
        text(
            """
            UPDATE user_sessions
            SET revoked_at=now()
            WHERE user_id=:uid AND session_id=:sid AND revoked_at IS NULL
            RETURNING session_id
            """
        ),
        {"uid": int(user.id), "sid": session_id},
    )
    updated = len(res.all())
    await session.commit()

    if updated:
        await log_event(
            session,
            "session_revoked",
            actor_user_id=int(user.id),
            tenant_id=None,
            request=request,
            details={"session_id": session_id},
        )

    # ✅ Sonar redundant return fix: return None (implicit) is fine
    return None


@router.post("/logout-others", status_code=200)
async def logout_others(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    current_sid = _get_current_session_id(request)

    # ✅ Fix typing: dict can hold str/int
    bind: dict[str, Any] = {"uid": int(user.id)}

    query = """
        UPDATE user_sessions
        SET revoked_at=now()
        WHERE user_id=:uid
          AND revoked_at IS NULL
    """
    if current_sid:
        query += " AND session_id <> :sid"
        bind["sid"] = current_sid

    # ✅ Pylance rowcount fix: RETURNING + len()
    query += " RETURNING 1"

    res = await session.execute(text(query), bind)
    revoked_count = len(res.all())
    await session.commit()

    await log_event(
        session,
        "logout_others",
        actor_user_id=int(user.id),
        tenant_id=None,
        request=request,
        details={"revoked_count": revoked_count},
    )
    return {"revoked": revoked_count}
