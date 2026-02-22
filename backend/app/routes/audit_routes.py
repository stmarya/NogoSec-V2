# backend/app/routes/audit_routes.py


from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.auth import dep_current_admin

router = APIRouter(prefix="/audit", tags=["Audit"])

def _row_to_dict(r) -> Dict[str, Any]:
    d = dict(r)
    ca = d.get("created_at")
    if ca is not None:
        try:
            d["created_at"] = ca.isoformat()
        except Exception:
            pass
    return d

@router.get("/me")
async def my_audit(
    limit: int = Query(20, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_db),
    user=Depends(get_current_user),
):
    """
    Ambil event audit milik user saat ini. Urut terbaru.
    Memakai index (actor_user_id, created_at DESC).
    """
    rows = (
        await session.execute(
            text(
                """
                SELECT id, event_type, tenant_id, ip, user_agent, details, created_at
                FROM audit_events
                WHERE actor_user_id = :uid
                ORDER BY created_at DESC
                LIMIT :lim OFFSET :off
                """
            ),
            {"uid": int(user.id), "lim": int(limit), "off": int(offset)},
        )
    ).mappings().all()

    # (Opsional) total cepat tanpa filter lain — skip agar hemat; FE kita belum butuh total
    return {
        "items": [_row_to_dict(r) for r in rows],
        "limit": limit,
        "offset": offset,
    }

@router.get("/search")
async def audit_search(
    user_id: Optional[int] = Query(None, description="Filter by actor_user_id"),
    tenant_id: Optional[int] = Query(None, description="Filter by tenant_id"),
    event_type: Optional[str] = Query(None, description="Exact match event_type"),
    event_like: Optional[str] = Query(None, description="Partial match (ILIKE) on event_type"),
    since: Optional[str] = Query(None, description="ISO datetime lower bound (created_at >= since)"),
    until: Optional[str] = Query(None, description="ISO datetime upper bound (created_at <= until)"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_db),
    _: object = Depends(dep_current_admin),
):
    """
    Pencarian audit untuk admin:
    - Filter: user_id, tenant_id, event_type (exact) atau event_like (ILIKE), window waktu (since/until).
    - Urut terbaru, paginated.
    """
    conds: List[str] = ["1=1"]
    bind: Dict[str, Any] = {"lim": int(limit), "off": int(offset)}

    if user_id is not None:
        conds.append("actor_user_id = :uid")
        bind["uid"] = int(user_id)

    if tenant_id is not None:
        conds.append("tenant_id = :tid")
        bind["tid"] = int(tenant_id)

    if event_type:
        conds.append("event_type = :ev")
        bind["ev"] = str(event_type)

    if event_like and not event_type:
        conds.append("event_type ILIKE :ev_like")
        bind["ev_like"] = f"%{event_like}%"

    if since:
        conds.append("created_at >= :since")
        bind["since"] = since  # biarkan PG parse ISO/UTC string
    if until:
        conds.append("created_at <= :until")
        bind["until"] = until

    query = f"""
        SELECT id, event_type, actor_user_id, tenant_id, ip, user_agent, details, created_at
        FROM audit_events
        WHERE {' AND '.join(conds)}
        ORDER BY created_at DESC
        LIMIT :lim OFFSET :off
    """
    rows = (await session.execute(text(query), bind)).mappings().all()
    return {
        "items": [_row_to_dict(r) for r in rows],
        "limit": limit,
        "offset": offset,
    }
