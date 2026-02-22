# backend/app/routes/report_trend.py


from datetime import date, datetime
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import and_, cast, func, select, String
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models_report import Report  # sesuaikan import model-mu
from app.deps.tenant import get_active_tenant  # gunakan get_active_tenant

router = APIRouter(prefix="/reports", tags=["reports"])

# ==== Schemas ====
class TrendPoint(BaseModel):
    date: date
    count: int

class TrendPointGrouped(BaseModel):
    date: date
    category: str
    count: int

# ==== Helpers ====
def _like(val: Optional[str]) -> Optional[str]:
    return f"%{val.strip()}%" if val else None

# ==== Endpoint ====
@router.get("/trend")
async def get_reports_trend(
    start: Optional[date] = None,
    end: Optional[date] = None,
    client: Optional[str] = None,
    category: Optional[List[str]] = Query(None),
    severity: Optional[str] = None,
    action: Optional[str] = None,          # maps to action_primary
    status: Optional[str] = None,          # sent_status / rep_status (lihat catatan)
    provider: Optional[str] = None,
    q: Optional[str] = None,
    group_by: Optional[str] = Query("category", description="Group by field: 'category' or 'none'"),
    tenant: dict = Depends(get_active_tenant),
    session: AsyncSession = Depends(get_async_session),
):
    """
    - Jika group_by=category -> kembalikan bentuk 'long': [{date, category, count}]
    - Jika group_by=none     -> kembalikan [{date, count}] (kompatibel lama)
    """

    import traceback
    try:
        # ===== Build filters =====
        cond = [Report.tenant_id == tenant["id"]]

        if start:
            cond.append(func.date(Report.reported_at) >= start)
        if end:
            cond.append(func.date(Report.reported_at) <= end)

        if client:
            cond.append(Report.client == client)

        if category:
            # compare sebagai text agar aman terhadap enum
            cond.append(cast(Report.category, String).in_([c.strip() for c in category if c]))

        if severity:
            cond.append(cast(Report.severity, String) == severity)

        if action:
            cond.append(cast(Report.action_primary, String) == action)

        if status:
            # Pilih salah satu jika kamu pakai 'sent_status' sebagai "Status" di UI
            cond.append(Report.sent_status == status)
            # atau jika yang dimaksud status job reputasi:
            # cond.append(cast(Report.rep_status, String) == status)

        if provider:
            cond.append(Report.provider.ilike(_like(provider)))

        if q:
            like = _like(q)
            cond.append(
                and_(
                    # cari di beberapa kolom ringan saja
                    # (tambahkan kolom lain sesuai kebutuhan)
                    func.concat_ws(
                        " ",
                        Report.ip,
                        Report.malware_name,
                        Report.file_name,
                        Report.url,
                        Report.comment,
                    ).ilike(like)
                )
            )

        # ===== Query =====
        dcol = func.date(Report.reported_at).label("date")

        # Always return grouped by category if group_by is not exactly 'none'
        if group_by and group_by.lower() == "none":
            stmt = (
                select(dcol, func.count().label("count"))
                .where(and_(*cond))
                .group_by(dcol)
                .order_by(dcol.asc())
            )
            rows = (await session.execute(stmt)).all()
            return [TrendPoint(date=r[0], count=r[1]) for r in rows]
        else:
            stmt = (
                select(
                    dcol,
                    func.coalesce(cast(Report.category, String), 'Uncategorized').label("category"),
                    func.count().label("count"),
                )
                .where(and_(*cond))
                .group_by(dcol, Report.category)
                .order_by(dcol.asc(), Report.category.asc())
            )
        rows = (await session.execute(stmt)).all()
        return [TrendPointGrouped(date=r[0], category=r[1], count=r[2]) for r in rows if r[0] is not None]
    except Exception as e:
        print("[ERROR] /reports/trend exception:", e)
        traceback.print_exc()
        from fastapi import Response
        return Response(f"Internal Server Error: {e}\n{traceback.format_exc()}", status_code=500, media_type="text/plain")
