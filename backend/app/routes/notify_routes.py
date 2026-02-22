# app/routes/notifications_routes.py


import asyncio
import json
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.deps.rbac import get_current_user  # type: ignore
from app.database import get_async_session  # type: ignore
from app.models.user import User  # type: ignore

router = APIRouter(prefix="/api/notifications", tags=["Notifications"])


async def ensure_table(session: AsyncSession) -> None:
    """
    Buat tabel & index jika belum ada.
    Penting: JANGAN gabungkan beberapa perintah SQL ke dalam satu execute()
    karena asyncpg melarang multi-statement prepared query.
    """
    ddl_table = """
    CREATE TABLE IF NOT EXISTS user_notifications (
        id BIGSERIAL PRIMARY KEY,
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        category VARCHAR(32) NOT NULL,
        level VARCHAR(16) NOT NULL DEFAULT 'info',
        title VARCHAR(200) NOT NULL,
        message TEXT NOT NULL,
        meta JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        read_at TIMESTAMPTZ
    )
    """
    idx1 = "CREATE INDEX IF NOT EXISTS idx_un_user ON user_notifications(user_id)"
    idx2 = "CREATE INDEX IF NOT EXISTS idx_un_user_read ON user_notifications(user_id, read_at)"

    await session.execute(text(ddl_table))
    await session.execute(text(idx1))
    await session.execute(text(idx2))
    await session.commit()


class NotificationOut(BaseModel):
    id: int
    category: str
    level: str
    title: str
    message: str
    meta: Optional[dict] = None
    created_at: str
    read_at: Optional[str] = None


class CountsOut(BaseModel):
    unread: int = 0
    total: int = 0


class TestIn(BaseModel):
    category: str = Field("general", max_length=32)
    level: str = Field("info", max_length=16)  # info|warning|error
    title: str = Field("Test notification", max_length=200)
    message: str = Field("This is a test notification.")
    meta: Optional[dict] = None


class MarkReadIn(BaseModel):
    ids: list[int] = Field(..., min_items=1)


def _parse_meta(textval: Optional[str]) -> Optional[dict]:
    if not textval:
        return None
    try:
        return json.loads(textval)
    except Exception:
        return None


async def _fetch_counts(uid: int) -> dict:
    # buka session singkat agar generator SSE tidak menahan session terlalu lama
    async for session in get_async_session():
        q = """
        SELECT
          COALESCE(SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END), 0) AS unread,
          COALESCE(COUNT(*), 0) AS total
        FROM user_notifications
        WHERE user_id=:uid
        """
        row = (await session.execute(text(q), {"uid": uid})).first()
        unread = int(row[0] or 0) if row else 0
        total = int(row[1] or 0) if row else 0
        return {"unread": unread, "total": total}
    return {"unread": 0, "total": 0}


async def _user_from_token(token: str) -> User:
    # FE EventSource tidak bisa set Authorization header, jadi token dikirim via query.
    try:
        from jose import jwt as _jose_jwt  # type: ignore
        from app.core.config import settings as _settings_obj  # type: ignore

        _ALG = getattr(_settings_obj, "ALGORITHM", "HS256") or "HS256"
        _SECRET = getattr(_settings_obj, "SECRET_KEY", "change-me")

        claims = _jose_jwt.decode(
            token,
            _SECRET,
            algorithms=[_ALG],
            options={"verify_aud": False, "verify_iss": False},
        )
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")

    sub = claims.get("sub")
    try:
        uid = int(sub) if str(sub).isdigit() else None
    except Exception:
        uid = None
    if not uid:
        raise HTTPException(status_code=401, detail="Invalid subject")

    async for session in get_async_session():
        user = await session.get(User, uid)
        if not user or (hasattr(user, "is_active") and not user.is_active):
            raise HTTPException(status_code=401, detail="User inactive or not found")
        return user

    raise HTTPException(status_code=401, detail="User not found")


