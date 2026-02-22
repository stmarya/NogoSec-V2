# backend/app/services/sessions.py

import os
from typing import Optional, Dict, Any, List

from fastapi import Request, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# ✅ Use one canonical decoder to keep claim semantics consistent across project.
# Fallback maintained for legacy layouts.
try:
    from app.security import decode_access_token  # preferred (project-level security)
except Exception:  # pragma: no cover
    from app.core.security import decode_access_token  # fallback


_MAX_SID_LEN = 128
_MAX_UA_LEN = 512
_MAX_IP_LEN = 64


def _clean_str(value: Optional[str], max_len: int) -> Optional[str]:
    if value is None:
        return None
    s = str(value).replace("\x00", "").strip()
    if not s:
        return None
    if len(s) > max_len:
        s = s[:max_len]
    return s


def _allow_jti_as_session_id() -> bool:
    """
    Transitional backward-compat toggle.
    Default OFF. If ON, extract_current_sid may fallback to claim 'jti'
    for old tokens that didn't carry sid/session_id.
    """
    v = os.getenv("ALLOW_JTI_AS_SESSION_ID", "").strip().lower()
    return v in {"1", "true", "yes", "y", "on"}


def extract_current_sid(request: Request) -> Optional[str]:
    """
    Retrieve current session identifier (sid).

    Priority:
      1) Cookie: sid / session_id / sessionid
      2) Header: X-Session-Id
      3) Authorization: Bearer <ACCESS TOKEN> → claim 'sid' / 'session_id' / 'sessionid'
         (Optional transitional) → claim 'jti' if ALLOW_JTI_AS_SESSION_ID=true

    Fail-closed:
      - If decode fails or token isn't an access token, returns None.
    """
    # 1) cookies
    for k in ("sid", "session_id", "sessionid"):
        v = _clean_str(request.cookies.get(k), _MAX_SID_LEN)
        if v:
            return v

    # 2) header
    sid_hdr = _clean_str(request.headers.get("x-session-id") or request.headers.get("X-Session-Id"), _MAX_SID_LEN)
    if sid_hdr:
        return sid_hdr

    # 3) decode access token (optional)
    auth = request.headers.get("authorization") or request.headers.get("Authorization")
    if auth and auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1].strip()
        try:
            payload = decode_access_token(token)

            # Defense-in-depth: ensure token type is access when claim exists
            t = str(payload.get("type", "")).lower().strip()
            if t and t != "access":
                return None

            for k in ("sid", "session_id", "sessionid"):
                v = _clean_str(payload.get(k), _MAX_SID_LEN)
                if v:
                    return v

            if _allow_jti_as_session_id():
                v = _clean_str(payload.get("jti"), _MAX_SID_LEN)
                if v:
                    return v

        except Exception:
            return None

    return None


async def touch_session(
    session: AsyncSession,
    *,
    user_id: int,
    session_id: Optional[str],
    user_agent: Optional[str],
    ip: Optional[str],
    commit: bool = True,
) -> None:
    """
    Upsert session record:
    - If exists and not revoked and belongs to same user → update last_seen_at.
    - If revoked → do not resurrect (fail-closed).
    - If session_id belongs to another user → do not reassign (fail-closed).

    Perbaikan:
    - SAVEPOINT (begin_nested) untuk mencegah kegagalan query ini merusak transaksi outer.
    - commit opsional (default True tetap backward-compatible).
    """
    sid = _clean_str(session_id, _MAX_SID_LEN)
    if not sid:
        return

    ua = _clean_str(user_agent, _MAX_UA_LEN)
    ip_s = _clean_str(ip, _MAX_IP_LEN)

    try:
        async with session.begin_nested():
            updated = await session.execute(
                text(
                    """
                    UPDATE user_sessions
                    SET last_seen_at = now(),
                        user_agent = COALESCE(:ua, user_agent),
                        ip = COALESCE(:ip, ip)
                    WHERE user_id = :uid
                      AND session_id = :sid
                      AND revoked_at IS NULL
                    """
                ),
                {"uid": int(user_id), "sid": sid, "ua": ua, "ip": ip_s},
            )

            if int(updated.rowcount or 0) == 0:
                existing = (
                    await session.execute(
                        text(
                            """
                            SELECT user_id, revoked_at
                            FROM user_sessions
                            WHERE session_id = :sid
                            LIMIT 1
                            """
                        ),
                        {"sid": sid},
                    )
                ).first()

                # Fail-closed: do not reassign another user's session id,
                # and do not resurrect revoked sessions.
                if existing:
                    owner_uid = int(existing[0]) if existing[0] is not None else None
                    revoked_at = existing[1]
                    if owner_uid != int(user_id) or revoked_at is not None:
                        return

                await session.execute(
                    text(
                        """
                        INSERT INTO user_sessions (user_id, session_id, user_agent, ip, created_at, last_seen_at, revoked_at)
                        VALUES (:uid, :sid, :ua, :ip, now(), now(), NULL)
                        """
                    ),
                    {"uid": int(user_id), "sid": sid, "ua": ua, "ip": ip_s},
                )

        if commit:
            await session.commit()
    except Exception:
        raise


