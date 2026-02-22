# backend/app/auth.py


import os
from typing import Any, Dict, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import decode_access_token
from app.database import get_async_session
from app.models.user import User
from app.services.sessions import assert_session_active

# TokenUrl hanya untuk dokumentasi OpenAPI
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=True)


def _allow_jti_as_session_id() -> bool:
    """
    Transitional toggle untuk token lama yang belum punya sid/session_id.
    Default OFF (lebih aman).
    """
    v = os.getenv("ALLOW_JTI_AS_SESSION_ID", "").strip().lower()
    return v in {"1", "true", "yes", "y", "on"}


def _extract_sid_from_claims(claims: Dict[str, Any]) -> Optional[str]:
    """
    Ambil session identifier yang stabil.
    Prioritas: sid/session_id/sessionid, (opsional transitional) jti.
    """
    for k in ("sid", "session_id", "sessionid"):
        v = claims.get(k)
        if v:
            return str(v)

    if _allow_jti_as_session_id():
        v = claims.get("jti")
        if v:
            return str(v)

    return None


async def get_user_by_id(session: AsyncSession, user_id: int) -> User | None:
    """
    Ambil user (tidak soft-deleted) berdasarkan ID.
    """
    stmt = select(User).where(User.id == user_id, User.deleted_at.is_(None))
    return (await session.execute(stmt)).scalar_one_or_none()


async def get_current_user(token: str, session: AsyncSession) -> User:
    """
    Validasi ACCESS token bearer (fail-closed):
      - decode_access_token(): verify signature/exp/iss/aud
      - enforce type == 'access'
      - enforce server-side session active (revocation)
      - load user dari DB & pastikan aktif dan tidak soft-deleted
    """
    credentials_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials.",
        headers={"WWW-Authenticate": "Bearer"},
    )

    try:
        claims = decode_access_token(token)

        # Defense-in-depth: pastikan hanya access token
        if str(claims.get("type", "")).lower() != "access":
            raise credentials_exc

        sub = claims.get("sub")
        if not sub:
            raise credentials_exc

        user_id = int(str(sub))

        sid = _extract_sid_from_claims(claims)
        if not sid:
            # tanpa session id, logout/revoke tidak bisa efektif → fail-closed
            raise credentials_exc

        # Fail-closed: jika session store bermasalah / revoked / missing => treat as invalid creds
        await assert_session_active(session, user_id=int(user_id), session_id=str(sid))

        user = await get_user_by_id(session, int(user_id))
        if not user:
            raise credentials_exc

        if not getattr(user, "is_active", True):
            raise credentials_exc

        return user

    except HTTPException:
        # Pastikan semua auth failure konsisten 401 + WWW-Authenticate
        raise credentials_exc
    except Exception:
        raise credentials_exc


# ========== FastAPI dependencies (digunakan di router) ==========

async def dep_current_user(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_async_session),
) -> User:
    """
    Dependency standar untuk endpoint protected.
    """
    return await get_current_user(token, session)


async def dep_current_active_user(
    current_user: User = Depends(dep_current_user),
) -> User:
    """
    Pastikan user aktif (tidak dinonaktifkan/terhapus).
    (Sudah dicek di get_current_user; tetap dipertahankan untuk kompatibilitas.)
    """
    if not getattr(current_user, "is_active", True) or getattr(current_user, "deleted_at", None) is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    return current_user


async def dep_current_admin(
    current_user: User = Depends(dep_current_active_user),
) -> User:
    """
    Batasi akses admin saja (source of truth dari DB).
    """
    if not getattr(current_user, "is_superuser", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return current_user
