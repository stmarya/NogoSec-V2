# backend/app/notifications.py


import hashlib
import json
from typing import Dict, Any, List, Optional

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


# =============================================================================
# Utilities
# =============================================================================

def _mk_dedupe_key(asset_id: int, payload: Dict[str, Any]) -> str:
    """
    Buat hash unik dari ringkasan agar notifikasi yang sama tidak dobel.
    Gunakan subset field yang stabil agar key konsisten.
    """
    base = {
        "asset_id": int(asset_id),
        "open": int(payload.get("open") or 0),
        "critical": int(payload.get("critical") or 0),
        "high": int(payload.get("high") or 0),
        "has_kev": bool(payload.get("has_kev")),
        "patch_available": bool(payload.get("patch_available")),
        "priority": int(payload.get("priority") or 0),
        # subset CVE IDs agar stabil (max 10)
        "cve_ids": sorted((payload.get("matched_ids") or [])[:10]),
    }
    return hashlib.sha256(json.dumps(base, sort_keys=True).encode("utf-8")).hexdigest()


def _level_from_payload(p: Dict[str, Any]) -> str:
    """
    Normalisasi level agar konsisten dengan FE:
    - error | warning | info
    (gunakan "error" untuk 'danger' sebelumnya)
    """
    if p.get("has_kev") or (p.get("critical") or 0) > 0:
        return "error"
    if (p.get("open") or 0) > 0 or p.get("patch_available"):
        return "warning"
    return "info"


def _build_title_message(asset_row: Dict[str, Any], refresh: Dict[str, Any]) -> tuple[str, str]:
    title = f'Vulnerability on "{asset_row.get("name") or asset_row.get("id")}"'
    parts: List[str] = []
    if (refresh.get("open") or 0) > 0:
        parts.append(f'{int(refresh.get("open") or 0)} open vuln')
    if refresh.get("has_kev"):
        parts.append("KEV present")
    if refresh.get("patch_available"):
        parts.append("patch available")
    if refresh.get("priority"):
        parts.append(f'priority {int(refresh.get("priority") or 0)}')
    message = " • ".join(parts) or "No known vulnerabilities"
    return title, message


