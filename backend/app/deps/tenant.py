# backend/app/deps/tenant.py


from typing import Optional, Dict, Any, List, Tuple
from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.models.user import User
from app.tenant import Tenant, TenantMembership

# Fallback decoder (optional)
try:
    from app.security import decode_access_token  # type: ignore
except Exception:
    decode_access_token = None  # type: ignore


# -----------------------
# Helpers
# -----------------------
def _norm(x: Optional[str]) -> Optional[str]:
    return str(x).strip() if x is not None else None


def _norm_slug(x: Optional[str]) -> Optional[str]:
    if x is None:
        return None
    v = str(x).strip().lower()
    # treat these as special (handled earlier), return None here
    if v in {"", "all", "global", "none", "null", "*"}:
        return None
    return v


def _parse_int(x: Optional[str]) -> Optional[int]:
    if x is None:
        return None
    try:
        v = int(str(x).strip())
        return v if v >= 0 else None
    except Exception:
        return None


def _truthy(x: Optional[str]) -> bool:
    if x is None:
        return False
    v = str(x).strip().lower()
    return v in {"1", "true", "yes", "on", "*", "all", "global"}


def _has_perm(user: Any, code: str) -> bool:
    try:
        perms = getattr(user, "permissions", None)
        if perms is None and isinstance(user, dict):
            perms = user.get("permissions")
        if isinstance(perms, (list, tuple, set)):
            return code in perms
    except Exception:
        pass
    return False


# -----------------------
# DB helpers
# -----------------------
async def _load_tenant_by_id(session: AsyncSession, tid: int) -> Optional[Tenant]:
    res = await session.execute(select(Tenant).where(Tenant.id == tid))
    return res.scalar_one_or_none()


async def _load_tenant_by_slug(session: AsyncSession, slug: str) -> Optional[Tenant]:
    res = await session.execute(select(Tenant).where(Tenant.slug == slug))
    return res.scalar_one_or_none()


async def _user_memberships(session: AsyncSession, user_id: int) -> List[Tuple[int, Optional[str], Optional[str]]]:
    q = (
        select(TenantMembership.tenant_id, TenantMembership.role, Tenant.slug)
        .join(Tenant, Tenant.id == TenantMembership.tenant_id)
        .where(TenantMembership.user_id == user_id)
        .order_by(TenantMembership.tenant_id.asc())
    )
    rows = await session.execute(q)
    return [(tid, role, slug) for (tid, role, slug) in rows.all()]


async def _pick_default_membership(session: AsyncSession, user: User) -> Optional[Tuple[Tenant, Optional[str]]]:
    # 1) explicit default from user_settings (source of truth for tenant switch)
    default_tid: Optional[int] = None
    try:
        row = (
            await session.execute(
                text(
                    """
                    SELECT default_tenant_id
                    FROM user_settings
                    WHERE user_id=:uid
                    ORDER BY
                      CASE WHEN default_tenant_id IS NULL THEN 1 ELSE 0 END ASC,
                      updated_at DESC NULLS LAST,
                      created_at DESC NULLS LAST
                    LIMIT 1
                    """
                ),
                {"uid": int(user.id)},
            )
        ).mappings().first()
        raw_tid = row.get("default_tenant_id") if row else None
        if raw_tid is not None:
            default_tid = int(raw_tid)
    except Exception:
        default_tid = None

    # 1b) backward-compat fallback if model still has default_tenant_id field
    if default_tid is None:
        legacy_default_tid = getattr(user, "default_tenant_id", None)
        if isinstance(legacy_default_tid, int):
            default_tid = legacy_default_tid

    if isinstance(default_tid, int):
        t = await _load_tenant_by_id(session, default_tid)
        if t is not None:
            mem = await session.execute(
                select(TenantMembership.role).where(
                    TenantMembership.user_id == user.id,
                    TenantMembership.tenant_id == default_tid,
                )
            )
            role = mem.scalar_one_or_none()
            if role is not None:
                return (t, role)

    # 2) first membership
    rows = await _user_memberships(session, user.id)
    if rows:
        tid, role, _ = rows[0]
        t = await _load_tenant_by_id(session, tid)
        if t is not None:
            return (t, role)

    return None


