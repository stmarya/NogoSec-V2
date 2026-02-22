# backend/app/notifications_api.py

from typing import List, Optional
from fastapi import APIRouter, Query
from sqlalchemy import text
from app.database import async_session

router = APIRouter(prefix="/notifications", tags=["notifications"])

@router.get("")
async def list_notifications(
    seen: Optional[bool] = Query(None),
    limit: int = Query(20, ge=1, le=200),
):
    where = []
    if seen is True:
        where.append("seen_at IS NOT NULL")
    elif seen is False:
        where.append("seen_at IS NULL")
    sql = f"""
      SELECT id, asset_id, level, title, message, open_count, critical, high,
             kev, patch_avail, priority, created_at
      FROM notifications
      {"WHERE " + " AND ".join(where) if where else ""}
      ORDER BY created_at DESC
      LIMIT :limit
    """
    async with async_session() as s:
        rows = (await s.execute(text(sql), {"limit": limit})).mappings().all()
    return {"items": rows}

@router.post("/seen")
async def mark_seen(ids: List[int]):
    if not ids:
        return {"updated": 0}
    async with async_session() as s:
        res = await s.execute(
            text("UPDATE notifications SET seen_at = now() WHERE id = ANY(:ids) AND seen_at IS NULL"),
            {"ids": ids},
        )
        await s.commit()
        return {"updated": res.rowcount or 0}
