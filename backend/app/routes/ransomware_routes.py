# app/routes/ransomware_routes.py


from datetime import date
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_user
from app.integrations.ransomware_live_client import (
    RansomwareLiveClient,
    get_ransomware_client,
)
from app.services.ransomware_sync import sync_recent_victims, sync_stats_daily

router = APIRouter(
    prefix="/api/ransomware",
    tags=["ransomware"],
)

# -------------------
# SYNC ENDPOINTS
# -------------------

@router.post("/sync/recent")
async def api_sync_recent_victims(
    order: str = Query(
        "discovered",
        pattern="^(discovered|published)$",
        description="Urutan victims di upstream API",
    ),
    lookback_days: Optional[int] = Query(
        None,
        ge=1,
        le=3650,
        description="Opsional: filter discovered_at >= now - lookback_days (UTC).",
    ),
    limit: Optional[int] = Query(
        None,
        ge=1,
        le=5000,
        description="Opsional: batasi jumlah victims yang diproses setelah filter.",
    ),
    session: AsyncSession = Depends(get_async_session),
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    result = await sync_recent_victims(
        session=session,
        client=client,
        order=order,
        lookback_days=lookback_days,
        limit=limit,
    )
    return {"status": "ok", "order": order, **result}


@router.post("/sync/stats")
async def api_sync_stats(
    session: AsyncSession = Depends(get_async_session),
    client: RansomwareLiveClient = Depends(get_ransomware_client),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    result = await sync_stats_daily(session=session, client=client)
    return {"status": "ok", **result}


# -------------------
# READ: STATS LATEST
# -------------------

@router.get("/stats/latest")
async def api_get_latest_stats(
    session: AsyncSession = Depends(get_async_session),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    stmt = text(
        """
        SELECT
            as_of_date,
            victims_total,
            groups_total,
            press_total,
            last_update,
            raw,
            created_at
        FROM ransomware_stats_daily
        ORDER BY as_of_date DESC
        LIMIT 1
        """
    )

    result = await session.execute(stmt)
    row = result.mappings().first()

    if not row:
        raise HTTPException(status_code=404, detail="No stats snapshot found")

    def _iso(v):
        return v.isoformat() if v is not None else None

    return {
        "as_of_date": _iso(row["as_of_date"]),
        "victims_total": row["victims_total"],
        "groups_total": row["groups_total"],
        "press_total": row["press_total"],
        "last_update": _iso(row["last_update"]),
        "created_at": _iso(row["created_at"]),
        "raw": row["raw"],
    }


# -------------------
# READ: VICTIMS LIST
# -------------------

def _parse_date(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        return date.fromisoformat(s)
    except Exception:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid date format: {s}. Use YYYY-MM-DD.",
        )


@router.get("/victims")
async def api_list_victims(
    group: Optional[str] = Query(None, description="Filter by group_name"),
    country: Optional[str] = Query(None, description="Filter by country (ISO2)"),
    activity: Optional[str] = Query(None, description="Filter by sector/activity"),
    search: Optional[str] = Query(
        None,
        description="Search victim_name / website / description (ILIKE)",
    ),
    start: Optional[str] = Query(None, description="Alias for discovered_from (YYYY-MM-DD)"),
    end: Optional[str] = Query(None, description="Alias for discovered_to (YYYY-MM-DD)"),
    discovered_from: Optional[str] = Query(None, include_in_schema=False),
    discovered_to: Optional[str] = Query(None, include_in_schema=False),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    session: AsyncSession = Depends(get_async_session),
    user: Any = Depends(get_current_user),
) -> Dict[str, Any]:
    eff_from = _parse_date(start) or _parse_date(discovered_from)
    eff_to = _parse_date(end) or _parse_date(discovered_to)

    where_clauses = ["1=1"]
    params: Dict[str, Any] = {}

    if group:
        where_clauses.append("group_name = :group_name")
        params["group_name"] = group

    if country:
        where_clauses.append("country = :country")
        params["country"] = country

    if activity:
        where_clauses.append("activity = :activity")
        params["activity"] = activity

    if search:
        where_clauses.append(
            "("
            "victim_name ILIKE :search OR "
            "website ILIKE :search OR "
            "description ILIKE :search"
            ")"
        )
        params["search"] = f"%{search}%"

    if eff_from:
        where_clauses.append("discovered_at::date >= :discovered_from")
        params["discovered_from"] = eff_from
    if eff_to:
        where_clauses.append("discovered_at::date <= :discovered_to")
        params["discovered_to"] = eff_to

    where_sql = " AND ".join(where_clauses)

    data_stmt = text(
        f"""
        SELECT
            id,
            victim_id,
            group_name,
            victim_name,
            website,
            activity,
            country,
            discovered_at,
            attacked_at,
            source_url,
            snapshot_date,
            post_title,
            description,
            infostealer,
            screenshot_url,
            post_url,
            created_at,
            updated_at
        FROM ransomware_victims
        WHERE {where_sql}
        ORDER BY discovered_at DESC NULLS LAST, id DESC
        LIMIT :limit OFFSET :offset
        """
    )

    count_stmt = text(
        f"""
        SELECT COUNT(*) AS total
        FROM ransomware_victims
        WHERE {where_sql}
        """
    )

    params_data = dict(params)
    params_data["limit"] = limit
    params_data["offset"] = offset

    data_result = await session.execute(data_stmt, params_data)
    rows = data_result.mappings().all()

    count_result = await session.execute(count_stmt, params)
    total = count_result.scalar_one()

    def _iso(v):
        return v.isoformat() if v is not None else None

    items: List[Dict[str, Any]] = []
    for r in rows:
        items.append(
            {
                "id": r["id"],
                "victim_id": r["victim_id"],
                "group_name": r["group_name"],
                "victim_name": r["victim_name"],
                "website": r["website"],
                "activity": r["activity"],
                "country": r["country"],
                "discovered_at": _iso(r["discovered_at"]),
                "attacked_at": _iso(r["attacked_at"]),
                "source_url": r["source_url"],
                "snapshot_date": _iso(r["snapshot_date"]),
                "post_title": r["post_title"],
                "description": r["description"],
                "infostealer": r["infostealer"],
                "screenshot_url": r["screenshot_url"],
                "post_url": r["post_url"],
                "created_at": _iso(r["created_at"]),
                "updated_at": _iso(r["updated_at"]),
            }
        )

    return {"items": items, "total": int(total), "limit": limit, "offset": offset}
