# backend/app/routes/tenant_routes.py


import re
import uuid
from datetime import datetime
from typing import Optional, Dict, Any, List

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
# Optional: untuk beberapa listing per-tenant
from app.deps.tenant import get_active_tenant

router = APIRouter(prefix="/api/tenants", tags=["Tenants"])

# -------------------------
# Helpers
# -------------------------
ROLE_ORDER = {"owner": 1, "admin": 2, "manager": 3, "analyst": 4, "viewer": 5}
ALLOWED_ROLES = set(ROLE_ORDER.keys())

_slug_re = re.compile(r"[^a-z0-9\-]+")

def slugify(name: str) -> str:
    s = (name or "").strip().lower()
    s = s.replace(" ", "-")
    s = _slug_re.sub("", s)
    s = re.sub(r"-{2,}", "-", s).strip("-")
    if not s:
        raise HTTPException(status_code=400, detail="Invalid slug")
    return s

async def _require_admin_of(session: AsyncSession, tenant_id: int, actor_user_id: int):
    row = (await session.execute(
        text("""
            SELECT role FROM tenant_memberships
            WHERE tenant_id=:tid AND user_id=:uid
        """),
        {"tid": int(tenant_id), "uid": int(actor_user_id)}
    )).first()
    if not row:
        raise HTTPException(status_code=403, detail="Not a member of this tenant")
    role = str(row[0])
    if role not in ("owner", "admin"):
        raise HTTPException(status_code=403, detail="Insufficient role")


async def _upsert_user_default_tenant(session: AsyncSession, user_id: int, tenant_id: Optional[int]):
    # atomic upsert (requires unique index/constraint on user_settings.user_id)
    await session.execute(
        text(
            """
            INSERT INTO user_settings (user_id, default_tenant_id, created_at, updated_at)
            VALUES (:uid, :tid, now(), now())
            ON CONFLICT (user_id) DO UPDATE
            SET default_tenant_id = EXCLUDED.default_tenant_id,
                updated_at = now()
            """
        ),
        {"uid": int(user_id), "tid": tenant_id},
    )
    await session.commit()

# -------------------------
# Schemas
# -------------------------
class TenantCreateIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=128)
    slug: Optional[str] = Field(None, min_length=2, max_length=128)
    set_as_default: Optional[bool] = False  # untuk actor sendiri

class TenantOut(BaseModel):
    id: int
    name: str
    slug: str
    created_at: datetime

class MemberOut(BaseModel):
    user_id: int
    email: str
    name: str
    role: str
    last_login_at: Optional[datetime] = None

class AddMemberIn(BaseModel):
    user_id: int
    role: str = Field(..., description="owner|admin|manager|analyst|viewer")

class PatchMemberIn(BaseModel):
    role: Optional[str] = Field(None, description="owner|admin|manager|analyst|viewer")


async def _upsert_member_and_get(
    session: AsyncSession,
    tenant_id: int,
    payload: AddMemberIn,
) -> MemberOut:
    role = payload.role.strip().lower()
    if role not in ALLOWED_ROLES:
        raise HTTPException(status_code=400, detail="Invalid role")

    exist = (await session.execute(
        text(
            """
            SELECT 1 FROM tenant_memberships
            WHERE tenant_id=:tid AND user_id=:uid
            """
        ),
        {"tid": int(tenant_id), "uid": int(payload.user_id)}
    )).first()

    if exist:
        await session.execute(
            text(
                """
                UPDATE tenant_memberships
                SET role=:role
                WHERE tenant_id=:tid AND user_id=:uid
                """
            ),
            {"role": role, "tid": int(tenant_id), "uid": int(payload.user_id)}
        )
    else:
        await session.execute(
            text(
                """
                INSERT INTO tenant_memberships (tenant_id, user_id, role, created_at)
                VALUES (:tid, :uid, :role, now())
                """
            ),
            {"tid": int(tenant_id), "uid": int(payload.user_id), "role": role}
        )

    row = (await session.execute(
        text(
            """
            SELECT u.id as user_id, u.email, u.name, tm.role, u.last_login_at
            FROM tenant_memberships tm
            JOIN users u ON u.id = tm.user_id
            WHERE tm.tenant_id=:tid AND tm.user_id=:uid
            """
        ),
        {"tid": int(tenant_id), "uid": int(payload.user_id)}
    )).mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="User or membership not found")
    return MemberOut(**dict(row))

