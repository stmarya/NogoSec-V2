# backend/app/routes/auth_sessions.py



from typing import Optional, Any, List, Callable, TypeVar, cast

from fastapi import APIRouter, Depends, Request, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.limiter import limiter
from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.services.sessions import (
    extract_current_sid,
    touch_session,
    list_sessions,
    revoke_session,
    revoke_other_sessions,
)
from app.services.audit import log_event

# ✅ Strict prefix: /api/auth/*
router = APIRouter(prefix="/api/auth", tags=["Auth-Sessions"])

F = TypeVar("F", bound=Callable[..., Any])


def _rl(limit: str) -> Callable[[F], F]:
    """Rate-limit decorator that becomes a no-op when RATE_LIMIT_ENABLED is false."""
    if bool(getattr(settings, "RATE_LIMIT_ENABLED", False)):
        return cast(Callable[[F], F], limiter.limit(limit))
    return cast(Callable[[F], F], lambda fn: fn)


class SessionOut(BaseModel):
    session_id: str
    user_agent: Optional[str] = None
    ip: Optional[str] = None
    created_at: Optional[str] = None
    last_seen_at: Optional[str] = None
    revoked: bool = False
    is_current: bool = False


class SessionsResponse(BaseModel):
    items: List[SessionOut]


def _get_client_ip(request: Request) -> Optional[str]:
    """
    Prefer request.client.host (will reflect X-Forwarded-For if ProxyHeadersMiddleware enabled).
    Fallback to header only if client is missing.
    """
    if request.client and request.client.host:
        return request.client.host

    xff = request.headers.get("x-forwarded-for") or request.headers.get("X-Forwarded-For")
    if xff:
        return xff.split(",")[0].strip() or None
    return None


def _get_user_agent(request: Request) -> Optional[str]:
    return request.headers.get("user-agent") or request.headers.get("User-Agent")


@router.get("/sessions", response_model=SessionsResponse)
@_rl("30/minute")
async def get_sessions(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    sid = extract_current_sid(request)
    sid_str = str(sid) if sid else None

    ua = _get_user_agent(request)
    ip = _get_client_ip(request)

    # Touch only if we have sid (best-effort). Use commit=False; we'll commit once.
    if sid_str:
        try:
            await touch_session(
                session,
                user_id=int(user.id),
                session_id=sid_str,
                user_agent=ua,
                ip=ip,
                commit=False,
            )
        except Exception:
            # touch_session sudah best-effort; tetap lanjut
            pass

    rows = await list_sessions(session, user_id=int(user.id))

    items: List[SessionOut] = []
    for r in rows:
        rid = str(r["session_id"])
        items.append(
            SessionOut(
                session_id=rid,
                user_agent=r.get("user_agent"),
                ip=r.get("ip"),
                created_at=r.get("created_at").isoformat() if r.get("created_at") else None,
                last_seen_at=r.get("last_seen_at").isoformat() if r.get("last_seen_at") else None,
                revoked=bool(r.get("revoked_at")),
                is_current=bool(sid_str and rid == sid_str),
            )
        )

    # Commit best-effort for touch (if any). Do not fail the endpoint if commit fails.
    try:
        await session.commit()
    except Exception:
        try:
            await session.rollback()
        except Exception:
            pass

    # audit (best-effort; do not break main flow)
    try:
        await log_event(
            session,
            event_type="session_list",
            actor_user_id=int(user.id),
            tenant_id=getattr(request.state, "tenant_id", None),
            request=request,
            details={"count": len(items)},
            commit=False,
        )
        await session.commit()
    except Exception:
        # audit gagal tidak perlu rollback transaksi utama
        try:
            await session.rollback()
        except Exception:
            pass

    return SessionsResponse(items=items)


@router.delete("/sessions/{session_id}")
@_rl("10/minute")
async def delete_session(
    session_id: str,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # commit=False so the router controls the transaction boundary.
    affected = await revoke_session(
        session,
        user_id=int(user.id),
        session_id=str(session_id),
        commit=False,
    )
    if affected == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found or already revoked",
        )

    # Commit revoke (primary effect)
    try:
        await session.commit()
    except Exception:
        try:
            await session.rollback()
        except Exception:
            pass
        raise HTTPException(status_code=500, detail="Failed to revoke session")

    # audit (best-effort)
    try:
        await log_event(
            session,
            event_type="session_revoke",
            actor_user_id=int(user.id),
            tenant_id=getattr(request.state, "tenant_id", None),
            request=request,
            details={"session_id": str(session_id)},
            commit=False,
        )
        await session.commit()
    except Exception:
        # do not break main flow
        try:
            await session.rollback()
        except Exception:
            pass

    return {"status": "ok"}


@router.post("/logout-others")
@_rl("5/minute")
async def logout_others(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    sid_current = extract_current_sid(request)
    sid_current_str = str(sid_current) if sid_current else None

    affected = await revoke_other_sessions(
        session,
        user_id=int(user.id),
        current_session_id=sid_current_str,
        commit=False,
    )

    # Commit revoke (primary effect)
    try:
        await session.commit()
    except Exception:
        try:
            await session.rollback()
        except Exception:
            pass
        raise HTTPException(status_code=500, detail="Failed to revoke other sessions")

    # audit (best-effort)
    try:
        await log_event(
            session,
            event_type="logout_others",
            actor_user_id=int(user.id),
            tenant_id=getattr(request.state, "tenant_id", None),
            request=request,
            details={"affected": int(affected), "sid_current": sid_current_str},
            commit=False,
        )
        await session.commit()
    except Exception:
        # do not break main flow
        try:
            await session.rollback()
        except Exception:
            pass

    return {"status": "ok", "affected": affected}
