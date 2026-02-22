

import uuid
from typing import Any, List, Dict

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import text, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.models.user import User

from app.database import get_async_session
from app.security import encrypt_jwe
from app.deps.rbac import get_current_user
from app.deps.session_guard import ensure_active_session
from app.services.auth_activity import decode_jwt_no_verify, extract_bearer_token

router = APIRouter(prefix="/api/auth", tags=["Auth Activity & Sessions"])

# ====== Utilities
def _parse_browser(ua: str) -> str:
    s = (ua or "").lower()
    if "edg" in s or "edge" in s:
        return "Microsoft Edge"
    if "opr" in s or "opera" in s:
        return "Opera"
    if "chrome" in s and "safari" in s and "edg" not in s and "opr" not in s:
        return "Chrome"
    if "safari" in s and "chrome" not in s:
        return "Safari"
    if "firefox" in s:
        return "Firefox"
    return "Browser"


def _pseudonymize_ip(ip: str) -> str:
    """
    Pseudonymize IP address by showing only network portion.
    Example: 192.168.1.100 -> 192.168.x.x
    """
    if not ip:
        return "x.x.x.x"
    
    parts = ip.split(".")
    if len(parts) == 4:
        return f"{parts[0]}.{parts[1]}.x.x"
    
    # IPv6 or invalid - fully mask
    return "x.x.x.x"

# ====== Activity
@router.get("/activity")
async def list_activity(
    limit: int = 50,
    db: AsyncSession = Depends(get_async_session),
    ctx = Depends(ensure_active_session),
) -> Any:
    u_obj = ctx["user"]
    # Re-fetch to ensure we have the JSON field loaded
    user = (await db.execute(select(User).where(User.id == u_obj.id))).scalar_one_or_none()
    if not user:
        return encrypt_jwe({"activity": []})

    history = user.login_history or []
    
    out = []
    for row in history:
        sanitized = {
            "date": row.get("date"),
            "browser": _parse_browser(row.get("ua", "")),
            "success": row.get("success", False),
        }
        
        # Pseudonymize IP address
        if row.get("ip"):
            sanitized["ip_region"] = _pseudonymize_ip(row.get("ip"))
        
        out.append(sanitized)
    
    # Encrypt response to protect user activity data
    return encrypt_jwe({"activity": out[:limit]})

# ====== Sessions
@router.get("/sessions")
async def list_sessions(
    req: Request,
    db: AsyncSession = Depends(get_async_session),
    ctx = Depends(ensure_active_session),
):
    user = ctx["user"]
    # cari current JTI dari token request
    token = extract_bearer_token(req)
    claims = decode_jwt_no_verify(token) if token else {}
    current_jti = claims.get("jti")

    q = text("""
        SELECT session_id::text AS session_id,
               ip::text AS ip,
               device_ua,
               created_at,
               last_seen,
               revoked_at
        FROM user_sessions
        WHERE user_id = :uid
        ORDER BY (revoked_at IS NULL) DESC, last_seen DESC
    """)
    r = await db.execute(q, {"uid": user.id})
    rows = r.fetchall()
    out = []
    for row in rows:
        # Sanitize data
        sanitized = {
            "session_id": row.session_id,
            "browser": _parse_browser(row.device_ua or ""),
            "created_at": row.created_at.isoformat() if row.created_at else None,
            "last_seen": row.last_seen.isoformat() if row.last_seen else None,
            "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
            "current": (str(row.session_id) == current_jti),
        }
        
        # Pseudonymize IP
        if row.ip:
            sanitized["ip_region"] = _pseudonymize_ip(row.ip)
        
        out.append(sanitized)
    
    # Encrypt response to protect session data
    return encrypt_jwe({"sessions": out})

@router.post("/sessions/revoke-others", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_others(
    req: Request,
    db: AsyncSession = Depends(get_async_session),
    ctx = Depends(ensure_active_session),
):
    user = ctx["user"]
    token = extract_bearer_token(req)
    claims = decode_jwt_no_verify(token) if token else {}
    current = claims.get("jti")
    if not current:
        return  # tidak ada JTI → tidak apa, no-op

    q = text("""
        UPDATE user_sessions
        SET revoked_at = NOW()
        WHERE user_id = :uid AND session_id <> :current AND revoked_at IS NULL
    """)
    await db.execute(q, {"uid": user.id, "current": str(current)})
    await db.commit()
    return