# -------------------------
# Endpoints
# -------------------------
@router.get("", response_model=Dict[str, Any])
async def list_tenants(
    q: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=2000),
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    size = min(size, 1000)  # hard-cap di sisi server biar tidak kebablasan
    base_sql = """
        SELECT t.id, t.name, t.slug, t.uuid,
               (SELECT COUNT(*) FROM tenant_memberships tm WHERE tm.tenant_id = t.id) AS members_count,
               t.created_at
        FROM tenants t
    """
    where = []
    bind: Dict[str, Any] = {}
    if q:
        where.append("(t.name ILIKE :q OR t.slug ILIKE :q)")
        bind["q"] = f"%{q}%"
    if where:
        base_sql += " WHERE " + " AND ".join(where)

    base_sql += " ORDER BY t.created_at DESC, t.slug ASC"
    offset = (page - 1) * size
    base_sql += " LIMIT :lim OFFSET :off"
    bind.update({"lim": size, "off": offset})

    rows = (await session.execute(text(base_sql), bind)).mappings().all()
    count_row = (await session.execute(
        text("SELECT COUNT(*) FROM tenants" + (" WHERE t.name ILIKE :q OR t.slug ILIKE :q" if q else "")),
        {"q": f"%{q}%"} if q else {}
    )).first()
    total = int(count_row[0]) if count_row else 0

    items = [dict(r) for r in rows]
    return {"items": items, "total": total, "page": page, "size": size}


