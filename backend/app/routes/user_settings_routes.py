# backend/app/routes/user_settings_routes.py


from typing import Optional, Literal, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.services.audit import log_event
from app.security import decode_access_token, encrypt_jwe_with_public_jwk
from app.services.client_jwe_keys import get_client_jwe_key

router = APIRouter(prefix="/api/users/me", tags=["User Settings"])

print("--- LOADING user_settings_routes.py ---")

# ===== Schemas =====
class UserSettingsOut(BaseModel):
    default_tenant_id: Optional[int] = None
    default_tenant_slug: Optional[str] = None
    timezone: Optional[str] = None
    locale: Optional[str] = None
    date_format: Optional[str] = None
    theme: Optional[Literal["light", "dark", "system"]] = None
    notifications: Dict[str, Any] = Field(default_factory=dict)

@router.get("/settings-debug")
async def settings_debug():
    return {"status": "ok", "message": "Router is mounted!"}


class UserSettingsPatch(BaseModel):
    default_tenant_slug: Optional[str] = Field(
        default=None, description="Slug tenant. Akan divalidasi membership user."
    )
    timezone: Optional[str] = None
    locale: Optional[str] = None
    date_format: Optional[str] = None
    theme: Optional[Literal["light", "dark", "system"]] = None
    notifications: Optional[Dict[str, Any]] = None


# ===== Helpers =====
def _extract_current_sid(request: Request) -> Optional[str]:
    auth = request.headers.get("authorization") or request.headers.get("Authorization") or ""
    auth = auth.strip()
    if not auth:
        return None
    parts = auth.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    if not token:
        return None
    try:
        claims = decode_access_token(token)
    except Exception:
        return None
    sid = claims.get("sid") or claims.get("session_id") or claims.get("sessionid")
    return str(sid) if sid else None


def _encrypt_for_client_or_plain(payload: Any, client_jwk: Optional[Dict[str, Any]]) -> Any:
    if not client_jwk:
        return payload
    try:
        return encrypt_jwe_with_public_jwk(payload, client_jwk)
    except Exception:
        # fail-open to plaintext
        return payload


async def _get_current_settings(session: AsyncSession, user_id: int) -> Dict[str, Any]:
    row = (await session.execute(
        text("""
            SELECT us.user_id, us.default_tenant_id, t.slug AS default_tenant_slug,
                   us.timezone, us.locale, us.date_format, us.theme, us.notifications
            FROM user_settings us
            LEFT JOIN tenants t ON t.id = us.default_tenant_id
            WHERE us.user_id = :uid
            ORDER BY
              CASE WHEN us.default_tenant_id IS NULL THEN 1 ELSE 0 END ASC,
              us.updated_at DESC NULLS LAST,
              us.created_at DESC NULLS LAST
            LIMIT 1
        """),
        {"uid": int(user_id)}
    )).mappings().first()

    if not row:
        # default kosong (belum ada row)
        return {
            "default_tenant_id": None,
            "default_tenant_slug": None,
            "timezone": None,
            "locale": None,
            "date_format": None,
            "theme": None,
            "notifications": {},
        }

    d = dict(row)
    if d.get("notifications") is None:
        d["notifications"] = {}
    return {
        "default_tenant_id": d.get("default_tenant_id"),
        "default_tenant_slug": d.get("default_tenant_slug"),
        "timezone": d.get("timezone"),
        "locale": d.get("locale"),
        "date_format": d.get("date_format"),
        "theme": d.get("theme"),
        "notifications": d.get("notifications") or {},
    }


async def _upsert_settings(
    session: AsyncSession,
    user_id: int,
    fields: Dict[str, Any]
) -> None:
    if not fields:
        return

    cols = ["user_id"] + list(fields.keys()) + ["created_at", "updated_at"]
    vals = [":uid"] + [f":{k}" for k in fields.keys()] + ["now()", "now()"]

    set_parts = [f"{k} = EXCLUDED.{k}" for k in fields.keys()]
    set_parts.append("updated_at = now()")

    bind = {"uid": int(user_id)}
    bind.update(fields)

    q = (
        f"INSERT INTO user_settings ({', '.join(cols)}) VALUES ({', '.join(vals)}) "
        f"ON CONFLICT (user_id) DO UPDATE SET {', '.join(set_parts)}"
    )
    await session.execute(text(q), bind)

    await session.commit()


# ===== Endpoints =====
@router.get("/settings")
async def get_my_settings(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    data = await _get_current_settings(session, int(user.id))
    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(user.id), sid) if sid else None
    return _encrypt_for_client_or_plain(data, client_jwk)



@router.patch("/settings")
async def patch_my_settings(
    payload: UserSettingsPatch,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    uid = int(user.id)
    updates: Dict[str, Any] = {}

    # default_tenant_slug -> default_tenant_id (validasi membership)
    if payload.default_tenant_slug is not None:
        slug = payload.default_tenant_slug.strip().lower() if payload.default_tenant_slug else None
        if not slug:
            updates["default_tenant_id"] = None
        else:
            t = (await session.execute(
                text("SELECT id FROM tenants WHERE slug=:slug"),
                {"slug": slug}
            )).mappings().first()
            if not t:
                raise HTTPException(status_code=404, detail="Tenant not found")

            # validasi membership user
            mem = (await session.execute(
                text("""
                    SELECT 1 FROM tenant_memberships
                    WHERE tenant_id=:tid AND user_id=:uid
                    LIMIT 1
                """),
                {"tid": int(t["id"]), "uid": uid}
            )).first()
            if not mem:
                raise HTTPException(status_code=403, detail="You are not a member of this tenant")

            updates["default_tenant_id"] = int(t["id"])

    # fields lain (optional)
    if payload.timezone is not None:
        updates["timezone"] = payload.timezone.strip() or None
    if payload.locale is not None:
        updates["locale"] = payload.locale.strip() or None
    if payload.date_format is not None:
        updates["date_format"] = payload.date_format.strip() or None
    if payload.theme is not None:
        updates["theme"] = payload.theme  # "light" | "dark" | "system"
    if payload.notifications is not None:
        updates["notifications"] = payload.notifications

    if updates:
        await _upsert_settings(session, uid, updates)
        try:
            await log_event(
                session=session,
                event_type="user_settings_updated",
                actor_user_id=uid,
                tenant_id=None,
                request=None,
                details={"fields": list(updates.keys())},
            )
        except Exception:
            pass

    data = await _get_current_settings(session, uid)
    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(user.id), sid) if sid else None
    return _encrypt_for_client_or_plain(data, client_jwk)