async def assert_session_active(
    session: AsyncSession,
    *,
    user_id: int,
    session_id: str,
) -> None:
    """
    Fail-closed session enforcement:
    - If session doesn't exist → 401
    - If revoked → 401
    - If store errors → 401
    """
    sid = _clean_str(session_id, _MAX_SID_LEN)
    if not sid:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session")

    try:
        row = (
            await session.execute(
                text(
                    """
                    SELECT revoked_at
                    FROM user_sessions
                    WHERE user_id = :uid AND session_id = :sid
                    """
                ),
                {"uid": int(user_id), "sid": sid},
            )
        ).first()
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session")

    if not row:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session")

    revoked_at = row[0]
    if revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session revoked")


async def list_sessions(
    session: AsyncSession,
    *,
    user_id: int,
) -> List[Dict[str, Any]]:
    rows = (
        await session.execute(
            text(
                """
                SELECT session_id, user_agent, ip, created_at, last_seen_at, revoked_at
                FROM user_sessions
                WHERE user_id = :uid
                ORDER BY (revoked_at IS NULL) DESC, last_seen_at DESC
                """
            ),
            {"uid": int(user_id)},
        )
    ).mappings().all()
    return [dict(r) for r in rows]


async def revoke_session(
    session: AsyncSession,
    *,
    user_id: int,
    session_id: str,
    commit: bool = True,
) -> int:
    """
    Revoke a specific session.
    Perbaikan: commit dibuat opsional (default True agar kompatibel).
    """
    sid = _clean_str(session_id, _MAX_SID_LEN)
    if not sid:
        return 0

    res = await session.execute(
        text(
            """
            UPDATE user_sessions
            SET revoked_at = now()
            WHERE user_id = :uid AND session_id = :sid AND revoked_at IS NULL
            """
        ),
        {"uid": int(user_id), "sid": sid},
    )

    if commit:
        await session.commit()

    return int(res.rowcount or 0)


async def revoke_other_sessions(
    session: AsyncSession,
    *,
    user_id: int,
    current_session_id: Optional[str],
    commit: bool = True,
) -> int:
    """
    Revoke all sessions except current.
    Perbaikan: commit dibuat opsional (default True agar kompatibel).
    """
    cur = _clean_str(current_session_id, _MAX_SID_LEN)

    if cur:
        res = await session.execute(
            text(
                """
                UPDATE user_sessions
                SET revoked_at = now()
                WHERE user_id = :uid
                  AND revoked_at IS NULL
                  AND session_id <> :sid
                """
            ),
            {"uid": int(user_id), "sid": cur},
        )
    else:
        # Unknown current session → revoke all (safe fallback)
        res = await session.execute(
            text(
                """
                UPDATE user_sessions
                SET revoked_at = now()
                WHERE user_id = :uid AND revoked_at IS NULL
                """
            ),
            {"uid": int(user_id)},
        )

    if commit:
        await session.commit()

    return int(res.rowcount or 0)


async def cleanup_old_sessions(
    session: AsyncSession,
    *,
    retention_days: int = 30,
    commit: bool = True,
) -> int:
    """
    Delete revoked sessions older than retention window.
    Returns number of rows deleted.
    """
    days = max(1, int(retention_days or 30))

    res = await session.execute(
        text(
            """
            DELETE FROM user_sessions
            WHERE revoked_at IS NOT NULL
              AND revoked_at < (now() - make_interval(days => :days))
            """
        ),
        {"days": days},
    )

    if commit:
        await session.commit()

    return int(res.rowcount or 0)