@router.post("", response_model=TenantOut, status_code=status.HTTP_201_CREATED)
async def create_tenant(
    payload: TenantCreateIn,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    name = payload.name.strip()
    slug = slugify(payload.slug.strip() if payload.slug else payload.name)

    # Unik?
    exists = (await session.execute(
        text("SELECT 1 FROM tenants WHERE slug=:slug OR lower(name)=lower(:name)"),
        {"slug": slug, "name": name}
    )).first()
    if exists:
        raise HTTPException(status_code=409, detail="Tenant name/slug already exists")

    # Insert tenant
    row = (await session.execute(
        text("""
            INSERT INTO tenants (name, slug, uuid, created_at)
            VALUES (:name, :slug, :uuid, now())
            RETURNING id, name, slug, uuid, created_at
        """),
        {"name": name, "slug": slug, "uuid": str(uuid.uuid4())}
    )).mappings().first()
    if not row:
        raise HTTPException(status_code=500, detail="Failed to create tenant")

    tid = int(row["id"])

    # Creator -> owner
    await session.execute(
        text("""
            INSERT INTO tenant_memberships (tenant_id, user_id, role, created_at)
            VALUES (:tid, :uid, 'owner', now())
        """),
        {"tid": tid, "uid": int(user.id)}
    )

    if payload.set_as_default:
        await _upsert_user_default_tenant(session, int(user.id), tid)
    else:
        await session.commit()

    return TenantOut(**dict(row))


@router.get("/{tenant_id}/members", response_model=List[MemberOut])
async def list_members(
    tenant_id: int,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # Pastikan actor adalah member
    mem = (await session.execute(
        text("SELECT role FROM tenant_memberships WHERE tenant_id=:tid AND user_id=:uid"),
        {"tid": int(tenant_id), "uid": int(user.id)}
    )).first()
    if not mem:
        raise HTTPException(status_code=403, detail="Not a member of this tenant")

    rows = (await session.execute(
        text("""
            SELECT u.id as user_id, u.email, u.name, tm.role, u.last_login_at
            FROM tenant_memberships tm
            JOIN users u ON u.id = tm.user_id
            WHERE tm.tenant_id = :tid
            ORDER BY CASE tm.role
                     WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 WHEN 'manager' THEN 3
                     WHEN 'analyst' THEN 4 WHEN 'viewer' THEN 5 ELSE 9 END,
                     u.email ASC
        """),
        {"tid": int(tenant_id)}
    )).mappings().all()
    return [MemberOut(**dict(r)) for r in rows]


@router.post("/{tenant_id}/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
async def add_member(
    tenant_id: int,
    payload: AddMemberIn,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    await _require_admin_of(session, int(tenant_id), int(user.id))
    out = await _upsert_member_and_get(session=session, tenant_id=int(tenant_id), payload=payload)
    await session.commit()
    return out


@router.post("/members", response_model=MemberOut, status_code=status.HTTP_201_CREATED)
async def add_member_active_tenant(
    payload: AddMemberIn,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
    tenant=Depends(get_active_tenant),
):
    tenant_id = tenant.get("id") if isinstance(tenant, dict) else getattr(tenant, "id", None)
    if tenant_id is None:
        raise HTTPException(status_code=400, detail="Tenant not resolved")

    await _require_admin_of(session, int(tenant_id), int(user.id))
    out = await _upsert_member_and_get(session=session, tenant_id=int(tenant_id), payload=payload)
    await session.commit()
    return out


@router.patch("/{tenant_id}/members/{user_id}", response_model=MemberOut)
async def patch_member(
    tenant_id: int,
    user_id: int,
    payload: PatchMemberIn,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    await _require_admin_of(session, int(tenant_id), int(user.id))

    if payload.role is not None:
        role = payload.role.strip().lower()
        if role not in ALLOWED_ROLES:
            raise HTTPException(status_code=400, detail="Invalid role")
        await session.execute(
            text("""
                UPDATE tenant_memberships
                SET role=:role
                WHERE tenant_id=:tid AND user_id=:uid
            """),
            {"role": role, "tid": int(tenant_id), "uid": int(user_id)}
        )

    row = (await session.execute(
        text("""
            SELECT u.id as user_id, u.email, u.name, tm.role, u.last_login_at
            FROM tenant_memberships tm
            JOIN users u ON u.id = tm.user_id
            WHERE tm.tenant_id=:tid AND tm.user_id=:uid
        """),
        {"tid": int(tenant_id), "uid": int(user_id)}
    )).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Membership not found")
    await session.commit()
    return MemberOut(**dict(row))


@router.delete("/{tenant_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    tenant_id: int,
    user_id: int,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    await _require_admin_of(session, int(tenant_id), int(user.id))

    await session.execute(
        text("""
            DELETE FROM tenant_memberships
            WHERE tenant_id=:tid AND user_id=:uid
        """),
        {"tid": int(tenant_id), "uid": int(user_id)}
    )
    await session.commit()
    return None

@router.get("/memberships")
async def memberships_by_user(
    user_id: int = Query(..., ge=1),
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    rows = (await session.execute(
        text("""
          SELECT tm.tenant_id,
                 t.name AS tenant_name,
                 t.slug AS tenant_slug,
                 t.uuid AS tenant_uuid,
                 tm.role
          FROM tenant_memberships tm
          JOIN tenants t ON t.id = tm.tenant_id
          WHERE tm.user_id = :uid
          ORDER BY t.name ASC
        """),
        {"uid": int(user_id)}
    )).mappings().all()
    return {"items": [dict(r) for r in rows]}


@router.post("/{tenant_id}/set-default/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def set_default_for_user(
    tenant_id: int,
    user_id: int,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # Hanya owner/admin yang boleh set default tenant untuk user lain
    await _require_admin_of(session, int(tenant_id), int(user.id))

    # pastikan target user memang member tenant tersebut
    mem = (await session.execute(
        text("""
            SELECT 1 FROM tenant_memberships
            WHERE tenant_id=:tid AND user_id=:uid
        """),
        {"tid": int(tenant_id), "uid": int(user_id)}
    )).first()
    if not mem:
        raise HTTPException(status_code=400, detail="Target user is not a member of this tenant")

    await _upsert_user_default_tenant(session, int(user_id), int(tenant_id))
    return None


@router.post("/{tenant_id}/set-default/me", status_code=status.HTTP_204_NO_CONTENT)
async def set_default_for_me(
    tenant_id: int,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    # Self-service endpoint: no user_id in URL, but still strict membership check.
    mem = (
        await session.execute(
            text(
                """
                SELECT 1 FROM tenant_memberships
                WHERE tenant_id=:tid AND user_id=:uid
                LIMIT 1
                """
            ),
            {"tid": int(tenant_id), "uid": int(user.id)},
        )
    ).first()

    if not mem:
        raise HTTPException(status_code=403, detail="You are not a member of this tenant")

    await _upsert_user_default_tenant(session, int(user.id), int(tenant_id))
    return None


@router.post("/by-uuid/{tenant_uuid}/set-default/me", status_code=status.HTTP_204_NO_CONTENT)
async def set_default_for_me_by_uuid(
    tenant_uuid: str,
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    try:
        normalized_uuid = str(uuid.UUID(str(tenant_uuid)))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid tenant UUID")

    row = (
        await session.execute(
            text(
                """
                SELECT t.id
                FROM tenants t
                JOIN tenant_memberships tm ON tm.tenant_id = t.id
                WHERE t.uuid = :tuuid AND tm.user_id = :uid
                LIMIT 1
                """
            ),
            {"tuuid": normalized_uuid, "uid": int(user.id)},
        )
    ).first()

    if not row:
        raise HTTPException(status_code=403, detail="You are not a member of this tenant")

    await _upsert_user_default_tenant(session, int(user.id), int(row[0]))
    return None
