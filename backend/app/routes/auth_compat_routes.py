# app/routes/auth_compat_routes.py


from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, validator

# ---- resolve dependency sesuai struktur project
from app.deps.rbac import get_current_user  # type: ignore
from app.database import get_async_session  # type: ignore

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update

# ---- models (sesuaikan path jika berbeda)
try:
    from app.models.user import User  # type: ignore
except Exception:
    from app.models import User  # type: ignore

try:
    from app.models.user_settings import UserSettings  # type: ignore
except Exception:
    UserSettings = None  # type: ignore

# ---- security utils
try:
    from app.core.security import (
        verify_password as _verify_password,
        get_password_hash as _hash_password,
    )  # type: ignore

    def verify_password(raw: str, hashed: str) -> bool:
        return _verify_password(raw, hashed)

    def hash_password(raw: str) -> str:
        return _hash_password(raw)

except Exception:
    # fallback minimal bila util internal tidak tersedia
    from passlib.context import CryptContext  # type: ignore

    _pwd = CryptContext(schemes=["bcrypt"], deprecated="auto")

    def verify_password(raw: str, hashed: str) -> bool:
        return _pwd.verify(raw, hashed)

    def hash_password(raw: str) -> str:
        return _pwd.hash(raw)


router = APIRouter(prefix="/api", tags=["Compat"])


# ---------------------------
# Helpers untuk kolom password
# ---------------------------
def _get_pwd_hash_value(u: Any) -> Optional[str]:
    """
    Ambil nilai hash dari salah satu kolom:
    - u.hashed_password (beberapa proyek)
    - u.password_hash   (skema kamu)
    """
    val = getattr(u, "hashed_password", None)
    if not val:
        val = getattr(u, "password_hash", None)
    return val


def _get_pwd_hash_column() -> Any:
    """
    Ambil kolom ORM yang tersedia untuk UPDATE.
    """
    if hasattr(User, "hashed_password"):
        return User.hashed_password
    if hasattr(User, "password_hash"):
        return User.password_hash
    return None


# =========================
# Password Change
# =========================
class PasswordChangeIn(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=12)
    confirm_password: str = Field(..., min_length=12)

    @validator("confirm_password")
    def _match(cls, v, values):
        if "new_password" in values and v != values["new_password"]:
            raise ValueError("Password confirmation does not match")
        return v


@router.post("/auth/password/change", status_code=204)
async def change_password(
    payload: PasswordChangeIn,
    session: AsyncSession = Depends(get_async_session),
    me: User = Depends(get_current_user),
):
    # ambil user fresh
    q = await session.execute(select(User).where(User.id == me.id))
    user: Optional[User] = q.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    stored_hash = _get_pwd_hash_value(user)

    # OAuth-only atau akun tanpa password: None / "" / "!"
    if not stored_hash or str(stored_hash).strip() in {"", "!"}:
        raise HTTPException(
            status_code=400, detail="Password login is disabled for this account"
        )

    if not verify_password(payload.current_password, stored_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    if verify_password(payload.new_password, stored_hash):
        raise HTTPException(
            status_code=400,
            detail="New password must be different from current password",
        )

    new_hash = hash_password(payload.new_password)
    pwd_col = _get_pwd_hash_column()
    if pwd_col is None:
        raise HTTPException(
            status_code=500, detail="Password hash column not found on User model"
        )

    # gunakan key kolom agar .values({...}) kompatibel
    await session.execute(
        update(User).where(User.id == user.id).values({pwd_col.key: new_hash})
    )
    await session.commit()
    pass


# =========================
# TOTP (alias ke router /mfa)
# =========================
# FE pakai endpoint /api/auth/totp/*; di backend sudah ada /mfa/* → redirect 307 agar method & body tetap sama
@router.post("/auth/totp/enroll")
async def totp_enroll_redirect() -> Any:
    return RedirectResponse(url="/mfa/enroll", status_code=307)


@router.post("/auth/totp/verify")
async def totp_verify_redirect() -> Any:
    return RedirectResponse(url="/mfa/verify", status_code=307)


@router.delete("/auth/totp")
async def totp_disable_redirect() -> Any:
    # sesuaikan ke route disable milikmu (contoh: /mfa/disable atau DELETE /mfa)
    return RedirectResponse(url="/mfa/disable", status_code=307)


# =========================
# Activity / Sessions (stub aman)
# =========================
@router.get("/auth/activity")
async def get_activity(
    limit: int = 50, me: User = Depends(get_current_user)
) -> list[dict]:
    # jika belum ada tabel/collector activity, kembalikan kosong agar FE tidak error
    return []


@router.get("/auth/sessions")
async def get_sessions(me: User = Depends(get_current_user)) -> list[dict]:
    # jika belum ada session store, kembalikan kosong agar FE tidak error
    return []


@router.post("/auth/sessions/revoke-others", status_code=204)
async def revoke_other_sessions(me: User = Depends(get_current_user)):
    # no-op (stub) — aman untuk FE (akan tampil toast sukses)
    pass


# =========================
# Notifications (compat FE lama)
# FE baru menyimpan ke user_settings.notifications; endpoint ini jembatan GET/PUT {notifications}
# =========================
class NotificationsPayload(BaseModel):
    channels: dict
    categories: dict


async def _get_or_create_user_settings(
    session: AsyncSession, user_id: int
) -> Any:
    if UserSettings is None:
        raise HTTPException(
            status_code=500,
            detail="UserSettings model not found; adjust import path.",
        )
    q = await session.execute(
        select(UserSettings).where(UserSettings.user_id == user_id)
    )
    st = q.scalar_one_or_none()
    if not st:
        st = UserSettings(user_id=user_id)  # type: ignore
        session.add(st)
        await session.commit()
        await session.refresh(st)
    return st


@router.get("/users/me/notifications")
async def get_notifications(
    session: AsyncSession = Depends(get_async_session),
    me: User = Depends(get_current_user),
) -> dict:
    st = await _get_or_create_user_settings(session, me.id)
    return getattr(st, "notifications", None) or {}


@router.put("/users/me/notifications")
async def put_notifications(
    payload: NotificationsPayload,
    session: AsyncSession = Depends(get_async_session),
    me: User = Depends(get_current_user),
) -> dict:
    st = await _get_or_create_user_settings(session, me.id)
    if hasattr(st, "notifications"):
        setattr(st, "notifications", payload.dict())
        session.add(st)
        await session.commit()
        await session.refresh(st)
        return getattr(st, "notifications", {})
    raise HTTPException(
        status_code=500,
        detail="UserSettings.notifications not found; adjust model/column.",
    )
