# backend/app/routes/user_notifications_extra.py


from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, Request, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant
from app.services.notify import send_telegram, send_whatsapp_group
from app.services.mailer import send_email  # sudah dipakai di auth_extra.py
from app.services.audit import log_event
from app.security import encrypt_jwe

from sqlalchemy import text
from app.routes.user_settings_routes import _get_current_settings, _upsert_settings

router = APIRouter(prefix="/api/users", tags=["Users-Notifications-Extra"])


class TestNotifIn(BaseModel):
    email: bool = True
    telegram: bool = False
    whatsapp: bool = False
    message: Optional[str] = "Test notification from Profile Settings"


class NotifSettings(BaseModel):
    email_enabled: bool = True
    telegram_enabled: bool = False
    whatsapp_enabled: bool = False
    telegram_chat_id: Optional[str] = None
    whatsapp_number: Optional[str] = None


@router.get("/me/notifications")
async def get_my_notifications(
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    settings = await _get_current_settings(session, int(user.id))
    data = settings.get("notifications") or {
        "email_enabled": True,
        "telegram_enabled": False,
        "whatsapp_enabled": False,
    }
    return encrypt_jwe(data)


@router.patch("/me/notifications")
async def update_my_notifications(
    payload: NotifSettings,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # Merge with existing settings to avoid overwriting other keys if any
    current = await _get_current_settings(session, int(user.id))
    current_notif = current.get("notifications") or {}
    
    # Update values
    current_notif.update(payload.model_dump())
    
    await _upsert_settings(session, int(user.id), {"notifications": current_notif})
    return encrypt_jwe(current_notif)


@router.post("/me/notifications/test")
async def test_notifications(
    payload: TestNotifIn,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
    tenant=Depends(get_active_tenant),
):
    """
    Kirim notifikasi uji ke kanal yang dipilih.
    - Email: kirim via service mailer ke email akun sendiri.
    - Telegram & WA: menggunakan konfigurasi global ENV (channel/group yang dikonfigurasi).
      (Per-user chat id/ nomor bisa di-wire belakangan kalau sudah tersedia.)
    """
    client = tenant.get("slug") or tenant.get("name") or "tenant"
    msg = (payload.message or "Test").strip()
    subject = f"[CTI] Test notification ({client})"

    # Format sederhana agar sama di semua kanal
    text_block = f"Client: {client}\nUser: {user.email}\nMessage: {msg}"

    out: Dict[str, Any] = {}

    if payload.email:
        try:
            await send_email(user.email, subject, f"<pre>{text_block}</pre>")
            out["email"] = True
        except Exception:
            out["email"] = False

    if payload.telegram:
        try:
            tg = await send_telegram(f"<b>TEST</b>\n<pre>{text_block}</pre>")
            out["telegram"] = bool(tg and (tg.get("status") == 200))
        except Exception:
            out["telegram"] = False

    if payload.whatsapp:
        try:
            wa = await send_whatsapp_group(text_block)
            out["whatsapp"] = bool(wa and (wa.get("status") in (200, 201)))
        except Exception:
            out["whatsapp"] = False

    try:
        await log_event(
            session,
            event_type="notifications_test",
            actor_user_id=int(user.id),
            tenant_id=int(tenant["id"]),
            request=request,
            details={"email": payload.email, "telegram": payload.telegram, "whatsapp": payload.whatsapp, "result": out},
        )
    except Exception:
        pass

    return encrypt_jwe({"result": out})