# -----------------------
# READ scope dependency
# -----------------------
async def get_active_tenant(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    x_tenant: Optional[str] = Header(None, alias="X-Tenant"),
    x_tenant_slug: Optional[str] = Header(None, alias="X-Tenant-Slug"),
    x_tenant_id: Optional[str] = Header(None, alias="X-Tenant-ID"),
    x_tenant_all: Optional[str] = Header(None, alias="X-Tenant-All"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
) -> Dict[str, Any]:
    """
    Resolve tenant untuk endpoint tenant-scoped (biasanya READ).
    - Admin (superuser):
        * Jika X-Tenant-All/tenant=all/* → scope global (semua tenant).
        * Jika TIDAK menyebut tenant sama sekali → fallback default membership dulu,
          lalu global jika memang tidak punya membership.
    - Non-admin:
        * Wajib member dari tenant terpilih; fallback default membership bila tak spesifik & punya membership.

    request.state:
      - tenant_id: int | None
      - tenant_slug: str | None
      - tenant_role: str | None  (role membership bila ada)
      - scope_all_tenants: bool   (True jika admin global)
    """
    method = request.method.upper()
    is_read = method in {"GET", "HEAD"}

    # --- resolve user id ---
    user_id: Optional[int] = None
    try:
        if user and getattr(user, "id", None) is not None:
            user_id = int(user.id)
    except Exception:
        user_id = None

    if not user_id and authorization and authorization.lower().startswith("bearer ") and decode_access_token:
        try:
            token = authorization.split(" ", 1)[1]
            payload = decode_access_token(token)
            sub = payload.get("sub")
            if sub is not None:
                user_id = int(sub)
        except Exception:
            user_id = None

    if not user_id:
        raise HTTPException(status_code=401, detail="Unauthorized")

    # --- detect 'global/all' intents ---
    allow_all = _truthy(x_tenant_all)
    xt_raw = _norm(x_tenant)
    if _truthy(xt_raw):
        allow_all = True

    cand_id: Optional[int] = _parse_int(x_tenant_id)
    cand_slug: Optional[str] = _norm_slug(x_tenant_slug)

    if xt_raw is not None and cand_id is None and cand_slug is None and not allow_all:
        maybe_id = _parse_int(xt_raw)
        if maybe_id is not None:
            cand_id = maybe_id
        else:
            cand_slug = _norm_slug(xt_raw)

    if cand_id is None and cand_slug is None and not allow_all:
        qp = request.query_params or {}
        qp_id = _parse_int(qp.get("tenant_id"))
        qp_slug_raw = _norm(qp.get("tenant_slug") or qp.get("tenant"))
        if _truthy(qp_slug_raw) or _truthy(qp.get("tenant_all")):
            allow_all = True
        else:
            qp_slug = _norm_slug(qp_slug_raw)
            if qp_id is not None:
                cand_id = qp_id
            elif qp_slug is not None:
                cand_slug = qp_slug

    # --- admin: explicit global ---
    if user.is_superuser and allow_all:
        request.state.tenant_id = None
        request.state.tenant_slug = None
        request.state.tenant_role = None
        request.state.scope_all_tenants = True
        return {
            "id": None,
            "slug": None,
            "uuid": None,
            "name": None,
            "role": None,
            "all": True,
            "source": "admin_global",
        }

    # --- admin tanpa tenant spesifik: fallback ke default membership dulu ---
    if user.is_superuser and cand_id is None and cand_slug is None:
        picked = await _pick_default_membership(session, user)
        if picked is not None:
            t, role = picked
            request.state.tenant_id = t.id
            request.state.tenant_slug = getattr(t, "slug", None)
            request.state.tenant_role = role
            request.state.scope_all_tenants = False
            return {
                "id": t.id,
                "slug": getattr(t, "slug", None),
                "uuid": getattr(t, "uuid", None),
                "name": getattr(t, "name", None),
                "role": role,
                "source": "admin_default_membership",
            }

        # no membership at all -> keep legacy global behavior
        request.state.tenant_id = None
        request.state.tenant_slug = None
        request.state.tenant_role = None
        request.state.scope_all_tenants = True
        return {
            "id": None,
            "slug": None,
            "uuid": None,
            "name": None,
            "role": None,
            "all": True,
            "source": "admin_global_no_membership",
        }

    # --- resolve candidate tenant (non-admin, atau admin memilih spesifik) ---
    tenant_obj: Optional[Tenant] = None
    source = None
    if cand_id is not None:
        tenant_obj = await _load_tenant_by_id(session, cand_id)
        source = "header_id_or_query"
    elif cand_slug is not None:
        tenant_obj = await _load_tenant_by_slug(session, cand_slug)
        source = "header_slug_or_query"

    # kandidat invalid → hanya READ+single-membership yang difallback
    if (cand_id is not None or cand_slug is not None) and tenant_obj is None:
        rows = await _user_memberships(session, user_id)
        if is_read and len(rows) == 1:
            only_tid, only_role, _ = rows[0]
            t = await _load_tenant_by_id(session, only_tid)
            if t is not None:
                request.state.tenant_id = t.id
                request.state.tenant_slug = getattr(t, "slug", None)
                request.state.tenant_role = only_role
                request.state.scope_all_tenants = False
                return {
                    "id": t.id,
                    "slug": getattr(t, "slug", None),
                    "uuid": getattr(t, "uuid", None),
                    "name": getattr(t, "name", None),
                    "role": only_role,
                    "source": "fallback_single_membership",
                }
        raise HTTPException(status_code=404, detail="Tenant not found")

    # tidak ada kandidat → non-admin fallback default membership
    if tenant_obj is None:
        picked = await _pick_default_membership(session, user)
        if picked is None:
            raise HTTPException(status_code=400, detail="No active tenant. Please join or set a default tenant.")
        t, role = picked
        request.state.tenant_id = t.id
        request.state.tenant_slug = getattr(t, "slug", None)
        request.state.tenant_role = role
        request.state.scope_all_tenants = False
        return {
            "id": t.id,
            "slug": getattr(t, "slug", None),
            "uuid": getattr(t, "uuid", None),
            "name": getattr(t, "name", None),
            "role": role,
            "source": "default_membership",
        }

    # verifikasi membership (non-admin)
    role_val = None
    if not user.is_superuser:
        mem = await session.execute(
            select(TenantMembership.role).where(
                TenantMembership.user_id == user_id,
                TenantMembership.tenant_id == tenant_obj.id,
            )
        )
        role_val = mem.scalar_one_or_none()
        if role_val is None:
            raise HTTPException(status_code=403, detail="You are not a member of this tenant")

    request.state.tenant_id = tenant_obj.id
    request.state.tenant_slug = getattr(tenant_obj, "slug", None)
    request.state.tenant_role = role_val
    request.state.scope_all_tenants = False

    return {
        "id": tenant_obj.id,
        "slug": getattr(tenant_obj, "slug", None),
        "uuid": getattr(tenant_obj, "uuid", None),
        "name": getattr(tenant_obj, "name", None),
        "role": role_val,
        "source": source or "resolved",
    }


# -----------------------
# WRITE scope for Reports
# -----------------------
async def get_writable_tenant_for_report(
    request: Request,
    session: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_user),
    x_tenant: Optional[str] = Header(None, alias="X-Tenant"),
    x_tenant_slug: Optional[str] = Header(None, alias="X-Tenant-Slug"),
    x_tenant_id: Optional[str] = Header(None, alias="X-Tenant-ID"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
) -> Dict[str, Any]:
    """
    Resolve tenant untuk operasi tulis Report (create/requeue).
    Tetap ketat: wajib tenant spesifik (member/superuser) atau permission 'report.write:any'.
    """
    # user id
    user_id: Optional[int] = None
    try:
        if user and getattr(user, "id", None) is not None:
            user_id = int(user.id)
    except Exception:
        user_id = None

    if not user_id and authorization and authorization.lower().startswith("bearer ") and decode_access_token:
        try:
            token = authorization.split(" ", 1)[1]
            payload = decode_access_token(token)
            sub = payload.get("sub")
            if sub is not None:
                user_id = int(sub)
        except Exception:
            user_id = None

    if not user_id:
        raise HTTPException(status_code=401, detail="Unauthorized")

    # kandidat tenant
    cand_id: Optional[int] = _parse_int(x_tenant_id)
    cand_slug: Optional[str] = _norm_slug(x_tenant_slug)

    xt = _norm_slug(_norm(x_tenant))
    if xt is not None and cand_id is None and cand_slug is None:
        maybe_id = _parse_int(xt)
        if maybe_id is not None:
            cand_id = maybe_id
        else:
            cand_slug = xt

    if cand_id is None and cand_slug is None:
        qp = request.query_params or {}
        qp_id = _parse_int(qp.get("tenant_id"))
        qp_slug = _norm_slug(qp.get("tenant_slug") or qp.get("tenant"))
        if qp_id is not None:
            cand_id = qp_id
        elif qp_slug is not None:
            cand_slug = qp_slug

    tenant_obj: Optional[Tenant] = None
    if cand_id is not None:
        tenant_obj = await _load_tenant_by_id(session, cand_id)
    elif cand_slug is not None:
        tenant_obj = await _load_tenant_by_slug(session, cand_slug)

    if tenant_obj is None:
        if user.is_superuser:
            raise HTTPException(status_code=400, detail="Specify tenant via header or query")
        picked = await _pick_default_membership(session, user)
        if picked is None:
            raise HTTPException(status_code=400, detail="Specify tenant via header or query")
        tenant_obj, role_val = picked
        request.state.tenant_id = tenant_obj.id
        request.state.tenant_slug = getattr(tenant_obj, "slug", None)
        request.state.tenant_role = role_val
        return {
            "id": tenant_obj.id,
            "slug": getattr(tenant_obj, "slug", None),
            "name": getattr(tenant_obj, "name", None),
            "role": role_val,
            "source": "default_membership",
        }

    # superuser -> OK
    if user.is_superuser:
        request.state.tenant_id = tenant_obj.id
        request.state.tenant_slug = getattr(tenant_obj, "slug", None)
        request.state.tenant_role = None
        return {
            "id": tenant_obj.id,
            "slug": getattr(tenant_obj, "slug", None),
            "name": getattr(tenant_obj, "name", None),
            "role": None,
            "source": "explicit_superuser",
        }

    # membership check
    mem = await session.execute(
        select(TenantMembership.role).where(
            TenantMembership.user_id == user_id,
            TenantMembership.tenant_id == tenant_obj.id,
        )
    )
    role_val = mem.scalar_one_or_none()
    if role_val is None:
        if not _has_perm(user, "report.write:any"):
            raise HTTPException(status_code=403, detail="You are not allowed to write reports for this tenant")
        request.state.tenant_id = tenant_obj.id
        request.state.tenant_slug = getattr(tenant_obj, "slug", None)
        request.state.tenant_role = None
        return {
            "id": tenant_obj.id,
            "slug": getattr(tenant_obj, "slug", None),
            "name": getattr(tenant_obj, "name", None),
            "role": None,
            "source": "explicit_soc_any",
        }

    # member OK
    request.state.tenant_id = tenant_obj.id
    request.state.tenant_slug = getattr(tenant_obj, "slug", None)
    request.state.tenant_role = role_val
    return {
        "id": tenant_obj.id,
        "slug": getattr(tenant_obj, "slug", None),
        "name": getattr(tenant_obj, "name", None),
        "role": role_val,
        "source": "explicit_member",
    }
