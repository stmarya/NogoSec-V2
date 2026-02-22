# app/routes/notifications_routes.py


import asyncio
import json
import smtplib
import time
from contextlib import asynccontextmanager
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Dict, Optional, AsyncGenerator, List, Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    BackgroundTasks,
    Security,
    status,
)
from fastapi.responses import StreamingResponse
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session  # type: ignore
from app.models.user import User  # type: ignore
from app.core.config import settings  # type: ignore

# ✅ Use the project's strict decoder (supports encrypted 'data')
from app.core.security import decode_access_token, decode_refresh_token  # type: ignore
# ✅ Enforce server-side session (sid)
from app.services.sessions import assert_session_active  # type: ignore
# ✅ Reuse standard RBAC current user for REST endpoints (header-based)
from app.deps.rbac import get_current_user  # type: ignore


# IMPORTANT:
# FE is calling /api/notifications/...
router = APIRouter(prefix="/api/notifications", tags=["Notifications"])

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


# ---------------------------------------------------------------------
# One-shot session helper (so SSE does NOT hold DB connection forever)
# ---------------------------------------------------------------------
@asynccontextmanager
async def _one_shot_session():
    gen = get_async_session()
    session = await anext(gen)  # Python 3.11+
    try:
        yield session
    finally:
        try:
            await session.close()
        except Exception:
            pass
        try:
            await gen.aclose()
        except Exception:
            pass


def _unauthorized(detail: str = "Unauthorized") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _extract_sid(claims: dict) -> Optional[str]:
    for k in ("sid", "session_id", "sessionid"):
        v = claims.get(k)
        if v:
            return str(v)
    return None


async def _get_user_for_sse(
    request: Request,
) -> User:
    """
    SSE auth:
    - Prefer Authorization: Bearer <access token>
    - Fallback refresh cookie (rt) for EventSource with credentials
    - Strict decrypt token + enforce session sid (like RBAC)
    - One-shot DB session (do not keep connection)
    """
    claims: dict
    auth = request.headers.get("authorization") or request.headers.get("Authorization") or ""
    if auth.lower().startswith("bearer "):
        raw = auth.split(" ", 1)[1].strip()
        if not raw:
            raise _unauthorized("Invalid token")
        try:
            claims = decode_access_token(raw)
        except Exception:
            raise _unauthorized("Invalid token")
    else:
        rt = (request.cookies.get("rt") or "").strip()
        if not rt:
            raise _unauthorized()
        try:
            claims = decode_refresh_token(rt)
        except Exception:
            raise _unauthorized("Invalid token")

    # Validate subject
    try:
        uid = int(str(claims.get("sub")))
    except Exception:
        raise _unauthorized("Invalid token")

    # Enforce server-side session (sid)
    sid = _extract_sid(claims)
    if not sid:
        raise _unauthorized("Invalid session")

    async with _one_shot_session() as s:
        try:
            await assert_session_active(s, user_id=int(uid), session_id=str(sid))
        except Exception:
            raise _unauthorized()

        user = await s.get(User, int(uid))
        if not user or getattr(user, "deleted_at", None):
            raise _unauthorized()

        if not getattr(user, "is_active", True):
            raise _unauthorized()

        return user


# =========================
# Storage bootstrap
# =========================
async def ensure_table(session: AsyncSession) -> None:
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


# =========================
# Pydantic schemas
# =========================
class NotificationOut(BaseModel):
    id: int
    category: str
    level: str
    title: str
    message: str
    meta: Optional[dict] = None
    created_at: str
    read_at: Optional[str] = None


class TestIn(BaseModel):
    category: str = Field("general", max_length=32)
    level: str = Field("info", max_length=16)  # info|warning|error
    title: str = Field("Test notification", max_length=200)
    message: str = Field("This is a test notification.")
    meta: Optional[dict] = None


class MarkReadIn(BaseModel):
    ids: list[int] = Field(..., min_items=1)


# =========================
# In-process pub/sub untuk SSE
# =========================
_subscribers: Dict[int, set[asyncio.Queue[str]]] = {}


def _asdict(model: NotificationOut) -> dict:
    return model.model_dump() if hasattr(model, "model_dump") else model.dict()


def _sse_data(payload: Any) -> str:
    return "data: " + json.dumps(payload, separators=(",", ":")) + "\n\n"


def _sse_event(event_name: str, payload: Any) -> str:
    return (
        f"event: {event_name}\n"
        + "data: "
        + json.dumps(payload, separators=(",", ":"))
        + "\n\n"
    )


