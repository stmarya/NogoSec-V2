# app/services/tokens.py
from datetime import datetime, timedelta, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
import secrets
import hashlib
# from app.core.security import generate_raw_token, hash_token

def generate_raw_token() -> str:
    return secrets.token_urlsafe(32)

def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()

RESET_TABLE = "password_reset_tokens"
ACTIVATION_TABLE = "activation_tokens"

DEFAULT_EXPIRES_MINUTES = 60

async def create_token(session: AsyncSession, user_id: int, table: str, expires_minutes: int = DEFAULT_EXPIRES_MINUTES) -> str:
    """
    Create a one-time token (store SHA256 hash in DB, return raw token).
    """
    raw = generate_raw_token()
    th = hash_token(raw)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=expires_minutes)

    await session.execute(
        text(f"""
            INSERT INTO {table} (user_id, token_hash, expires_at)
            VALUES (:user_id, :token_hash, :expires_at)
        """),
        {"user_id": user_id, "token_hash": th, "expires_at": expires_at}
    )
    await session.commit()
    return raw

async def consume_token(session: AsyncSession, raw_token: str, table: str, mark_used: bool = True) -> int | None:
    """
    Validate token: exists, not used, not expired. If valid, optionally mark used.
    Returns user_id or None.
    """
    th = hash_token(raw_token)
    row = (await session.execute(
        text(f"""
            SELECT id, user_id, expires_at, used_at
            FROM {table}
            WHERE token_hash = :th
            LIMIT 1
        """),
        {"th": th}
    )).mappings().first()

    if not row:
        return None
    if row["used_at"] is not None:
        return None
    if row["expires_at"] < datetime.now(timezone.utc):
        return None

    if mark_used:
        await session.execute(
            text(f"""
                UPDATE {table}
                SET used_at = now()
                WHERE id = :id
            """),
            {"id": row["id"]}
        )
        await session.commit()

    return int(row["user_id"])
