# backend/app/services/audit.py

import json
import logging
from typing import Optional, Dict, Any

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)

# Batas aman supaya tidak “meledak” ke DB/log bila ada input abnormal
_MAX_UA_LEN = 512
_MAX_IP_LEN = 64
_MAX_EVENT_TYPE_LEN = 128


def _clean_str(value: Optional[str], max_len: int) -> Optional[str]:
    if value is None:
        return None
    s = str(value).replace("\x00", "").strip()
    if not s:
        return None
    if len(s) > max_len:
        s = s[:max_len]
    return s


def _json_dump_safe(details: Optional[Dict[str, Any]]) -> Optional[str]:
    """
    Pastikan details selalu jadi JSON string yang valid.
    """
    if details is None:
        return None

    payload: Dict[str, Any]
    if isinstance(details, dict):
        payload = details
    else:
        payload = {"value": details}

    try:
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    except Exception:
        return json.dumps({"error": "details_not_serializable"}, separators=(",", ":"))


async def log_event(
    session: AsyncSession,
    event_type: str,
    actor_user_id: int,
    tenant_id: Optional[int] = None,
    request: Optional[Request] = None,
    details: Optional[Dict[str, Any]] = None,
    *,
    ip: Optional[str] = None,
    user_agent: Optional[str] = None,
    commit: bool = True,
) -> None:
    """
    Tulis catatan audit ke tabel audit_events.

    Perbaikan penting:
    - Menggunakan SAVEPOINT (begin_nested) agar audit gagal TIDAK merusak transaksi utama.
    - Default commit=True tetap dipertahankan untuk backward compatibility.
    """
    ev = _clean_str(event_type, _MAX_EVENT_TYPE_LEN) or "unknown"

    # Derive UA/IP dari request (best-effort), tapi override jika diberikan
    ua_val: Optional[str] = None
    ip_val: Optional[str] = None

    if request is not None:
        try:
            ua_val = request.headers.get("user-agent")
        except Exception:
            ua_val = None
        try:
            ip_val = request.client.host if (request.client is not None) else None
        except Exception:
            ip_val = None

    if user_agent is not None:
        ua_val = user_agent
    if ip is not None:
        ip_val = ip

    ua_val = _clean_str(ua_val, _MAX_UA_LEN)
    ip_val = _clean_str(ip_val, _MAX_IP_LEN)

    det_json = _json_dump_safe(details)

    try:
        # SAVEPOINT: kalau insert audit gagal, outer transaction tidak ikut rusak
        async with session.begin_nested():
            await session.execute(
                text(
                    """
                    INSERT INTO audit_events (
                        event_type, actor_user_id, tenant_id, ip, user_agent, details
                    )
                    VALUES (
                        :ev, :uid, :tid, :ip, :ua, COALESCE(:det::jsonb, '{}'::jsonb)
                    )
                    """
                ),
                {
                    "ev": ev,
                    "uid": int(actor_user_id) if actor_user_id is not None else None,
                    "tid": int(tenant_id) if tenant_id is not None else None,
                    "ip": ip_val,
                    "ua": ua_val,
                    "det": det_json,
                },
            )

        # Optional commit untuk backward-compat.
        if commit:
            await session.commit()

    except Exception:
        # Karena begin_nested sudah isolasi, kita TIDAK perlu rollback outer transaction di sini.
        logger.warning(
            "Failed to write audit event",
            extra={"event_type": ev, "actor_user_id": actor_user_id, "tenant_id": tenant_id},
            exc_info=True,
        )
        return