def _publish_chunk(user_id: int, chunk: str) -> None:
    qs = _subscribers.get(user_id)
    if not qs:
        return
    for q in list(qs):
        try:
            q.put_nowait(chunk)
        except Exception:
            pass


def _publish_json(user_id: int, payload: Any) -> None:
    _publish_chunk(user_id, _sse_data(payload))


def _publish_counts(user_id: int, counts_payload: dict) -> None:
    _publish_chunk(user_id, _sse_event("counts", counts_payload))


# =========================
# Helpers
# =========================
async def _counts(session: AsyncSession, user_id: int) -> dict:
    q_total = "SELECT COUNT(*) FROM user_notifications WHERE user_id=:uid"
    q_unread = "SELECT COUNT(*) FROM user_notifications WHERE user_id=:uid AND read_at IS NULL"
    total = (await session.execute(text(q_total), {"uid": user_id})).scalar_one()
    unread = (await session.execute(text(q_unread), {"uid": user_id})).scalar_one()
    return {"total": int(total or 0), "unread": int(unread or 0)}


def _row_to_out(row) -> NotificationOut:
    meta = None
    if row[5]:
        try:
            meta = json.loads(row[5])
        except Exception:
            meta = None
    return NotificationOut(
        id=row[0],
        category=row[1],
        level=row[2],
        title=row[3],
        message=row[4],
        meta=meta,
        created_at=row[6],
        read_at=row[7],
    )


async def _snapshot(uid: int) -> dict:
    async with _one_shot_session() as s:
        await ensure_table(s)
        cnt = await _counts(s, uid)
        rows = (
            await s.execute(
                text(
                    """
                    SELECT id, category, level, title, message, meta::text, created_at::text, read_at::text
                    FROM user_notifications
                    WHERE user_id=:uid
                    ORDER BY COALESCE(read_at, to_timestamp(0)) ASC, created_at DESC
                    LIMIT 10
                    """
                ),
                {"uid": uid},
            )
        ).all()
        recent_items = [_asdict(_row_to_out(r)) for r in rows]
        return {"counts": cnt, "recent": recent_items}


async def _counts_one_shot(uid: int) -> dict:
    async with _one_shot_session() as s:
        await ensure_table(s)
        return await _counts(s, uid)


# =========================
# REST endpoints (header auth via get_current_user)
# =========================
@router.get("", response_model=list[NotificationOut])
async def list_notifications(
    status_: str = Query("unread", alias="status", pattern="^(unread|all)$"),
    limit: int = Query(50, ge=1, le=100),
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
            {"uid": me.id, "status": status_, "limit": limit, "offset": offset},
        )
    ).all()
    return [_row_to_out(r) for r in rows]


