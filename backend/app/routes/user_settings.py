# backend/app/routes/user_settings.py


from typing import Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.security import decode_access_token, encrypt_jwe_with_public_jwk
from app.services.client_jwe_keys import get_client_jwe_key

router = APIRouter(prefix="/users/me/settings", tags=["UserSettings"])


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
        return payload


class SettingsOut(BaseModel):
    default_tenant_slug: Optional[str] = None
    default_tenant_id: Optional[int] = None
    timezone: Optional[str] = None
    locale: Optional[str] = None
    date_format: Optional[str] = None
    theme: Optional[str] = None


class SettingsPatchIn(BaseModel):
    default_tenant_slug: Optional[str] = None
    timezone: Optional[str] = None
    locale: Optional[str] = None
    date_format: Optional[str] = None
    theme: Optional[str] = None


async def _get_settings(session: AsyncSession, user_id: int) -> Dict[str, Any]:
    row = (await session.execute(
        text("""
            SELECT us.user_id, us.default_tenant_id, us.timezone, us.locale, us.date_format, us.theme,
                   t.slug AS default_tenant_slug
            FROM user_settings us
            LEFT JOIN tenants t ON t.id = us.default_tenant_id
            WHERE us.user_id = :uid
        """),
        {"uid": int(user_id)}
    )).mappings().first()
    return dict(row) if row else {}


@router.get("", response_model=None)
async def get_settings(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    data = await _get_settings(session, int(user.id))
    out = SettingsOut(
        default_tenant_slug=data.get("default_tenant_slug"),
        default_tenant_id=data.get("default_tenant_id"),
        timezone=data.get("timezone"),
        locale=data.get("locale"),
        date_format=data.get("date_format"),
        theme=data.get("theme"),
    )
    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(user.id), sid) if sid else None
    return _encrypt_for_client_or_plain(out.model_dump(), client_jwk)


@router.patch("", response_model=None)
async def patch_settings(
    payload: SettingsPatchIn,
    request: Request,
    session: AsyncSession = Depends(get_db),
    user = Depends(get_current_user),
):
    default_tenant_id: Optional[int] = None

    if payload.default_tenant_slug:
        # resolve slug -> id
        t = (await session.execute(
            text("SELECT id, slug FROM tenants WHERE slug=:slug"),
            {"slug": str(payload.default_tenant_slug)}
        )).mappings().first()
        if not t:
            raise HTTPException(status_code=404, detail="Tenant not found")

        # must be a member
        mem = (await session.execute(
            text("""
                SELECT role FROM tenant_memberships
                WHERE tenant_id = :tid AND user_id = :uid
            """),
            {"tid": int(t["id"]), "uid": int(user.id)}
        )).first()
        if not mem:
            raise HTTPException(status_code=403, detail="You are not a member of this tenant")

        default_tenant_id = int(t["id"])

    # upsert settings
    bind = {
        "uid": int(user.id),
        "tid": default_tenant_id,
        "timezone": payload.timezone,
        "locale": payload.locale,
        "date_format": payload.date_format,
        "theme": payload.theme,
    }

    await session.execute(
        text(
            """
            INSERT INTO user_settings (user_id, default_tenant_id, timezone, locale, date_format, theme, created_at, updated_at)
            VALUES (:uid, :tid, :timezone, :locale, :date_format, :theme, now(), now())
            ON CONFLICT (user_id) DO UPDATE
            SET default_tenant_id = COALESCE(EXCLUDED.default_tenant_id, user_settings.default_tenant_id),
                timezone = COALESCE(EXCLUDED.timezone, user_settings.timezone),
                locale = COALESCE(EXCLUDED.locale, user_settings.locale),
                date_format = COALESCE(EXCLUDED.date_format, user_settings.date_format),
                theme = COALESCE(EXCLUDED.theme, user_settings.theme),
                updated_at = now()
            """
        ),
        bind,
    )

    await session.commit()
    data = await _get_settings(session, int(user.id))
    out = SettingsOut(
        default_tenant_slug=data.get("default_tenant_slug"),
        default_tenant_id=data.get("default_tenant_id"),
        timezone=data.get("timezone"),
        locale=data.get("locale"),
        date_format=data.get("date_format"),
        theme=data.get("theme"),
    )
    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(user.id), sid) if sid else None
    return _encrypt_for_client_or_plain(out.model_dump(), client_jwk)
