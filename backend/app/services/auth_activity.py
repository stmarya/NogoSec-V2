# backend/app/services/auth_activity.py


import json
import uuid
from typing import Optional, Any, Dict, Sequence

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from jose import JWTError, jwt

# Ambil config dari tempat yang kamu pakai (sesuaikan path kalau beda)
# Kalau project kamu pakai app/core/config.py (settings), ganti import ini ke sana.
from app.config import SECRET_KEY, ALGORITHM


# ======================
# Fingerprint helpers
# ======================
def _client_ip(req: Request) -> Optional[str]:
    """
    Ambil IP dari header reverse proxy jika ada.
    Urutan prioritas:
      - cf-connecting-ip
      - x-real-ip
      - x-forwarded-for (ambil entri pertama)
      - fallback ke req.client.host
    """
    hdrs = req.headers
    ip = hdrs.get("cf-connecting-ip")
    if ip:
        return ip.strip()

    ip = hdrs.get("x-real-ip")
    if ip:
        return ip.strip()

    xff = hdrs.get("x-forwarded-for")
    if xff:
        first = xff.split(",")[0].strip()
        if first:
            return first

    return req.client.host if req.client else None


def _ua(req: Request) -> str:
    return (req.headers.get("user-agent", "") or "")[:1024]


def request_fingerprint(req: Request) -> Dict[str, Any]:
    # ✅ Sonar S7503 fix: tidak perlu async
    return {"ip": _client_ip(req), "ua": _ua(req)}


# ======================
# Activity
# ======================
async def log_activity(
    session: AsyncSession,
    *,
    user_id: int,
    event: str,
    ip: Optional[str],
    ua: str,
    success: bool = True,
    meta: Optional[Dict[str, Any]] = None,
) -> None:
    """
    Insert ke auth_activity secara aman.
    - CAST param agar typing Postgres jelas
    - json.dumps(meta) supaya binding JSONB tidak ambigu
    - rollback kalau gagal agar tidak mengganggu flow login
    """
    sql = text(
        """
        INSERT INTO auth_activity (user_id, event, ip, ua, success, meta)
        VALUES (:user_id, :event, CAST(:ip AS INET), :ua, :success, CAST(:meta AS JSONB))
        """
    )
    params = {
        "user_id": user_id,
        "event": event,
        "ip": ip or "0.0.0.0",
        "ua": ua or "",
        "success": bool(success),
        "meta": json.dumps(meta) if meta is not None else None,
    }
    try:
        await session.execute(sql, params)
        await session.commit()
    except Exception as e:
        try:
            await session.rollback()
        except Exception:
            pass
        # jangan bocorkan token/password; error message saja
        print(f"[AUTH_ACTIVITY] insert failed: {e}")


# ======================
# Sessions (JTI)
# ======================
async def create_session_record(
    session: AsyncSession,
    *,
    jti: uuid.UUID,
    user_id: int,
    ip: Optional[str],
    ua: str,
) -> None:
    sql = text(
        """
        INSERT INTO user_sessions (session_id, user_id, ip, device_ua)
        VALUES (:jti, :user_id, CAST(:ip AS INET), :ua)
        ON CONFLICT (session_id) DO NOTHING
        """
    )
    params = {
        "jti": str(jti),
        "user_id": user_id,
        "ip": ip or "0.0.0.0",
        "ua": ua or "",
    }
    try:
        await session.execute(sql, params)
        await session.commit()
    except Exception as e:
        try:
            await session.rollback()
        except Exception:
            pass
        print(f"[USER_SESSIONS] insert failed: {e}")


async def touch_session_last_seen(session: AsyncSession, *, jti: uuid.UUID) -> None:
    sql = text(
        """
        UPDATE user_sessions
        SET last_seen = NOW()
        WHERE session_id = :jti AND revoked_at IS NULL
        """
    )
    try:
        await session.execute(sql, {"jti": str(jti)})
        await session.commit()
    except Exception as e:
        try:
            await session.rollback()
        except Exception:
            pass
        print(f"[USER_SESSIONS] touch failed: {e}")


async def is_session_revoked(session: AsyncSession, *, jti: uuid.UUID) -> bool:
    sql = text(
        """
        SELECT revoked_at IS NOT NULL AS revoked
        FROM user_sessions
        WHERE session_id = :jti
        """
    )
    try:
        r = await session.execute(sql, {"jti": str(jti)})
        row = r.first()
        return bool(row and row[0])
    except Exception as e:
        print(f"[USER_SESSIONS] check revoked failed: {e}")
        return False


async def revoke_other_sessions(
    session: AsyncSession,
    *,
    user_id: int,
    current_jti: uuid.UUID,
) -> int:
    # ✅ Pylance fix: jangan pakai r.rowcount; pakai RETURNING untuk hitung
    sql = text(
        """
        UPDATE user_sessions
        SET revoked_at = NOW()
        WHERE user_id = :user_id
          AND session_id <> :current
          AND revoked_at IS NULL
        RETURNING 1
        """
    )
    try:
        r = await session.execute(sql, {"user_id": user_id, "current": str(current_jti)})
        await session.commit()
        rows: Sequence[Any] = r.all()
        return len(rows)
    except Exception as e:
        try:
            await session.rollback()
        except Exception:
            pass
        print(f"[USER_SESSIONS] revoke others failed: {e}")
        return 0


# ======================
# Helpers for request handling
# ======================
def extract_bearer_token(req: Request) -> Optional[str]:
    auth = req.headers.get("authorization") or req.headers.get("Authorization")
    if not auth or not auth.lower().startswith("bearer "):
        return None
    return auth.split(" ", 1)[1].strip()


def decode_jwt_verified(token: str) -> Dict[str, Any]:
    """
    ✅ Sonar S5659 fix: selalu verifikasi signature.
    Catatan: tidak memaksa audience/issuer supaya tidak breaking token lama.
    """
    try:
        return jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
            options={
                "verify_signature": True,
                "verify_aud": False,
                "verify_iss": False,
            },
        )
    except JWTError:
        # fail-closed: token invalid
        return {}
