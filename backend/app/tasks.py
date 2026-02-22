# backend/app/tasks.py

from fastapi import APIRouter, Query
from sqlalchemy import text
from app.database import async_session
from app.services_refresh import refresh_vulns
from app.notifications import emit_summary_notification

router = APIRouter(prefix="/tasks", tags=["tasks"])

@router.post("/scan-assets")
async def scan_assets(
    limit: int = Query(500, ge=1, le=5000),
    notify: bool = Query(True),
):
    """
    Jalankan refresh untuk seluruh asset (dibatasi 'limit' untuk aman) dan
    buat notifikasi bila ada temuan.
    """
    total = 0
    created_notif = 0
    async with async_session() as s:
        assets = (await s.execute(text("SELECT * FROM assets ORDER BY id DESC LIMIT :limit"), {"limit": limit})).mappings().all()
        for a in assets:
            total += 1
            res = await refresh_vulns(a["id"], s, auto_commit=True)
            if notify:
                ins_id = await emit_summary_notification(s, a, res)
                if ins_id:
                    created_notif += 1
        # auto_commit True sudah commit insert asset_vulns; notifikasi di insert dalam loop
    return {"processed": total, "notifications_created": created_notif}
