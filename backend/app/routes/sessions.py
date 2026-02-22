# backend/app/routes/sessions.py


from typing import List, Optional
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.security import decode_access_token
from app.services.audit import log_event

router = APIRouter(prefix="/auth", tags=["Auth"])

def _extract_session_id(request: Request) -> Optional[str]:
    # 1) Header custom
    sid = request.headers.get("X-Session-ID")
    if sid:
        return sid.strip()
    # 2) Cookie umum
    for key in ("session_id", "sid"):
        if key in request.cookies:
            return (request.cookies.get(key) or "").strip()
    # 3) Dari access token (sid / session_id / jti)
    auth = request.headers.get("Authorization") or ""
    if auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1]
        try:
            p = decode_access_token(token)
            for claim in ("sid", "session_id", "jti"):
                if p.get(claim):
                    return str(p[claim])
        except Exception:
            pass
    return None

class SessionItem(BaseModel):
    session_id: str
    user_agent: Optional[str] = None
    ip: Optional[str] = None
    created_at: Optional[datetime] = None
    last_seen_at: Optional[datetime] = None
    revoked: bool = False
    is_current: bool = False

class SessionList(BaseModel):
    items: List[SessionItem]

@router.get("/sessions", response_model=SessionList)
async def list_sessions(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    current_sid = _extract_session_id(request)
    rows = (await session.execute(
        text("""
            SELECT session_id, user_agent, ip, created_at, last_seen_at, revoked_at
            FROM user_sessions
            WHERE user_id = :uid
            ORDER BY COALESCE(last_seen_at, created_at) DESC
        """),
        {"uid": int(user.id)}
    )).mappings().all()

    items: List[SessionItem] = []
    for r in rows:
        sid = r["session_id"]
        items.append(SessionItem(
            session_id=sid,
            user_agent=r.get("user_agent"),
            ip=r.get("ip"),
            created_at=r.get("created_at"),
            last_seen_at=r.get("last_seen_at"),
            revoked=bool(r.get("revoked_at")),
            is_current=(current_sid is not None and sid == current_sid),
        ))
    return SessionList(items=items)

@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_session(
    session_id: str,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    # Revoke hanya milik user sendiri
    res = await session.execute(
        text("""
            UPDATE user_sessions
            SET revoked_at = now()
            WHERE user_id = :uid AND session_id = :sid AND revoked_at IS NULL
        """),
        {"uid": int(user.id), "sid": session_id}
    )
    await session.commit()

    await log_event(
        session,
        "session_revoked",
        actor_user_id=int(user.id),
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        details={"session_id": session_id},
    )
    return

@router.post("/logout-others")
async def logout_others(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    current_sid = _extract_session_id(request)
    if current_sid:
        await session.execute(
            text("""
                UPDATE user_sessions
                SET revoked_at = now()
                WHERE user_id = :uid AND session_id <> :sid AND revoked_at IS NULL
            """),
            {"uid": int(user.id), "sid": current_sid}
        )
    else:
        # Jika tidak tahu current session → revoke semua
        await session.execute(
            text("""
                UPDATE user_sessions
                SET revoked_at = now()
                WHERE user_id = :uid AND revoked_at IS NULL
            """),
            {"uid": int(user.id)}
        )
    await session.commit()

    await log_event(
        session,
        "logout_others",
        actor_user_id=int(user.id),
        ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        details={"kept_current": bool(current_sid)},
    )
    return {"status": "ok"}
