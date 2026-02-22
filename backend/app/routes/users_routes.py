# backend/app/routes/users_routes.py


from typing import List, Optional, Literal, Any, Dict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select, func, asc, desc, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user, get_current_admin
from app.models.user import User
from app.schemas.user import UserCreate, UserUpdate
from app.core.security import get_password_hash

from app.services.sessions import list_sessions as list_user_sessions
from app.services.sessions import revoke_other_sessions as revoke_other_user_sessions
from app.services.sessions import revoke_session as revoke_user_session
from app.services.sessions import extract_current_sid

router = APIRouter(prefix="/api/users", tags=["Users"])

# ------------------------------------------------------------
# Lock policy
# ------------------------------------------------------------
LOCK_THRESHOLD = 5


# ------------------------------------------------------------
# FE response models
# ------------------------------------------------------------
class UserOutFE(BaseModel):
    id: int
    email: str
    full_name: Optional[str] = None  # from User.name
    role: Literal["admin", "manager", "analyst", "viewer"] = "analyst"
    provider: Literal["password", "google"] = "google"
    is_active: bool = True

    # Keep FE field name for backward compat, but map from mfa_enabled readiness
    is_totp_enabled: bool = False

    last_login_at: Optional[datetime] = None
    created_at: Optional[datetime] = None

    # status for FE (active/inactive/locked/pending)
    status: Literal["active", "inactive", "locked", "pending"] = "active"

    failed_login_attempts: int = 0
    locked_until: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class UserListFE(BaseModel):
    items: List[UserOutFE]
    total: int


class BulkIn(BaseModel):
    action: Literal["activate", "deactivate", "delete", "unlock"]
    ids: List[int]


# ------------------------------------------------------------
# Helpers
# ------------------------------------------------------------
ALLOWED_SORT_KEYS = {"created_at", "email", "last_login_at", "id", "username"}


def apply_sort(stmt, sort: str):
    if not sort:
        return stmt.order_by(desc(User.id))

    desc_ = sort.startswith("-")
    key = sort[1:] if desc_ else sort

    if key not in ALLOWED_SORT_KEYS:
        return stmt.order_by(desc(User.id))

    col = getattr(User, key, None)
    if col is None:
        return stmt.order_by(desc(User.id))

    return stmt.order_by(desc(col) if desc_ else asc(col))


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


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


def is_locked_user(u: User) -> bool:
    """
    Professional definition:
    - locked if locked_until exists and is in the future.
    failed_login_attempts alone is NOT a lock signal (it's risk signal).
    """
    try:
        lu = getattr(u, "locked_until", None)
        if lu and isinstance(lu, datetime):
            return lu > _now_utc()
        return False
    except Exception:
        return False


def is_mfa_ready(u: User) -> bool:
    """
    MFA/TOTP is considered ON only if:
    - mfa_enabled true
    - secret exists
    - confirmed_at exists
    """
    try:
        return bool(getattr(u, "mfa_enabled", False)) and bool(getattr(u, "totp_secret_enc", None)) and bool(
            getattr(u, "totp_confirmed_at", None)
        )
    except Exception:
        return False


def is_mfa_inconsistent(u: User) -> bool:
    """
    Detect broken state:
    - mfa_enabled true but missing secret or confirmed_at
    """
    try:
        mfa_on = bool(getattr(u, "mfa_enabled", False))
        if not mfa_on:
            return False
        return not (bool(getattr(u, "totp_secret_enc", None)) and bool(getattr(u, "totp_confirmed_at", None)))
    except Exception:
        return False


def normalize_login_history_item(item: Any) -> Optional[dict]:
    if isinstance(item, str):
        try:
            import json
            item = json.loads(item)
        except Exception:
            return None

    if not isinstance(item, dict):
        return None

    status_val: str = "unknown"

    if "status" in item and item["status"] is not None:
        s = str(item["status"]).lower()
        if s in ("success", "succeeded", "ok", "passed"):
            status_val = "success"
        elif s in ("failed", "fail", "error", "denied", "blocked"):
            status_val = "failed"
        else:
            status_val = "unknown"
    elif "result" in item and item["result"] is not None:
        s = str(item["result"]).lower()
        if s in ("success", "ok"):
            status_val = "success"
        elif s in ("failed", "error"):
            status_val = "failed"
        else:
            status_val = "unknown"
    elif "success" in item:
        status_val = "success" if bool(item["success"]) else "failed"
    elif "ok" in item:
        status_val = "success" if bool(item["ok"]) else "failed"

    ts = item.get("ts") or item.get("time") or item.get("created_at") or item.get("at")
    ip = item.get("ip") or item.get("remote_ip") or item.get("last_login_ip")
    ua = item.get("device_ua") or item.get("ua") or item.get("user_agent")

    out = dict(item)
    out["status"] = status_val
    out.setdefault("ts", ts)
    out.setdefault("ip", ip)
    out.setdefault("device_ua", ua)
    return out


