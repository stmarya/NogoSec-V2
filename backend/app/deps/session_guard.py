# backend/app/deps/session_guard.py


import os
from typing import Optional, Dict, Any

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_user, get_claims
from app.models.user import User
from app.services.sessions import assert_session_active, touch_session


def _env_true(name: str, default: bool = False) -> bool:
    v = os.getenv(name)
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


def _extract_sid_from_claims(claims: Dict[str, Any]) -> Optional[str]:
    # Primary: sid (new standard)
    for k in ("sid", "session_id", "sessionid"):
        v = claims.get(k)
        if v:
            return str(v)

    # Optional backward-compat: allow jti as session id ONLY if explicitly enabled
    if _env_true("ALLOW_JTI_AS_SESSION_ID", default=False):
        v = claims.get("jti")
        if v:
            return str(v)

    return None


def _get_client_ip(request: Request) -> Optional[str]:
    return request.client.host if request.client else None


def _get_user_agent(request: Request) -> Optional[str]:
    return request.headers.get("user-agent") or request.headers.get("User-Agent")


async def ensure_active_session(
    req: Request,
    db: AsyncSession = Depends(get_async_session),
    claims: dict = Depends(get_claims),
    user: User = Depends(get_current_user),
):
    """
    Dependency opsional untuk endpoint yang ingin:
    - memastikan session masih aktif (belum revoked) (fail-closed)
    - update last_seen_at (best-effort)

    Penting:
    - Tidak decode JWT di sini.
    - get_claims/get_current_user adalah single source of truth untuk verifikasi token.
    """
    sid = _extract_sid_from_claims(claims)
    if not sid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session")

    # Defense-in-depth
    await assert_session_active(db, user_id=int(user.id), session_id=str(sid))

    # Best-effort touch last_seen
    try:
        await touch_session(
            db,
            user_id=int(user.id),
            session_id=str(sid),
            user_agent=_get_user_agent(req),
            ip=_get_client_ip(req),
        )
    except Exception:
        pass

    return {"user": user, "sid": sid}
