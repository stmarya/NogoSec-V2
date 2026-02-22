# app/routes/reports.py — FULL FINAL (GENERAL scope + enum-safe)



from fastapi import APIRouter, Depends, Query
from typing import Optional, Dict, Any, List, Tuple
from datetime import datetime, timedelta, date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.tenant import get_active_tenant

router = APIRouter(prefix="/reports", tags=["reports"])

# --------------------------- helpers ---------------------------

def _parse_iso_date(s: Optional[str]) -> Optional[date]:
    if not s:
        return None
    try:
        # Terima "YYYY-MM-DD" atau full ISO
        return datetime.fromisoformat(s).date()
    except Exception:
        try:
            return datetime.strptime(s, "%Y-%m-%d").date()
        except Exception:
            return None

def _time_range(start: Optional[str], end: Optional[str]) -> Tuple[Optional[datetime], Optional[datetime]]:
    """
    Jika dua-duanya None → (None, None) (tanpa filter tanggal).
    Kalau salah satu ada → window harian [start, end+1d).
    """
    ds = _parse_iso_date(start)
    de = _parse_iso_date(end)

    if ds is None and de is None:
        return None, None

    if de is None:
        de = date.today()
    if ds is None:
        ds = de - timedelta(days=90)

    start_dt = datetime.combine(ds, datetime.min.time())
    end_dt = datetime.combine(de, datetime.min.time()) + timedelta(days=1)
    return start_dt, end_dt

def _first_str(x) -> Optional[str]:
    if x is None:
        return None
    if isinstance(x, (list, tuple, set)):
        for v in x:
            vs = str(v or "").strip()
            if vs:
                return vs
        return None
    vs = str(x or "").strip()
    return vs or None

def _filters(
    params: Dict[str, Any],
    tenant_id: Optional[int],
    scope: str,
) -> tuple[str, Dict[str, Any]]:
    """
    scope:
      - 'global' (default)      → tanpa filter tenant
      - 'tenant-only'           → filter tenant_id
    """
    where = ["1=1"]
    bind: Dict[str, Any] = {}

    # waktu
    if params.get("start") is not None and params.get("end") is not None:
        where.append("reported_at >= :start AND reported_at < :end")
        bind["start"] = params["start"]
        bind["end"] = params["end"]

    # tenant (opsional)
    if scope != "global" and tenant_id:
        where.append("tenant_id = :tenant_id")
        bind["tenant_id"] = int(tenant_id)

    # exact filters
    def eq(col: str, key: str):
        v = _first_str(params.get(key))
        if v:
            where.append(f"{col} = :{key}")
            bind[key] = v

    eq("client", "client")
    eq("category::text", "category")
    eq("severity::text", "severity")
    eq("action_primary::text", "action")
    eq("status_raw", "status")
    eq("provider", "provider")

    q = _first_str(params.get("q"))
    if q:
        where.append("("
            "client ILIKE :q OR "
            "ip ILIKE :q OR url ILIKE :q OR hash_file ILIKE :q OR "
            "file_name ILIKE :q OR malware_name ILIKE :q OR "
            "comment ILIKE :q OR log_details ILIKE :q"
        ")")
        bind["q"] = f"%{q}%"

    return " AND ".join(where), bind

# --------------------------- GET /reports/kpis ---------------------------