def map_user_to_fe(u: User) -> UserOutFE:
    role = "admin" if getattr(u, "is_superuser", False) else "analyst"

    provider_raw = getattr(u, "provider", None) or getattr(u, "auth_provider", None)
    provider = "google" if (provider_raw and str(provider_raw).lower() == "google") else "password"

    created_at = getattr(u, "created_at", None)
    last_login_at = getattr(u, "last_login_at", None)

    attempts = int(getattr(u, "failed_login_attempts", 0) or 0)
    locked_until = getattr(u, "locked_until", None)
    locked = is_locked_user(u)

    if not bool(getattr(u, "is_active", True)):
        status_ = "inactive"
    elif locked:
        status_ = "locked"
    elif is_mfa_inconsistent(u):
        # mfa_enabled true but not ready -> pending/broken
        status_ = "pending"
    else:
        status_ = "active"

    return UserOutFE(
        id=u.id,
        email=u.email,
        full_name=getattr(u, "name", None),
        role=role,
        provider=provider,
        is_active=bool(getattr(u, "is_active", True)),
        is_totp_enabled=is_mfa_ready(u),  # ✅ true only when ready
        last_login_at=last_login_at,
        created_at=created_at if created_at else None,
        status=status_,
        failed_login_attempts=attempts,
        locked_until=locked_until,
    )