@router.get("", response_model=list[NotificationOut])
async def list_notifications(
    status: str = Query("unread", pattern="^(unread|all)$"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    q = """
    SELECT id, category, level, title, message, meta::text, created_at::text, read_at::text
    FROM user_notifications
    WHERE user_id=:uid AND (:status='all' OR read_at IS NULL)
    ORDER BY created_at DESC
    LIMIT :limit OFFSET :offset
    """
    rows = (
        await session.execute(
            text(q),
            {"uid": me.id, "status": status, "limit": limit, "offset": offset},
        )
    ).all()

    out: list[NotificationOut] = []
    for r in rows:
        out.append(
            NotificationOut(
                id=r[0],
                category=r[1],
                level=r[2],
                title=r[3],
                message=r[4],
                meta=_parse_meta(r[5]),
                created_at=r[6],
                read_at=r[7],
            )
        )
    return out


@router.get("/recent", response_model=list[NotificationOut])
async def recent_notifications(
    limit: int = Query(10, ge=1, le=50),
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    q = """
    SELECT id, category, level, title, message, meta::text, created_at::text, read_at::text
    FROM user_notifications
    WHERE user_id=:uid
    ORDER BY created_at DESC
    LIMIT :limit
    """
    rows = (await session.execute(text(q), {"uid": me.id, "limit": limit})).all()

    out: list[NotificationOut] = []
    for r in rows:
        out.append(
            NotificationOut(
                id=r[0],
                category=r[1],
                level=r[2],
                title=r[3],
                message=r[4],
                meta=_parse_meta(r[5]),
                created_at=r[6],
                read_at=r[7],
            )
        )
    return out


@router.get("/counts", response_model=CountsOut)
async def notification_counts(
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    q = """
    SELECT
      COALESCE(SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END), 0) AS unread,
      COALESCE(COUNT(*), 0) AS total
    FROM user_notifications
    WHERE user_id=:uid
    """
    row = (await session.execute(text(q), {"uid": me.id})).first()
    return CountsOut(unread=int(row[0] or 0) if row else 0, total=int(row[1] or 0) if row else 0)


@router.post("/test", response_model=NotificationOut)
async def create_test_notification(
    payload: TestIn,
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    ins = """
    INSERT INTO user_notifications (user_id, category, level, title, message, meta)
    VALUES (:uid, :category, :level, :title, :message, CAST(:meta AS JSONB))
    RETURNING id, category, level, title, message, meta::text, created_at::text, read_at::text
    """
    meta_str = json.dumps(payload.meta) if payload.meta is not None else None

    row = (
        await session.execute(
            text(ins),
            {
                "uid": me.id,
                "category": payload.category,
                "level": payload.level,
                "title": payload.title,
                "message": payload.message,
                "meta": meta_str,
            },
        )
    ).first()
    await session.commit()

    return NotificationOut(
        id=row[0],
        category=row[1],
        level=row[2],
        title=row[3],
        message=row[4],
        meta=_parse_meta(row[5]),
        created_at=row[6],
        read_at=row[7],
    )


@router.post("/mark-read", status_code=204)
async def mark_read(
    payload: MarkReadIn,
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)

    try:
        upd = """
        UPDATE user_notifications
        SET read_at = NOW()
        WHERE user_id=:uid AND id = ANY(:ids)
        """
        await session.execute(text(upd), {"uid": me.id, "ids": payload.ids})
        await session.commit()
        return
    except Exception:
        for _id in payload.ids:
            await session.execute(
                text(
                    "UPDATE user_notifications SET read_at = NOW() "
                    "WHERE user_id=:uid AND id=:id"
                ),
                {"uid": me.id, "id": _id},
            )
        await session.commit()
        return


@router.post("/mark-all-read", status_code=204)
async def mark_all_read(
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    upd = """
    UPDATE user_notifications
    SET read_at = NOW()
    WHERE user_id=:uid AND read_at IS NULL
    """
    await session.execute(text(upd), {"uid": me.id})
    await session.commit()
    return


@router.get("/stream")
async def notifications_stream(token: str = Query("", description="Bearer access token (query param)")):
    if not token:
        raise HTTPException(status_code=401, detail="Missing token")

    # validasi token → dapatkan user
    me = await _user_from_token(token)

    async def event_gen():
        try:
            last_counts = None
            # initial counts
            last_counts = await _fetch_counts(me.id)
            yield f"event: counts\ndata: {json.dumps(last_counts)}\n\n"

            # loop: kirim counts kalau berubah + keepalive
            while True:
                await asyncio.sleep(10)
                now = await _fetch_counts(me.id)
                if now != last_counts:
                    last_counts = now
                    yield f"event: counts\ndata: {json.dumps(now)}\n\n"
                # keepalive agar koneksi tidak mati oleh proxy
                yield f": keep-alive {int(time.time())}\n\n"
        except asyncio.CancelledError:
            return

    return StreamingResponse(event_gen(), media_type="text/event-stream")