@router.get("/counts")
async def counts(
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    return await _counts(session, me.id)


@router.get("/recent", response_model=list[NotificationOut])
async def recent(
    limit: int = Query(10, ge=1, le=50),
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    q = """
    SELECT id, category, level, title, message, meta::text, created_at::text, read_at::text
    FROM user_notifications
    WHERE user_id=:uid
    ORDER BY COALESCE(read_at, to_timestamp(0)) ASC, created_at DESC
    LIMIT :limit
    """
    limit = max(1, min(50, limit))
    rows = (await session.execute(text(q), {"uid": me.id, "limit": limit})).all()
    return [_row_to_out(r) for r in rows]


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

    out = _row_to_out(row)

    _publish_json(me.id, {"type": "new", "item": _asdict(out)})
    try:
        cnt = await _counts(session, me.id)
        _publish_counts(me.id, cnt)
    except Exception:
        pass

    return out


@router.post("/mark-read", status_code=204)
async def mark_read(
    payload: MarkReadIn,
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    upd = """
    UPDATE user_notifications
    SET read_at = NOW()
    WHERE user_id=:uid AND id = ANY(:ids::bigint[])
    """
    try:
        await session.execute(text(upd), {"uid": me.id, "ids": payload.ids})
        await session.commit()
    except Exception:
        for _id in payload.ids:
            await session.execute(
                text("UPDATE user_notifications SET read_at = NOW() WHERE user_id=:uid AND id=:id"),
                {"uid": me.id, "id": _id},
            )
        await session.commit()

    _publish_json(me.id, {"type": "read_update", "ids": payload.ids})
    try:
        cnt = await _counts(session, me.id)
        _publish_counts(me.id, cnt)
    except Exception:
        pass
    return


@router.post("/mark-all-read", status_code=204)
async def mark_all_read(
    me: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    await ensure_table(session)
    await session.execute(
        text("UPDATE user_notifications SET read_at = NOW() WHERE user_id=:uid AND read_at IS NULL"),
        {"uid": me.id},
    )
    await session.commit()

    _publish_json(me.id, {"type": "read_all"})
    try:
        cnt = await _counts(session, me.id)
        _publish_counts(me.id, cnt)
    except Exception:
        pass
    return


# =========================
# SSE stream — Authorization header ATAU refresh cookie
# =========================
@router.get("/stream")
async def stream(
    request: Request,
    response: Response,
    me: User = Depends(_get_user_for_sse),
    keepalive_seconds: float = Query(15.0, ge=5.0, le=60.0),
):
    user_id = int(me.id)

    async def event_gen() -> AsyncGenerator[str, None]:
        yield ":ok\n\n"

        try:
            snap = await _snapshot(user_id)
            if isinstance(snap.get("counts"), dict):
                yield _sse_event("counts", snap["counts"])
            yield _sse_data({"type": "hello", **snap})
        except Exception:
            pass

        q: asyncio.Queue[str] = asyncio.Queue(maxsize=200)
        _subscribers.setdefault(user_id, set()).add(q)

        last_counts_sent_at = 0.0
        try:
            while True:
                if await request.is_disconnected():
                    break

                try:
                    chunk = await asyncio.wait_for(q.get(), timeout=keepalive_seconds)
                    yield chunk
                except asyncio.TimeoutError:
                    yield ":keepalive\n\n"
                    now = time.monotonic()
                    if now - last_counts_sent_at >= keepalive_seconds:
                        last_counts_sent_at = now
                        try:
                            cnt = await _counts_one_shot(user_id)
                            yield _sse_event("counts", cnt)
                        except Exception:
                            pass
        finally:
            try:
                _subscribers[user_id].discard(q)
                if not _subscribers[user_id]:
                    _subscribers.pop(user_id, None)
            except Exception:
                pass

    headers = {
        "Cache-Control": "no-store",
        "X-Accel-Buffering": "no",
        "Connection": "keep-alive",
    }
    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream; charset=utf-8",
        headers=headers,
    )


# =========================
# EMAIL TEST
# =========================
def _smtp_from_pair() -> tuple[str, str]:
    name = getattr(settings, "SMTP_FROM_NAME", None) or getattr(settings, "PROJECT_NAME", "CTI App")
    addr = getattr(settings, "SMTP_FROM", None) or getattr(settings, "SMTP_USER", None) or "noreply@example.com"
    return name, addr


def _send_email_sync(to_email: str, subject: str, html: str, text_body: Optional[str] = None) -> None:
    host = getattr(settings, "SMTP_HOST", "")
    port = int(getattr(settings, "SMTP_PORT", 587))
    user = getattr(settings, "SMTP_USER", "") or None
    password = getattr(settings, "SMTP_PASSWORD", "") or None
    use_tls = bool(getattr(settings, "SMTP_TLS", True))
    name, addr = _smtp_from_pair()

    if not host:
        raise RuntimeError("SMTP not configured")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{name} <{addr}>"
    msg["To"] = to_email
    msg.attach(MIMEText(text_body or subject, "plain"))
    msg.attach(MIMEText(html, "html"))

    if use_tls and port in (587, 25):
        server = smtplib.SMTP(host, port, timeout=10)
        server.starttls()
    elif port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=10)
    else:
        server = smtplib.SMTP(host, port, timeout=10)

    if user and password:
        server.login(user, password)
    server.sendmail(addr, [to_email], msg.as_string())
    server.quit()


@router.post("/email/test")
async def email_test(
    bg: BackgroundTasks,
    me: User = Depends(get_current_user),
):
    if not getattr(settings, "SMTP_HOST", None):
        raise HTTPException(status_code=400, detail="Email channel is disabled (SMTP not configured)")

    subject = f"[{getattr(settings, 'PROJECT_NAME', 'CTI App')}] Test notification email"
    html = f"""
    <div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
      <p>Hi <b>{me.name or me.email}</b>,</p>
      <p>This is a <b>test notification email</b> from {getattr(settings, 'PROJECT_NAME', 'CTI App')}.</p>
      <p>If you received this, your SMTP settings are working.</p>
      <hr/>
      <p style="color:#666">Time: <code>{time.strftime('%Y-%m-%d %H:%M:%S %Z', time.gmtime())}</code></p>
    </div>
    """
    bg.add_task(_send_email_sync, me.email, subject, html, subject)
    return {"ok": True}