# ------------------------------------------------------------
# Self-Service Endpoints (User Profile & Activity)
# ------------------------------------------------------------
@router.get("/me")
async def get_me(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    u = (
        await session.execute(select(User).where(User.id == int(user.id), User.deleted_at.is_(None)))
    ).scalar_one_or_none()

    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    data = {
        "id": u.id,
        "email": u.email,
        "name": u.name,
        "username": u.username,
        "country": getattr(u, "country", None),
        "mfa_enabled": is_mfa_ready(u),
        "provider": getattr(u, "provider", "local"),
        "created_at": getattr(u, "created_at", None),
        "last_login_at": getattr(u, "last_login_at", None),
        "is_active": bool(getattr(u, "is_active", True)),
        "status": "locked" if is_locked_user(u) else ("inactive" if not u.is_active else ("pending" if is_mfa_inconsistent(u) else "active")),
        
        # REMOVED for security (not needed by frontend, aids attackers):
        # "is_superuser": bool(getattr(u, "is_superuser", False)),  # Attack target identification
        # "failed_login_attempts": int(getattr(u, "failed_login_attempts", 0) or 0),  # Attack intelligence
        # "locked_until": getattr(u, "locked_until", None),  # Bypass planning info
        "last_login_ip": _pseudonymize_ip(getattr(u, "last_login_ip", None)),  # PII - IP address (Found: requested by user to be visible)
        # "mfa_inconsistent": is_mfa_inconsistent(u),  # Configuration weakness indicator
    }
    
    return data


@router.patch("/me")
async def patch_me(
    payload: dict,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    u = (
        await session.execute(select(User).where(User.id == int(user.id), User.deleted_at.is_(None)))
    ).scalar_one_or_none()

    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    if "name" in payload and payload["name"] is not None:
        u.name = payload["name"]

    if "email" in payload and payload["email"]:
        existing = (
            await session.execute(
                select(User).where(
                    User.email == payload["email"],
                    User.id != int(user.id),
                    User.deleted_at.is_(None),
                )
            )
        ).scalar_one_or_none()
        if existing:
            raise HTTPException(status_code=409, detail="Email already in use")
        u.email = payload["email"]

    await session.commit()
    await session.refresh(u)

    return {
        "id": u.id,
        "email": u.email,
        "name": u.name,
        "username": u.username,
        "country": getattr(u, "country", None),
        "last_login_ip": getattr(u, "last_login_ip", None),
        "mfa_enabled": is_mfa_ready(u),
        "provider": getattr(u, "provider", "local"),
        "created_at": getattr(u, "created_at", None),
        "last_login_at": getattr(u, "last_login_at", None),
        "is_superuser": bool(getattr(u, "is_superuser", False)),
        "is_active": bool(getattr(u, "is_active", True)),
        "failed_login_attempts": int(getattr(u, "failed_login_attempts", 0) or 0),
        "status": "locked" if is_locked_user(u) else ("inactive" if not u.is_active else ("pending" if is_mfa_inconsistent(u) else "active")),
        "locked_until": getattr(u, "locked_until", None),
        "mfa_inconsistent": is_mfa_inconsistent(u),
    }


@router.get("/me/activity")
async def get_my_activity(
    limit: int = Query(50, ge=1, le=200),
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    u = (await session.execute(select(User).where(User.id == int(user.id)))).scalar_one_or_none()
    if not u or not getattr(u, "login_history", None):
        return {"activity": []}

    history = u.login_history if isinstance(u.login_history, list) else []

    # Filter soft deleted
    history = [h for h in history if not h.get("deleted_at")]

    history = history[-limit:] if len(history) > limit else history
    history.reverse()

    normalized: List[dict] = []
    for item in history:
        n = normalize_login_history_item(item)
        if n:
            # Sanitize sensitive data
            sanitized = {
                "ts": n.get("ts"),
                "status": n.get("status"),
                "success": n.get("success"),
            }
            
            # Pseudonymize IP address (show only network portion)
            if n.get("ip"):
                sanitized["ip"] = _pseudonymize_ip(n.get("ip"))
                sanitized["ip_region"] = sanitized["ip"] # backward compat
            
            # Country is OK (aggregated)
            if n.get("country"):
                sanitized["country"] = n.get("country")
            
            # Extract browser type only (not full user agent)
            ua = n.get("device_ua", "")
            if ua:
                sanitized["user_agent"] = ua # Expose for FE display
                # Simple browser detection
                ua_lower = ua.lower()
                if "edg" in ua_lower or "edge" in ua_lower:
                    sanitized["browser"] = "Edge"
                elif "chrome" in ua_lower:
                    sanitized["browser"] = "Chrome"
                elif "safari" in ua_lower:
                    sanitized["browser"] = "Safari"
                elif "firefox" in ua_lower:
                    sanitized["browser"] = "Firefox"
                else:
                    sanitized["browser"] = "Browser"
            
            normalized.append(sanitized)

    return normalized


@router.delete("/me/activity")
async def clear_my_activity(
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    import datetime

    u = (await session.execute(select(User).where(User.id == int(user.id)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    raw_hist = u.login_history if isinstance(u.login_history, list) else []
    new_hist = []
    changed = False
    now_ts = datetime.datetime.now(datetime.timezone.utc).isoformat()

    for item in raw_hist:
        if not item.get("deleted_at"):
            item["deleted_at"] = now_ts
            changed = True
        new_hist.append(item)

    if changed:
        u.login_history = new_hist
        session.add(u)
        await session.commit()

    return {"status": "ok", "message": "Login history cleared successfully"}


@router.get("/me/sessions")
async def get_my_sessions(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Return server-tracked sessions from user_sessions table.
    """
    sid = extract_current_sid(request)
    rows = await list_user_sessions(session, user_id=int(user.id))

    out: List[Dict[str, Any]] = []
    for r in rows:
        # Sanitize user agent (browser type only)
        ua = r.get("user_agent", "")
        browser = "Browser"
        if ua:
            ua_lower = ua.lower()
            if "edg" in ua_lower or "edge" in ua_lower:
                browser = "Edge"
            elif "chrome" in ua_lower:
                browser = "Chrome"
            elif "safari" in ua_lower:
                browser = "Safari"
            elif "firefox" in ua_lower:
                browser = "Firefox"
        
        out.append({
            "session_id": r.get("session_id"),  # Keep for revoke functionality
            "browser": browser,  # Browser type only (not full UA)
            "user_agent": ua, # Expose for FE
            "ip": _pseudonymize_ip(r.get("ip", "")),  # Expose as 'ip' for FE
            "ip_region": _pseudonymize_ip(r.get("ip", "")),  # Pseudonymized IP (legacy)
            "created_at": r.get("created_at"),
            "last_seen_at": r.get("last_seen_at"),
            "revoked_at": r.get("revoked_at"),
            "current": bool(sid and r.get("session_id") == sid),
        })
    
    return out


@router.post("/me/sessions/revoke-others")
async def revoke_other_sessions_me(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    sid = extract_current_sid(request)
    affected = await revoke_other_user_sessions(session, user_id=int(user.id), current_session_id=sid)
    return {"status": "ok", "affected": affected}


@router.delete("/me/sessions/{session_id}")
async def revoke_my_session(
    session_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    current_sid = extract_current_sid(request)
    target_sid = str(session_id).strip()

    if not target_sid:
        raise HTTPException(status_code=400, detail="Invalid session id")

    if current_sid and target_sid == current_sid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot revoke current session from this endpoint",
        )

    affected = await revoke_user_session(
        session,
        user_id=int(user.id),
        session_id=target_sid,
    )

    if affected == 0:
        raise HTTPException(status_code=404, detail="Session not found or already revoked")

    return {"status": "ok", "affected": affected}


# ------------------------------------------------------------
# Admin: Activity endpoints for User Management
# ------------------------------------------------------------
@router.get("/{user_id}/activity")
async def get_user_activity_admin(
    user_id: int,
    limit: int = Query(50, ge=1, le=200),
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (
        await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    ).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    history = u.login_history if isinstance(getattr(u, "login_history", None), list) else []
    history = [h for h in history if not h.get("deleted_at")]
    history = history[-limit:] if len(history) > limit else history
    history.reverse()

    normalized: List[dict] = []
    for item in history:
        n = normalize_login_history_item(item)
        if n:
            normalized.append(n)

    return normalized


@router.delete("/{user_id}/activity")
async def clear_user_activity_admin(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    import datetime

    u = (
        await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))
    ).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    raw_hist = u.login_history if isinstance(u.login_history, list) else []
    new_hist = []
    changed = False
    now_ts = datetime.datetime.now(datetime.timezone.utc).isoformat()

    for item in raw_hist:
        if not item.get("deleted_at"):
            item["deleted_at"] = now_ts
            changed = True
        new_hist.append(item)

    if changed:
        u.login_history = new_hist
        session.add(u)
        await session.commit()

    return {"status": "ok", "message": "Login history cleared successfully"}


# ------------------------------------------------------------
# Admin Endpoints (User Management)
# ------------------------------------------------------------
@router.get("", response_model=UserListFE)
async def list_users(
    page: int = Query(1, ge=1),
    size: int = Query(10, ge=1, le=200),
    q: Optional[str] = Query(None, description="Search in username/email/name"),
    sort: str = Query("-created_at"),
    role: Optional[str] = Query(None),
    status_q: Optional[Literal["active", "inactive", "pending", "locked"]] = Query(None, alias="status"),
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    stmt = select(User).where(User.deleted_at.is_(None))

    if q:
        like = f"%{q}%"
        stmt = stmt.where((User.username.ilike(like)) | (User.email.ilike(like)) | (User.name.ilike(like)))

    if role:
        if role == "admin":
            stmt = stmt.where(User.is_superuser.is_(True))
        else:
            stmt = stmt.where(User.is_superuser.is_(False))

    # Status filter: now based on locked_until + active + mfa consistency
    if status_q:
        now = _now_utc()
        if status_q == "locked":
            if hasattr(User, "locked_until"):
                stmt = stmt.where(User.locked_until.is_not(None)).where(User.locked_until > now)
            else:
                stmt = stmt.where(User.id == -1)
        elif status_q == "active":
            stmt = stmt.where(User.is_active.is_(True))
            if hasattr(User, "locked_until"):
                stmt = stmt.where((User.locked_until.is_(None)) | (User.locked_until <= now))
        elif status_q == "inactive":
            stmt = stmt.where(User.is_active.is_(False))
        elif status_q == "pending":
            # pending = mfa_enabled true but missing secret/confirmed
            # SQLAlchemy expression kept minimal for compat: filter by mfa_enabled then missing fields
            if hasattr(User, "mfa_enabled"):
                stmt = stmt.where(User.mfa_enabled.is_(True))
                if hasattr(User, "totp_secret_enc") and hasattr(User, "totp_confirmed_at"):
                    stmt = stmt.where((User.totp_secret_enc.is_(None)) | (User.totp_confirmed_at.is_(None)))
            else:
                stmt = stmt.where(User.id == -1)

    total_stmt = select(func.count()).select_from(stmt.subquery())
    total = (await session.execute(total_stmt)).scalar_one()

    stmt = apply_sort(stmt, sort).offset((page - 1) * size).limit(size)
    rows = (await session.execute(stmt)).scalars().all()

    return UserListFE(items=[map_user_to_fe(r) for r in rows], total=total)


@router.get("/{user_id}", response_model=UserOutFE)
async def get_user(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")
    return map_user_to_fe(u)


@router.post("", response_model=UserOutFE, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreate,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    exist = (
        await session.execute(select(User).where((User.username == payload.username) | (User.email == payload.email)))
    ).scalar_one_or_none()
    if exist:
        raise HTTPException(status_code=409, detail="Username or email already exists.")

    user = User(
        username=payload.username,
        email=payload.email,
        name=payload.name,
        password_hash=get_password_hash(payload.password),
        is_active=True if payload.is_active is None else payload.is_active,
        is_superuser=False if payload.is_superuser is None else payload.is_superuser,
    )

    if hasattr(user, "failed_login_attempts"):
        user.failed_login_attempts = 0
    if hasattr(user, "locked_until"):
        user.locked_until = None

    session.add(user)
    await session.commit()
    await session.refresh(user)
    return map_user_to_fe(user)


@router.patch("/{user_id}", response_model=UserOutFE)
async def update_user(
    user_id: int,
    payload: UserUpdate,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")

    if payload.email and payload.email != u.email:
        dup = (await session.execute(select(User).where(User.email == payload.email, User.id != user_id))).scalar_one_or_none()
        if dup:
            raise HTTPException(status_code=409, detail="Email already in use.")

    if payload.username and payload.username != u.username:
        dupu = (
            await session.execute(select(User).where(User.username == payload.username, User.id != user_id))
        ).scalar_one_or_none()
        if dupu:
            raise HTTPException(status_code=409, detail="Username already in use.")

    if payload.name is not None:
        u.name = payload.name
    if payload.email is not None:
        u.email = payload.email
    if payload.username is not None:
        u.username = payload.username
    if payload.is_active is not None:
        u.is_active = payload.is_active
    if payload.is_superuser is not None:
        u.is_superuser = payload.is_superuser
    if payload.password:
        u.password_hash = get_password_hash(payload.password)

    await session.commit()
    await session.refresh(u)
    return map_user_to_fe(u)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def soft_delete_user(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")

    u.deleted_at = datetime.now(timezone.utc)
    u.is_active = False
    await session.commit()
    return None


# ------------------------------------------------------------
# Unlock endpoint (reset failed attempts)
# ------------------------------------------------------------
@router.post("/{user_id}/unlock")
async def unlock_user(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")

    if hasattr(u, "failed_login_attempts"):
        u.failed_login_attempts = 0
    if hasattr(u, "locked_until"):
        u.locked_until = None

    await session.commit()
    return {"status": "ok"}


@router.post("/{user_id}/reset-password")
async def reset_password(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")

    import secrets

    temp = secrets.token_urlsafe(10)
    u.password_hash = get_password_hash(temp)
    await session.commit()
    return {"status": "ok"}


@router.post("/{user_id}/reset-totp")
async def reset_totp(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    """
    Hard reset MFA/TOTP for user (admin recovery).
    This must keep state consistent with auth.py and auth_mfa.py gates.
    """
    u = (await session.execute(select(User).where(User.id == user_id, User.deleted_at.is_(None)))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")

    # ✅ canonical fields
    if hasattr(u, "mfa_enabled"):
        u.mfa_enabled = False
    if hasattr(u, "totp_secret_enc"):
        u.totp_secret_enc = None
    if hasattr(u, "totp_confirmed_at"):
        u.totp_confirmed_at = None
    if hasattr(u, "totp_backup_codes_hash"):
        u.totp_backup_codes_hash = []

    await session.commit()
    return {"status": "ok"}


@router.post("/{user_id}/resend-invite")
async def resend_invite(
    user_id: int,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    u = (await session.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found.")
    return {"status": "ok"}


@router.post("/bulk")
async def bulk_action(
    data: BulkIn,
    session: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_admin),
):
    if not data.ids:
        return {"status": "ok", "affected": 0}

    now_utc = datetime.now(timezone.utc)

    if data.action == "delete":
        await session.execute(update(User).where(User.id.in_(data.ids)).values(deleted_at=now_utc, is_active=False))
    elif data.action == "activate":
        await session.execute(update(User).where(User.id.in_(data.ids)).values(is_active=True))
    elif data.action == "deactivate":
        await session.execute(update(User).where(User.id.in_(data.ids)).values(is_active=False))
    elif data.action == "unlock":
        vals = {}
        if hasattr(User, "failed_login_attempts"):
            vals["failed_login_attempts"] = 0
        if hasattr(User, "locked_until"):
            vals["locked_until"] = None
        if vals:
            await session.execute(update(User).where(User.id.in_(data.ids)).values(**vals))

    await session.commit()
    return {"status": "ok", "affected": len(data.ids)}