async def _ensure_user_notifications(session: AsyncSession) -> None:
    """
    Pastikan tabel in-app notifications tersedia (idempoten).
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


async def _ensure_outbox_table(session: AsyncSession) -> None:
    """
    Pastikan tabel outbox tersedia.
    """
    ddl_table = """
    CREATE TABLE IF NOT EXISTS notification_outbox (
        id BIGSERIAL PRIMARY KEY,
        channel VARCHAR(32) NOT NULL,
        payload JSONB NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        dedupe_key VARCHAR(64) UNIQUE,
        requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        processed_at TIMESTAMPTZ,
        error TEXT
    )
    """
    await session.execute(text(ddl_table))


async def _ensure_outbox_indexes(session: AsyncSession) -> None:
    """
    Pastikan index unik dedupe untuk outbox tersedia (idempoten).
    """
    # uq constraint is handled by table definition (UNIQUE), but index is good too if table existed before.
    uq = "CREATE UNIQUE INDEX IF NOT EXISTS uq_notification_outbox_dedupe_key ON notification_outbox(dedupe_key)"
    idx = "CREATE INDEX IF NOT EXISTS idx_notification_outbox_requested_at ON notification_outbox(requested_at)"
    
    # We'll try/except these just in case table creation handles it differently
    try:
         async with session.begin_nested():
             await session.execute(text(uq))
             await session.execute(text(idx))
    except Exception:
         pass


async def init_notification_tables(session: AsyncSession) -> None:
    """
    Helper untuk inisialisasi tabel notifikasi saat startup.
    """
    await _ensure_user_notifications(session)
    await _ensure_outbox_table(session)
    await _ensure_outbox_indexes(session)
    await session.commit()


async def create_notification_tables_if_needed() -> None:
    """
    Dipanggil di main.py saat startup untuk memastikan tabel/index ada.
    """
    from app.database import AsyncSessionLocal
    async with AsyncSessionLocal() as session:
        try:
            await init_notification_tables(session)
        except Exception as e:
            # Log error but don't crash startup if db is weird
            import logging
            logging.getLogger("cti.backend").warning("Failed to init notification tables: %r", e)


async def _resolve_recipient_user_ids(session: AsyncSession, tenant_id: Optional[int]) -> List[int]:
    """
    Tentukan penerima notifikasi in-app:
    - Prioritas: semua member tenant (table tenant_memberships)
    - Fallback: 1 admin global (user pertama) jika tenant_id tidak ada
    """
    users: List[int] = []
    if tenant_id:
        q = text("SELECT user_id FROM tenant_memberships WHERE tenant_id = :tid")
        rows = (await session.execute(q, {"tid": int(tenant_id)})).all()
        users = [int(r[0]) for r in rows]

    if not users:
        # Fallback minimal agar UI tetap melihat notifikasi (mis. admin global)
        q = text("SELECT id FROM users ORDER BY id ASC LIMIT 1")
        row = (await session.execute(q)).first()
        if row:
            users = [int(row[0])]

    # Hilangkan duplikat
    return list(dict.fromkeys(users))


def _safe_publish_sse(user_id: int, event: Dict[str, Any]) -> None:
    """
    Coba publish ke SSE jika router notifikasi tersedia.
    Tidak mewajibkan dependensi (best-effort).
    """
    try:
        # Late import untuk hindari dependency loop saat startup
        from app.routes.notifications_routes import _publish  # type: ignore
        _publish(int(user_id), event)
    except Exception:
        # SSE tidak tersedia / tidak aktif → abaikan
        pass


# =============================================================================
# Public API
# =============================================================================

async def emit_summary_notification(
    session: AsyncSession,
    asset_row: Dict[str, Any],
    refresh: Dict[str, Any],
    *,
    notify_channels: Optional[List[str]] = None,
    recipient_user_ids: Optional[List[int]] = None,
) -> Optional[int]:
    """
    Konsolidasi producer notifikasi:
    - Enqueue ke notification_outbox (untuk worker eksternal) → dedupe by dedupe_key
    - Tulis ke user_notifications (untuk UI) → satu entry per user (dedupe sederhana via meta.dedupe_key)
    - Publish SSE (jika tersedia) agar muncul realtime di FE

    Return:
      id notifikasi in-app pertama yang dibuat, atau id outbox, atau None jika seluruhnya ter-dedupe.
    """
    if not refresh:
        return None

    asset_id = int(asset_row["id"])
    tenant_id = asset_row.get("tenant_id")
    level = _level_from_payload(refresh)
    title, message = _build_title_message(asset_row, refresh)
    dedupe_key = _mk_dedupe_key(asset_id, refresh)

    # siapkan meta seragam (disimpan ke user_notifications & payload outbox)
    meta: Dict[str, Any] = {
        "asset_id": asset_id,
        "asset_name": asset_row.get("name"),
        "tenant_id": tenant_id,
        "dedupe_key": dedupe_key,
        "summary": {
            "open": int(refresh.get("open") or 0),
            "critical": int(refresh.get("critical") or 0),
            "high": int(refresh.get("high") or 0),
            "medium": int(refresh.get("medium") or 0),
            "low": int(refresh.get("low") or 0),
            "has_kev": bool(refresh.get("has_kev")),
            "patch_available": bool(refresh.get("patch_available")),
            "priority": int(refresh.get("priority") or 0),
            "matched_ids": (refresh.get("matched_ids") or [])[:10],
            "current_version": refresh.get("current_version"),
            "latest_version": refresh.get("latest_version"),
            "update_available": bool(refresh.get("update_available") or False),
        },
    }

    # -------------------------------------------------------------------------
    # 1) Outbound queue (notification_outbox) – untuk worker (Telegram/WA/Email)
    # -------------------------------------------------------------------------
    outbox_id: Optional[int] = None

    channels = notify_channels if notify_channels is not None else ["telegram"]
    # payload dasar yang ramah worker
    base_payload = {
        "kind": "asset_vuln_summary",
        "title": title,
        "message": message,
        "level": level,
        "meta": meta,
    }

    for ch in channels:
        try:
            # Use nested transaction to prevent abort if outbox fail
            async with session.begin_nested():
                row = await session.execute(
                    text(
                        """
                        INSERT INTO notification_outbox (channel, payload, status, dedupe_key, requested_at)
                        VALUES (:ch, CAST(:payload AS JSONB), 'pending', :dk, NOW())
                        ON CONFLICT (dedupe_key) DO NOTHING
                        RETURNING id
                        """
                    ),
                    {"ch": str(ch), "payload": json.dumps(base_payload), "dk": dedupe_key},
                )
                got = row.first()
                if got and not outbox_id:
                    outbox_id = int(got[0])
        except Exception:
            # Safe to ignore, we are in a savepoint, transaction is alive
            pass

    # -------------------------------------------------------------------------
    # 2) In-app (user_notifications) – tampil di FE + SSE
    # -------------------------------------------------------------------------
    
    # Tentukan penerima
    try:
        # Resolve user IDs must not fail transaction
        targets = recipient_user_ids or await _resolve_recipient_user_ids(session, tenant_id)
    except Exception:
        targets = []

    first_un_id: Optional[int] = None

    for uid in targets:
        try:
            # Safe best-effort insert
            async with session.begin_nested():
                exists = await session.execute(
                    text(
                        """
                        SELECT id
                        FROM user_notifications
                        WHERE user_id = :uid
                          AND category = 'asset'
                          AND meta->>'dedupe_key' = :dk
                        LIMIT 1
                        """
                    ),
                    {"uid": int(uid), "dk": dedupe_key},
                )
                if exists.first():
                    pass # Continue to next target, but need to break out of 'with' properly? 
                         # 'pass' here just exits the 'if'. We need to not run insert.
                else:
                    row = await session.execute(
                        text(
                            """
                            INSERT INTO user_notifications (user_id, category, level, title, message, meta)
                            VALUES (:uid, 'asset', :lvl, :title, :msg, CAST(:meta AS JSONB))
                            RETURNING id, user_id
                            """
                        ),
                        {
                            "uid": int(uid),
                            "lvl": level,
                            "title": title,
                            "msg": message,
                            "meta": json.dumps(meta, ensure_ascii=False),
                        },
                    )
                    got = row.first()
                    if got:
                        if first_un_id is None:
                            first_un_id = int(got[0])
                        # SIDE EFFECT (Network I/O) should ideally happen AFTER commit, 
                        # but for SSE it's okay-ish. 
                        _safe_publish_sse(int(uid), {"type": "new", "item": {
                            "id": int(got[0]),
                            "category": "asset",
                            "level": level,
                            "title": title,
                            "message": message,
                            "meta": meta,
                        }})
                        _safe_publish_sse(int(uid), {"type": "counts"})

        except Exception:
            # Ignore single user insert fail
            pass
    
    return first_un_id or outbox_id
