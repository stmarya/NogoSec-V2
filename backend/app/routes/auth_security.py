# backend/app/routes/auth_security.py


import hashlib
import secrets
from typing import List, Dict, Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.security import decode_access_token, hash_password, verify_password
from app.services.audit import log_event

router = APIRouter(prefix="/auth", tags=["Auth-Security"])

# ------------------------ helpers ------------------------

def _ua(req: Request) -> Optional[str]:
    try:
        return req.headers.get("user-agent")
    except Exception:
        return None

def _ip(req: Request) -> Optional[str]:
    try:
        return req.client.host if req.client else None
    except Exception:
        return None

def _extract_claims_from_header(req: Request) -> Dict[str, Any]:
    auth = req.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1]
        try:
            return decode_access_token(token) or {}
        except Exception:
            return {}
    return {}

def _current_sid(req: Request, user_id: int, claims: Dict[str, Any]) -> str:
    # Prioritize 'sid'/'jti' if token carries it; otherwise derive deterministic sid.
    sid = claims.get("sid") or claims.get("jti") or claims.get("session_id")
    if sid:
        return str(sid)
    base = f"{user_id}|{_ua(req) or ''}|{_ip(req) or ''}"
    return hashlib.sha256(base.encode("utf-8")).hexdigest()

# ------------------------ Sessions ------------------------

@router.get("/sessions")
async def list_sessions(
    request: Request,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    - Upsert current session (by sid) with UA/IP & touch last_seen_at.
    - Return list of all sessions of the user.
    """
    claims = _extract_claims_from_header(request)
    sid = _current_sid(request, int(user.id), claims)
    ua = _ua(request)
    ip = _ip(request)

    # upsert current session
    await session.execute(
        text(
            """
            INSERT INTO user_sessions (user_id, session_id, user_agent, ip)
            VALUES (:uid, :sid, :ua, :ip)
            ON CONFLICT (session_id)
            DO UPDATE SET last_seen_at = now(), user_agent = EXCLUDED.user_agent, ip = EXCLUDED.ip
            """
        ),
        {"uid": int(user.id), "sid": sid, "ua": ua, "ip": ip},
    )
    await session.commit()

    rows = (
        await session.execute(
            text(
                """
                SELECT session_id, created_at, last_seen_at, revoked_at, ip, user_agent
                FROM user_sessions
                WHERE user_id = :uid
                ORDER BY (last_seen_at IS NULL), last_seen_at DESC, created_at DESC
                """
            ),
            {"uid": int(user.id)},
        )
    ).mappings().all()

    data = [
        {
            "session_id": r["session_id"],
            "created_at": r["created_at"],
            "last_seen_at": r["last_seen_at"],
            "revoked": bool(r["revoked_at"]),
            "ip": r["ip"],
            "user_agent": r["user_agent"],
            "is_current": r["session_id"] == sid,
        }
        for r in rows
    ]
    return {"items": data}

@router.delete("/sessions/{sid}")
async def revoke_session(
    sid: str,
    request: Request,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    res = await session.execute(
        text(
            """
            UPDATE user_sessions SET revoked_at = now()
            WHERE user_id = :uid AND session_id = :sid AND revoked_at IS NULL
            """
        ),
        {"uid": int(user.id), "sid": sid},
    )
    await session.commit()
    await log_event(session, "session.revoke", int(user.id), None, request, {"sid": sid})
    return {"ok": True}

@router.post("/logout-others")
async def logout_others(
    request: Request,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    claims = _extract_claims_from_header(request)
    current_sid = _current_sid(request, int(user.id), claims)
    await session.execute(
        text(
            """
            UPDATE user_sessions
            SET revoked_at = now()
            WHERE user_id = :uid AND session_id <> :sid AND revoked_at IS NULL
            """
        ),
        {"uid": int(user.id), "sid": current_sid},
    )
    await session.commit()
    await log_event(session, "session.logout_others", int(user.id), None, request, {})
    return {"ok": True}

# ------------------------ MFA Backup Codes ------------------------

def _gen_backup_code() -> str:
    # 8 chars, unambiguous set
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(8))

@router.get("/mfa/backup-codes")
async def get_backup_status(
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    total = (
        await session.execute(
            text("SELECT COUNT(*) FROM user_mfa_backup_codes WHERE user_id=:uid"),
            {"uid": int(user.id)},
        )
    ).scalar_one()
    used = (
        await session.execute(
            text(
                "SELECT COUNT(*) FROM user_mfa_backup_codes WHERE user_id=:uid AND used_at IS NOT NULL"
            ),
            {"uid": int(user.id)},
        )
    ).scalar_one()
    last_gen = (
        await session.execute(
            text(
                "SELECT MAX(created_at) FROM user_mfa_backup_codes WHERE user_id=:uid"
            ),
            {"uid": int(user.id)},
        )
    ).scalar_one()
    return {
        "total": int(total or 0),
        "remaining": int((total or 0) - (used or 0)),
        "last_generated_at": last_gen,
    }

@router.post("/mfa/backup-codes")
async def generate_backup_codes(
    request: Request,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    # Overwrite existing codes
    await session.execute(
        text("DELETE FROM user_mfa_backup_codes WHERE user_id=:uid"),
        {"uid": int(user.id)},
    )

    codes_plain: List[str] = [_gen_backup_code() for _ in range(10)]
    for c in codes_plain:
        await session.execute(
            text(
                """
                INSERT INTO user_mfa_backup_codes (user_id, code_hash)
                VALUES (:uid, :hash)
                """
            ),
            {"uid": int(user.id), "hash": hash_password(c)},
        )
    await session.commit()
    await log_event(session, "mfa.backup_codes.regenerate", int(user.id), None, request, {"count": 10})
    # Return plaintext ONCE
    return {"codes": codes_plain, "total": len(codes_plain), "remaining": len(codes_plain)}

@router.post("/mfa/backup-codes/regen")
async def regen_backup_codes(
    request: Request,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    return await generate_backup_codes(request, user, session)

@router.post("/mfa/backup-codes/verify")
async def verify_backup_code(
    request: Request,
    payload: Dict[str, str],
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    raw = (payload or {}).get("code", "")
    if not raw:
        raise HTTPException(status_code=400, detail="Code is required")

    # Fetch candidate hashes for this user (unused)
    rows = (
        await session.execute(
            text(
                """
                SELECT id, code_hash FROM user_mfa_backup_codes
                WHERE user_id=:uid AND used_at IS NULL
                """
            ),
            {"uid": int(user.id)},
        )
    ).mappings().all()

    matched_id: Optional[int] = None
    for r in rows:
        if verify_password(raw, r["code_hash"]):
            matched_id = r["id"]
            break

    if not matched_id:
        raise HTTPException(status_code=400, detail="Invalid or already used backup code")

    # Mark used
    await session.execute(
        text(
            "UPDATE user_mfa_backup_codes SET used_at=now(), last_used_ip=:ip WHERE id=:id"
        ),
        {"ip": _ip(request), "id": matched_id},
    )
    await session.commit()
    await log_event(session, "mfa.backup_codes.consume", int(user.id), None, request, {})
    return {"ok": True}