@router.get("/kpis")
async def get_kpis(
    start: Optional[str] = None,
    end: Optional[str] = None,
    client: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    action: Optional[str] = None,
    status: Optional[str] = None,
    provider: Optional[str] = None,
    q: Optional[str] = None,
    scope: str = Query("global", pattern="^(global|tenant-only)$"),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    s, e = _time_range(start, end)
    where, bind = _filters(
        {
            "start": s, "end": e, "client": client, "category": category,
            "severity": severity, "action": action, "status": status,
            "provider": provider, "q": q,
        },
        tenant_id=(tenant or {}).get("id"),
        scope=scope,
    )

    # total
    total_sql = text(f"SELECT COUNT(*)::int AS c FROM report WHERE {where}")
    total = (await db.execute(total_sql, bind)).scalar() or 0

    # pending reputation (rep_status queued/running)
    pending_sql = text(
        f"SELECT COUNT(*)::int FROM report WHERE {where} AND COALESCE(rep_status::text, '') IN ('queued','running')"
    )
    pending = (await db.execute(pending_sql, bind)).scalar() or 0

    # notifikasi (sent / failed) — berdasarkan requested_at pada outbox
    # gunakan window waktu yang sama bila ada filter tanggal
    sent = 0
    failed = 0
    base_outbox_where = where.replace("reported_at", "no.requested_at")
    sent_sql = text(
        f"SELECT COUNT(*)::int FROM notification_outbox no JOIN report r ON r.id=no.report_id "
        f"WHERE {base_outbox_where} AND no.status::text='sent'"
    )
    failed_sql = text(
        f"SELECT COUNT(*)::int FROM notification_outbox no JOIN report r ON r.id=no.report_id "
        f"WHERE {base_outbox_where} AND no.status::text='failed'"
    )
    sent = (await db.execute(sent_sql, bind)).scalar() or 0
    failed = (await db.execute(failed_sql, bind)).scalar() or 0

    # opsional: ringkasan severity & action (dipakai kalau mau)
    sev_sql = text(
        f"""
        SELECT COALESCE(severity::text, 'unknown') AS name, COUNT(*)::int AS value
        FROM report WHERE {where}
        GROUP BY 1
        ORDER BY CASE
          WHEN COALESCE(severity::text, 'unknown')='critical' THEN 1
          WHEN COALESCE(severity::text, 'unknown')='high'     THEN 2
          WHEN COALESCE(severity::text, 'unknown')='medium'   THEN 3
          WHEN COALESCE(severity::text, 'unknown')='low'      THEN 4
          ELSE 5 END
        """
    )
    act_sql = text(
        f"""
        SELECT COALESCE(action_primary::text, 'other') AS name, COUNT(*)::int AS value
        FROM report WHERE {where}
        GROUP BY 1
        ORDER BY CASE
          WHEN COALESCE(action_primary::text, 'other')='blocked'     THEN 1
          WHEN COALESCE(action_primary::text, 'other')='allowed'     THEN 2
          WHEN COALESCE(action_primary::text, 'other')='quarantined' THEN 3
          WHEN COALESCE(action_primary::text, 'other')='notified'    THEN 4
          ELSE 5 END
        """
    )
    sev_rows = (await db.execute(sev_sql, bind)).all()
    act_rows = (await db.execute(act_sql, bind)).all()

    return {
        "total": int(total),
        "pending": int(pending),
        "sent_today": int(sent),
        "failed_sends": int(failed),
        "bySeverity": [{"name": r.name, "value": int(r.value)} for r in sev_rows],
        "byAction": [{"name": r.name, "value": int(r.value)} for r in act_rows],
    }

# --------------------------- GET /reports/trend ---------------------------

@router.get("/trend")
async def get_trend(
    start: Optional[str] = None,
    end: Optional[str] = None,
    client: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    action: Optional[str] = None,
    status: Optional[str] = None,
    provider: Optional[str] = None,
    q: Optional[str] = None,
    bucket: str = Query("day", pattern="^(hour|day|week|month)$"),
    group_by: str = Query("category", pattern="^(category|count)$"),
    scope: str = Query("global", pattern="^(global|tenant-only)$"),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    s, e = _time_range(start, end)
    where, bind = _filters(
        {
            "start": s, "end": e, "client": client, "category": category,
            "severity": severity, "action": action, "status": status,
            "provider": provider, "q": q,
        },
        tenant_id=(tenant or {}).get("id"),
        scope=scope,
    )

    bucket_sql = {
        "hour": "date_trunc('hour', reported_at)",
        "day":  "date_trunc('day',  reported_at)",
        "week": "date_trunc('week', reported_at)",
        "month":"date_trunc('month',reported_at)",
    }[bucket]

    if group_by == "count":
        sql = text(
            f"""
            SELECT {bucket_sql} AS d, COUNT(*)::int AS c
            FROM report
            WHERE reported_at IS NOT NULL AND {where}
            GROUP BY 1
            ORDER BY 1
            """
        )
        rows = (await db.execute(sql, bind)).all()
        return {"data": [{"date": r.d.isoformat(), "count": int(r.c)} for r in rows]}

    # default: by category (dipivot di FE)
    sql = text(
        f"""
        SELECT {bucket_sql} AS d, COALESCE(category::text,'other') AS cat, COUNT(*)::int AS c
        FROM report
        WHERE reported_at IS NOT NULL AND {where}
        GROUP BY 1,2
        ORDER BY 1
        """
    )
    rows = (await db.execute(sql, bind)).all()
    return {
        "data": [{"date": r.d.isoformat(), "category": r.cat, "value": int(r.c)} for r in rows]
    }

# ---------------------- GET /reports/severity-dist -----------------------

@router.get("/severity-dist")
async def severity_dist(
    start: Optional[str] = None,
    end: Optional[str] = None,
    client: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    action: Optional[str] = None,
    status: Optional[str] = None,
    provider: Optional[str] = None,
    q: Optional[str] = None,
    scope: str = Query("global", pattern="^(global|tenant-only)$"),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    s, e = _time_range(start, end)
    where, bind = _filters(
        {
            "start": s, "end": e, "client": client, "category": category,
            "severity": severity, "action": action, "status": status,
            "provider": provider, "q": q,
        },
        tenant_id=(tenant or {}).get("id"),
        scope=scope,
    )
    sql = text(
        f"""
        SELECT COALESCE(severity::text, 'unknown') AS name, COUNT(*)::int AS value
        FROM report
        WHERE {where}
        GROUP BY 1
        ORDER BY CASE
          WHEN COALESCE(severity::text, 'unknown')='critical' THEN 1
          WHEN COALESCE(severity::text, 'unknown')='high'     THEN 2
          WHEN COALESCE(severity::text, 'unknown')='medium'   THEN 3
          WHEN COALESCE(severity::text, 'unknown')='low'      THEN 4
          ELSE 5 END
        """
    )
    rows = (await db.execute(sql, bind)).all()
    return {"data": [{"name": r.name, "value": int(r.value)} for r in rows]}

# ---------------------- GET /reports/actions-dist ------------------------

@router.get("/actions-dist")
async def actions_dist(
    start: Optional[str] = None,
    end: Optional[str] = None,
    client: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    action: Optional[str] = None,
    status: Optional[str] = None,
    provider: Optional[str] = None,
    q: Optional[str] = None,
    scope: str = Query("global", pattern="^(global|tenant-only)$"),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    s, e = _time_range(start, end)
    where, bind = _filters(
        {
            "start": s, "end": e, "client": client, "category": category,
            "severity": severity, "action": action, "status": status,
            "provider": provider, "q": q,
        },
        tenant_id=(tenant or {}).get("id"),
        scope=scope,
    )
    sql = text(
        f"""
        SELECT COALESCE(action_primary::text, 'other') AS name, COUNT(*)::int AS value
        FROM report
        WHERE {where}
        GROUP BY 1
        ORDER BY CASE
          WHEN COALESCE(action_primary::text, 'other')='blocked'     THEN 1
          WHEN COALESCE(action_primary::text, 'other')='allowed'     THEN 2
          WHEN COALESCE(action_primary::text, 'other')='quarantined' THEN 3
          WHEN COALESCE(action_primary::text, 'other')='notified'    THEN 4
          ELSE 5 END
        """
    )
    rows = (await db.execute(sql, bind)).all()
    return {"data": [{"name": r.name, "value": int(r.value)} for r in rows]}

# --------------------------- GET /reports/list ---------------------------

@router.get("/list")
async def list_reports(
    start: Optional[str] = None,
    end: Optional[str] = None,
    client: Optional[str] = None,
    category: Optional[str] = None,
    severity: Optional[str] = None,
    action: Optional[str] = None,
    status: Optional[str] = None,
    provider: Optional[str] = None,
    q: Optional[str] = None,
    page: int = 1,
    size: int = 20,
    sort: str = "-reportDate",
    scope: str = Query("global", pattern="^(global|tenant-only)$"),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    size = max(1, min(200, size))
    page = max(1, page)

    s, e = _time_range(start, end)
    where, bind = _filters(
        {
            "start": s, "end": e, "client": client, "category": category,
            "severity": severity, "action": action, "status": status,
            "provider": provider, "q": q,
        },
        tenant_id=(tenant or {}).get("id"),
        scope=scope,
    )

    sort_map = {
        "reportDate": "reported_at",
        "client": "client",
        "category": "category",
        "severity": "severity",
        "action": "action_primary",
        "status": "status_raw",
        "provider": "provider",
        "country": "country",
    }
    desc = sort.startswith("-")
    key = sort.lstrip("-")
    col = sort_map.get(key, "reported_at")
    order_clause = f"{col} {'DESC' if desc else 'ASC'}"

    offset = (page - 1) * size

    total = (await db.execute(text(f"SELECT COUNT(*)::int AS c FROM report WHERE {where}"), bind)).scalar() or 0

    sql = text(
        f"""
        SELECT
          id::text,
          reported_at,
          client,
          COALESCE(category::text, 'other')  AS category,
          COALESCE(severity::text, NULL)     AS severity,
          COALESCE(action_primary::text, NULL) AS action,
          status_raw AS status,
          provider,
          country,
          ip,
          url,
          hash_file
        FROM report
        WHERE {where}
        ORDER BY {order_clause}
        LIMIT :limit OFFSET :offset
        """
    )
    bind_with_page = dict(bind)
    bind_with_page.update({"limit": size, "offset": offset})

    rows = (await db.execute(sql, bind_with_page)).all()
    items: List[Dict[str, Any]] = []
    for r in rows:
        items.append({
            "id": r[0],
            "reportDate": r[1].isoformat() if r[1] else None,
            "client": r[2],
            "category": r[3],
            "severity": (r[4] or "").upper() if r[4] else None,
            "action": (r[5] or "").upper() if r[5] else None,
            "status": r[6],
            "provider": r[7],
            "country": r[8],
            "ip": r[9],
            "url": r[10],
            "hash": r[11],
        })

    return {"items": items, "total": int(total)}
