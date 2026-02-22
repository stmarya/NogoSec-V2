# app/deps/rbac.py


import os
from typing import List, Set, Dict, Any, Optional

from fastapi import Depends, HTTPException, Security, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models.user import User

# Strict JWT verification (signature/exp/iss/aud)
from app.core.security import decode_access_token

# Server-side session enforcement (logout/revoke efektif)
from app.services.sessions import assert_session_active

# Server-side RBAC source of truth
from app.services.rbac import get_user_role_and_permissions


def _unauthorized() -> HTTPException:
    # Konsisten 401 untuk seluruh auth failure
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unauthorized",
        headers={"WWW-Authenticate": "Bearer"},
    )


# IMPORTANT:
# - Token source is Authorization: Bearer <token>
# - Query-string token is disabled by default for security hardening.
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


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


def get_claims(
    bearer_token: Optional[str] = Security(oauth2_scheme),
) -> dict:
    """
    Decode & verifikasi token (signature/exp/iss/aud) + fail-closed token type.
    Hanya access token yang boleh dipakai untuk endpoint protected.

    Sumber token:
    - Authorization: Bearer <token>
    """
    token = (bearer_token or "").strip()

    if not token:
        raise _unauthorized()

    try:
        claims = decode_access_token(token)
    except Exception as e:
        raise _unauthorized()

    if str(claims.get("type", "")).lower() != "access":
        raise _unauthorized()

    return claims


async def get_current_user(
    claims: dict = Depends(get_claims),
    session: AsyncSession = Depends(get_async_session),
) -> User:
    """
    Fail-closed...
    """
    try:
        uid = int(str(claims.get("sub")))
    except Exception as e:
        raise _unauthorized()

    sid = _extract_sid_from_claims(claims)
    if not sid:
        raise _unauthorized()

    # Enforce server-side session revocation
    try:
        await assert_session_active(session, user_id=int(uid), session_id=str(sid))
    except HTTPException:
        raise _unauthorized()
    except Exception as e:
        raise _unauthorized()

    user = await session.get(User, uid)
    if not user or getattr(user, "deleted_at", None):
        raise _unauthorized()

    if not getattr(user, "is_active", True):
        raise _unauthorized()

    return user


async def get_current_admin(
    current_user: User = Depends(get_current_user),
) -> User:
    """
    Superuser-only guard (admin-level).
    """
    if not getattr(current_user, "is_superuser", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return current_user


def require_perms(*needed: str):
    """
    Dependency untuk mensyaratkan permissions berbasis DB (server-side).
    """
    needed_slugs: List[str] = [p.strip().lower() for p in needed if p and p.strip()]
    needed_set: Set[str] = set(needed_slugs)

    async def _dep(
        current_user: User = Depends(get_current_user),
        session: AsyncSession = Depends(get_async_session),
    ) -> None:
        # Superuser => allow all
        if getattr(current_user, "is_superuser", False):
            return

        rbac = await get_user_role_and_permissions(
            session,
            user_id=int(current_user.id),
            is_superuser=False,
        )
        perms = {str(p).strip().lower() for p in (rbac.permissions or []) if str(p).strip()}
        if needed_set - perms:
            # Jangan bocorkan missing perms
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    return _dep
