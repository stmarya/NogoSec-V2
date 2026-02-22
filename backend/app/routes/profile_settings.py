# backend/app/routes/profile_settings.py


from typing import Optional, Dict, Any, List
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Body, Query, Header
from pydantic import BaseModel, EmailStr, Field, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text, select, func

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant
from app.security import hash_password  # not used here, but kept for parity
from app.models.user import User
from app.services import notify as notify_svc

router = APIRouter(tags=["ProfileSettings"])

# ------------------------------
# Schemas
# ------------------------------
class MeOut(BaseModel):
    id: int
    username: Optional[str] = None
    email: EmailStr
    name: Optional[str] = None
    is_active: bool = True
    is_superuser: bool = False
    created_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class MePatchIn(BaseModel):
    name: Optional[str] = Field(None, max_length=100)
    email: Optional[EmailStr] = None


class MeSettingsPatchIn(BaseModel):
    default_tenant_slug: Optional[str] = None


class TestNotifIn(BaseModel):
    email: Optional[bool] = False
    telegram: Optional[bool] = False
    whatsapp: Optional[bool] = False
    message: Optional[str] = "Test notification"

# ------------------------------
# Helpers
# ------------------------------
async def _ensure_user_settings_table(session: AsyncSession) -> None:
    # Buat tabel ringan untuk menyimpan default tenant user, kalau belum ada
    await session.execute(text("""
        CREATE TABLE IF NOT EXISTS public.user_settings (
          user_id   int PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
          default_tenant_id int,
          default_tenant_slug text,
          theme text,
          timezone text,
          locale text,
          date_format text,
          notifications jsonb DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )
    """))
    await session.execute(text("""
        CREATE OR REPLACE FUNCTION set_updated_at_user_settings()
        RETURNS trigger AS $$
        BEGIN
          NEW.updated_at = now();
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
    """))
    await session.execute(text("""
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_trigger WHERE tgname = 'trg_user_settings_updated'
          ) THEN
            CREATE TRIGGER trg_user_settings_updated
            BEFORE UPDATE ON public.user_settings
            FOR EACH ROW EXECUTE FUNCTION set_updated_at_user_settings();
          END IF;
        END $$;
    """))
    await session.commit()

async def _email_exists(session: AsyncSession, email: str, exclude_user_id: int) -> bool:
    row = await session.execute(
        text("SELECT 1 FROM users WHERE email = :email AND id <> :uid AND deleted_at IS NULL LIMIT 1"),
        {"email": email, "uid": exclude_user_id}
    )
    return row.scalar() is not None

# ------------------------------
# Users: /users/me
# ------------------------------
@router.get("/users/me")
async def get_me(user = Depends(get_current_user)) -> Any:
    res = MeOut.model_validate(user)
    return res.model_dump()

@router.patch("/users/me")
async def patch_me(
    payload: MePatchIn,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    # Ambil user fresh dari DB
    u = (
        await session.execute(
            select(User).where(User.id == int(user.id), User.deleted_at.is_(None))
        )
    ).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    # Validasi email unik
    if payload.email and payload.email != u.email:
        if await _email_exists(session, payload.email, exclude_user_id=int(u.id)):
            raise HTTPException(status_code=409, detail="Email already in use")
        u.email = payload.email

    if payload.name is not None:
        u.name = payload.name

    await session.commit()
    await session.refresh(u)
    return MeOut.model_validate(u).model_dump()

# ------------------------------
# Users: /users/me/settings (default tenant slug)
# ------------------------------
# Conflicting endpoint removed. See user_settings_routes.py.

# ------------------------------
# Notifications: test send (tenant-scoped)
# ------------------------------
@router.post("/users/me/notifications/test")
async def post_test_notification(
    data: TestNotifIn,
    tenant = Depends(get_active_tenant),
    user = Depends(get_current_user),
):
    """
    Kirim pesan uji via Telegram/WhatsApp sesuai pilihan.
    Email saat ini di-skip (return false) jika tidak ada mailer aktif.
    """
    msg_base = data.message or "Test notification"
    msg = f"[TEST] {msg_base}\nUser: {getattr(user, 'email', '-')}\nTenant: {tenant.get('slug')}"

    # Telegram
    ok_tg = False
    if data.telegram:
        try:
            res = await notify_svc.send_telegram(msg)
            ok_tg = bool(res and int(res.get("status", 0)) in (200, 201))
        except Exception:
            ok_tg = False

    # WhatsApp Group
    ok_wa = False
    if data.whatsapp:
        try:
            res = await notify_svc.send_whatsapp_group(msg)
            ok_wa = bool(res and int(res.get("status", 0)) in (200, 201))
        except Exception:
            ok_wa = False

    # Email (placeholder false — aktifkan bila mailer siap)
    ok_email = bool(data.email and False)

    return {"result": {"email": ok_email, "telegram": ok_tg, "whatsapp": ok_wa}}

# ------------------------------
# Audit: /audit/me
# ------------------------------
class AuditItem(BaseModel):
    id: int
    event_type: str
    details: Any
    created_at: Optional[datetime]
    ip: Optional[str] = None
    user_agent: Optional[str] = None

class AuditList(BaseModel):
    items: List[AuditItem]

@router.get("/audit/me", response_model=AuditList)
async def get_audit_me(
    limit: int = Query(20, ge=1, le=200),
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    rows = (await session.execute(
        text("""
            SELECT id, event_type, details, created_at, ip, user_agent
            FROM audit_events
            WHERE actor_user_id = :uid
            ORDER BY created_at DESC
            LIMIT :lim
        """),
        {"uid": int(user.id), "lim": int(limit)}
    )).mappings().all()

    items = []
    for r in rows:
        items.append(AuditItem(
            id=int(r["id"]),
            event_type=str(r["event_type"]),
            details=r.get("details") or {},
            created_at=r.get("created_at"),
            ip=r.get("ip"),
            user_agent=r.get("user_agent"),
        ))
    return AuditList(items=items)
