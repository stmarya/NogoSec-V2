# backend/app/routes/cve_routes.py

from datetime import datetime, timedelta, date, timezone
from typing import Optional, Dict, Any, List, Tuple

from fastapi import APIRouter, Query, Depends, Body, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select, func, text, bindparam, case
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import DateTime, Date, String, Integer

from app.database import get_async_session
from app.deps.rbac import get_current_user  # For router-level authentication
from app.models import CVEData, CVECPE

router = APIRouter(
    prefix="/api/cves",
    tags=["cves"],
    dependencies=[Depends(get_current_user)]  # ✅ All CVE endpoints require authentication
)

# ✅ LEGACY ALIAS ROUTER (FE fallback): /cves/* -> /api/cves/*
# - Menghindari 404 saat FE masih pakai endpoint lama tanpa /api
# - 307 menjaga HTTP method & body (aman untuk POST /trend/batch)
legacy_router = APIRouter(prefix="/cves", tags=["cves-legacy"])

SEV_KEYS = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"]

# Query optimization constants (replace magic numbers)
DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 100
DEFAULT_RECENT_DAYS = 7
MAX_RECENT_DAYS = 120
DEFAULT_TREND_LIMIT = 10
MAX_TREND_LIMIT = 100


# ---------------------------------------------------------------------
# Helpers (tanggal & zero-fill)
# ---------------------------------------------------------------------
def _safe_parse_date(s: Optional[str]) -> Optional[datetime]:
    """
    Parse input date/datetime dari query:
    - "YYYY-MM-DD" -> naive datetime (00:00:00) dianggap UTC-naive
    - "....Z" / ada offset -> dinormalisasi ke UTC lalu dijadikan UTC-naive
    """
    if not s:
        return None
    try:
        if len(s) == 10:
            # YYYY-MM-DD (naive)
            return datetime.fromisoformat(s)

        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt
    except Exception:
        return None


def _utcnow_naive() -> datetime:
    # UTC "aware" lalu diubah jadi UTC-naive (untuk konsisten dengan kolom DateTime() tanpa timezone)
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _is_not_rejected_status():
    """
    Helper to filter out rejected/withdrawn CVEs using status column.
    Much faster than text matching on description field.
    Returns a SQLAlchemy filter condition.
    """
    from app.models import CVEData
    return CVEData.status == "active"


def _range_or_default(start: Optional[str], end: Optional[str]) -> tuple[datetime, datetime]:
    end_dt = _safe_parse_date(end) or _utcnow_naive()
    start_dt = _safe_parse_date(start) or (end_dt - timedelta(days=30))

    # DoS Protection: Limit range to ~1 year (e.g. 400 days)
    if (end_dt - start_dt).days > 400:
        start_dt = end_dt - timedelta(days=400)

    end_dt = end_dt.replace(hour=23, minute=59, second=59, microsecond=999000)
    return start_dt, end_dt


def _rows_to_series(rows, start: date, end: date):
    cur = start
    out: Dict[str, Dict[str, Any]] = {}
    while cur <= end:
        k = cur.isoformat()
        out[k] = {"date": k, **{s: 0 for s in SEV_KEYS}}
        cur += timedelta(days=1)

    for r in rows:
        d = r["day"].isoformat() if hasattr(r["day"], "isoformat") else str(r["day"])
        sev = (r["severity"] or "UNKNOWN").upper()
        cnt = int(r["count"] or 0)
        if d not in out:
            out[d] = {"date": d, **{s: 0 for s in SEV_KEYS}}
        if sev not in out[d]:
            out[d][sev] = 0
        out[d][sev] += cnt

    return [out[k] for k in sorted(out.keys())]


# ---------------------------------------------------------------------
# Helpers (Tenant & Assets tenant column detection)
# ---------------------------------------------------------------------
def _get_tenant_from_header(request: Request) -> Optional[str]:
    v = request.headers.get("X-Tenant") or request.headers.get("x-tenant")
    v = (v or "").strip()
    return v or None


_ASSETS_TENANT_COL_CACHE: Optional[str] = None


async def _assets_tenant_col(session: AsyncSession) -> Optional[str]:
    """
    Deteksi apakah assets pakai kolom tenant_id atau tenant.
    Cache per-process.
    """
    global _ASSETS_TENANT_COL_CACHE
    if _ASSETS_TENANT_COL_CACHE is not None:
        return _ASSETS_TENANT_COL_CACHE

    q = text(
        """
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema='public'
          AND table_name='assets'
          AND column_name IN ('tenant_id','tenant')
        ORDER BY CASE WHEN column_name='tenant_id' THEN 0 ELSE 1 END
        LIMIT 1
    """
    )
    row = (await session.execute(q)).first()
    _ASSETS_TENANT_COL_CACHE = row[0] if row else None
    return _ASSETS_TENANT_COL_CACHE


async def _tenant_where_sql(session: AsyncSession, scope: str) -> tuple[str, Any, Any]:
    """
    Return: (tenant_where_sql, bind_type, python_value_placeholder)
    - tenant_where_sql contoh: "WHERE a.tenant_id = :tenant"
    - bind_type: Integer/String
    - placeholder value: None (diisi di endpoint)
    """
    if scope != "tenant":
        return "", None, None

    col = await _assets_tenant_col(session)
    if not col:
        raise ValueError("assets table has no tenant/tenant_id column")

    if col == "tenant_id":
        return f"WHERE a.{col} = :tenant", Integer, None
    return f"WHERE a.{col} = :tenant", String, None


def _pairs_cte_sql(scope: str, tenant_where: str) -> str:
    """
    CTE pasangan berdasarkan vendor dari assets. Saat ini hanya vendor.
    """
    if scope == "global":
        return ""
    return f"""
    pairs AS (
      SELECT DISTINCT lower(trim(a.vendor)) AS v
      FROM assets a
      {tenant_where}
    )
    """.strip()


# ---------------------------------------------------------------------
# Helpers (Materialized View switch untuk /trend* & /analytics)
# ---------------------------------------------------------------------
async def _mv_exists(session: AsyncSession) -> bool:
    q = text(
        """
        SELECT 1
        FROM pg_matviews
        WHERE schemaname='public' AND matviewname='mv_cve_trend_daily'
        LIMIT 1
    """
    )
    row = (await session.execute(q)).first()
    return row is not None


# ---------- TOP PAIRS (MV & on-the-fly) SCOPED ----------
async def _top_pairs_from_mv_scoped(
    session: AsyncSession,
    start: date,
    end: date,
    limit: int,
    scope: str,
    tenant: Optional[str],
):
    tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
    pairs_sql = _pairs_cte_sql(scope, tenant_where)

    ctes: List[str] = []
    if pairs_sql:
        ctes.append(pairs_sql)

    ctes.append(
        """
        per_pair AS (
            SELECT
                vendor, product,
                SUM(count) AS total,
                SUM(CASE WHEN severity='CRITICAL' THEN count ELSE 0 END) AS critical,
                SUM(CASE WHEN severity='HIGH'     THEN count ELSE 0 END) AS high,
                SUM(CASE WHEN severity='MEDIUM'   THEN count ELSE 0 END) AS medium,
                SUM(CASE WHEN severity='LOW'      THEN count ELSE 0 END) AS low,
                SUM(CASE WHEN severity='UNKNOWN'  THEN count ELSE 0 END) AS unknown,
                MAX(day) AS last_cve_date
            FROM mv_cve_trend_daily t
            WHERE t.vendor IS NOT NULL
              AND t.day BETWEEN :a AND :b
              {scope_pred}
            GROUP BY vendor, product
        )
    """.format(
            scope_pred=""
            if scope == "global"
            else "AND EXISTS (SELECT 1 FROM pairs x WHERE x.v = t.vendor)"
        )
    )

    ctes.append(
        f"""
        assets_cnt AS (
            SELECT lower(trim(a.vendor)) AS v, COUNT(DISTINCT a.id) AS affected_assets
            FROM assets a
            {tenant_where}
            GROUP BY v
        )
    """
    )

    sql_str = f"""
        WITH {", ".join(ctes)}
        SELECT p.vendor, p.product, p.total,
               p.critical, p.high, p.medium, p.low, p.unknown,
               p.last_cve_date,
               COALESCE(ac.affected_assets,0) AS affected_assets
        FROM per_pair p
        LEFT JOIN assets_cnt ac ON ac.v = p.vendor
        ORDER BY p.total DESC
        LIMIT :k
    """
    sql = text(sql_str).bindparams(
        bindparam("a", type_=Date),
        bindparam("b", type_=Date),
        bindparam("k", type_=Integer),
    )

    params: Dict[str, Any] = {"a": start, "b": end, "k": limit}

    if scope == "tenant":
        if not tenant:
            raise ValueError("Missing tenant for scope=tenant")
        if tenant_type is Integer:
            try:
                params["tenant"] = int(tenant)
            except Exception:
                params["tenant"] = -1
        else:
            params["tenant"] = tenant
        sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))

    return (await session.execute(sql, params)).mappings().all()


async def _top_pairs_on_the_fly_scoped(
    session: AsyncSession,
    start: date,
    end: date,
    limit: int,
    scope: str,
    tenant: Optional[str],
):
    tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
    pairs_sql = _pairs_cte_sql(scope, tenant_where)

    ctes: List[str] = []
    if pairs_sql:
        ctes.append(pairs_sql)

    ctes.append(
        """
      base AS (
        SELECT
          LOWER(cp.vendor_key)  AS vendor,
          LOWER(cp.product_key) AS product,
          UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity,
          COALESCE(c.published, c.published_date, d.published_date::date) AS day
        FROM cves c
        LEFT JOIN cve_data d  ON d.id = c.id
        LEFT JOIN cve_cpes cp ON cp.cve_id = c.id
        WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
      )
    """
    )
    ctes.append(
        """
      filt AS (
        SELECT * FROM base
        {scope_pred}
      )
    """.format(
            scope_pred=""
            if scope == "global"
            else "WHERE EXISTS (SELECT 1 FROM pairs x WHERE x.v = vendor)"
        )
    )
    ctes.append(
        """
      per_pair AS (
        SELECT vendor, product,
               COUNT(*) AS total,
               COUNT(*) FILTER (WHERE severity='CRITICAL') AS critical,
               COUNT(*) FILTER (WHERE severity='HIGH')     AS high,
               COUNT(*) FILTER (WHERE severity='MEDIUM')   AS medium,
               COUNT(*) FILTER (WHERE severity='LOW')      AS low,
               COUNT(*) FILTER (WHERE severity='UNKNOWN')  AS unknown,
               MAX(day) AS last_cve_date
        FROM filt
        WHERE vendor IS NOT NULL
        GROUP BY vendor, product
      )
    """
    )
    ctes.append(
        f"""
      assets_cnt AS (
        SELECT lower(trim(a.vendor)) AS v, COUNT(DISTINCT a.id) AS affected_assets
        FROM assets a
        {tenant_where}
        GROUP BY v
      )
    """
    )

    sql_str = f"""
      WITH {", ".join(ctes)}
      SELECT p.vendor, p.product, p.total,
             p.critical, p.high, p.medium, p.low, p.unknown,
             p.last_cve_date,
             COALESCE(ac.affected_assets,0) AS affected_assets
      FROM per_pair p
      LEFT JOIN assets_cnt ac ON ac.v = p.vendor
      ORDER BY p.total DESC
      LIMIT :k
    """
    sql = text(sql_str).bindparams(
        bindparam("a", type_=Date),
        bindparam("b", type_=Date),
        bindparam("k", type_=Integer),
    )

    params: Dict[str, Any] = {"a": start, "b": end, "k": limit}

    if scope == "tenant":
        if not tenant:
            raise ValueError("Missing tenant for scope=tenant")
        if tenant_type is Integer:
            try:
                params["tenant"] = int(tenant)
            except Exception:
                params["tenant"] = -1
        else:
            params["tenant"] = tenant
        sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))

    return (await session.execute(sql, params)).mappings().all()


# ---------- TREND (MV & on-the-fly) SCOPED ----------
async def _query_from_mv(
    session: AsyncSession,
    start: date,
    end: date,
    vendor: Optional[str],
    product: Optional[str],
    scope: str,
    tenant: Optional[str],
):
    if vendor or product:
        sql = text(
            """
            SELECT day, severity, SUM(count) AS count
            FROM mv_cve_trend_daily
            WHERE day BETWEEN :a AND :b
              AND COALESCE(vendor,'')  = COALESCE(:v,'')
              AND COALESCE(product,'') = COALESCE(:p,'')
            GROUP BY day, severity
            ORDER BY day, severity
        """
        ).bindparams(
            bindparam("a", type_=Date),
            bindparam("b", type_=Date),
            bindparam("v", type_=String),
            bindparam("p", type_=String),
        )
        rows = (
            await session.execute(
                sql,
                {"a": start, "b": end, "v": (vendor or "").lower(), "p": (product or "").lower()},
            )
        ).mappings().all()
        return rows

    if scope == "global":
        sql = text(
            """
            SELECT day, severity, SUM(count) AS count
            FROM mv_cve_trend_daily
            WHERE vendor IS NULL AND product IS NULL
              AND day BETWEEN :a AND :b
            GROUP BY day, severity
            ORDER BY day, severity
        """
        ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
        rows = (await session.execute(sql, {"a": start, "b": end})).mappings().all()
        return rows

    tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
    pairs_sql = _pairs_cte_sql(scope, tenant_where)

    sql = text(
        f"""
        WITH {pairs_sql}
        SELECT t.day, t.severity, SUM(t.count) AS count
        FROM mv_cve_trend_daily t
        WHERE t.day BETWEEN :a AND :b
          AND EXISTS (SELECT 1 FROM pairs x WHERE x.v = t.vendor)
        GROUP BY t.day, t.severity
        ORDER BY t.day, t.severity
    """
    ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))

    params: Dict[str, Any] = {"a": start, "b": end}
    if scope == "tenant":
        if not tenant:
            raise ValueError("Missing tenant for scope=tenant")
        params["tenant"] = int(tenant) if tenant_type is Integer and tenant.isdigit() else (
            int(tenant) if tenant_type is Integer else tenant
        )
        sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))

    rows = (await session.execute(sql, params)).mappings().all()
    return rows


async def _query_on_the_fly(
    session: AsyncSession,
    start: date,
    end: date,
    vendor: Optional[str],
    product: Optional[str],
    scope: str,
    tenant: Optional[str],
):
    base_only = """
      base AS (
        SELECT
          COALESCE(c.published, c.published_date, d.published_date::date) AS day,
          UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity,
          LOWER(cp.vendor_key)  AS vendor,
          LOWER(cp.product_key) AS product
        FROM cves c
        LEFT JOIN cve_data d  ON d.id = c.id
        LEFT JOIN cve_cpes cp ON cp.cve_id = c.id
        WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
      )
    """

    if vendor or product:
        sql = text(
            f"""
          WITH {base_only}
          SELECT day, severity, COUNT(*) AS count
          FROM base
          WHERE COALESCE(vendor,'')  = COALESCE(:v,'')
            AND COALESCE(product,'') = COALESCE(:p,'')
          GROUP BY day, severity
          ORDER BY day, severity
        """
        ).bindparams(
            bindparam("a", type_=Date),
            bindparam("b", type_=Date),
            bindparam("v", type_=String),
            bindparam("p", type_=String),
        )
        rows = (
            await session.execute(
                sql,
                {"a": start, "b": end, "v": (vendor or "").lower(), "p": (product or "").lower()},
            )
        ).mappings().all()
        return rows

    if scope == "global":
        sql = text(
            f"""
          WITH {base_only}
          SELECT day, severity, COUNT(*) AS count
          FROM base
          GROUP BY day, severity
          ORDER BY day, severity
        """
        ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
        rows = (await session.execute(sql, {"a": start, "b": end})).mappings().all()
        return rows

    tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
    pairs_sql = _pairs_cte_sql(scope, tenant_where)
    ctes: List[str] = [pairs_sql, base_only] if pairs_sql else [base_only]

    sql = text(
        f"""
      WITH {", ".join(ctes)}
      SELECT day, severity, COUNT(*) AS count
      FROM base b
      WHERE EXISTS (SELECT 1 FROM pairs x WHERE x.v = b.vendor)
      GROUP BY day, severity
      ORDER BY day, severity
    """
    ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))

    params: Dict[str, Any] = {"a": start, "b": end}
    if scope == "tenant":
        if not tenant:
            raise ValueError("Missing tenant for scope=tenant")
        if tenant_type is Integer:
            assert tenant is not None
            try:
                params["tenant"] = int(tenant)
            except Exception:
                params["tenant"] = -1
        else:
            params["tenant"] = tenant
        sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))

    rows = (await session.execute(sql, params)).mappings().all()
    return rows


# =====================================================================
#                          ENDPOINTS
# =====================================================================

@router.get("/range")
async def cve_range(session: AsyncSession = Depends(get_async_session)):
    stmt = select(
        func.min(CVEData.published_date).label("min_pub"),
        func.max(CVEData.published_date).label("max_pub"),
        func.min(CVEData.last_modified).label("min_mod"),
        func.max(CVEData.last_modified).label("max_mod"),
    )
    row = (await session.execute(stmt)).first()
    if not row:
        return {"min_published": None, "max_published": None, "min_modified": None, "max_modified": None}

    def _d(x):
        if x is None:
            return None
        return (x.date() if hasattr(x, "date") else x).isoformat()

    return {
        "min_published": _d(row.min_pub),
        "max_published": _d(row.max_pub),
        "min_modified": _d(row.min_mod),
        "max_modified": _d(row.max_mod),
    }


@router.get("/count")
async def cve_count(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    product: Optional[str] = Query(None),
    vendor: Optional[str] = Query(None),
    version: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
):
    s, e = _range_or_default(start, end)
    stmt = select(func.count(func.distinct(CVEData.id))).select_from(CVEData)
    
    if product or vendor or version:
        stmt = stmt.join(CVECPE, CVECPE.cve_id == CVEData.id)
    
    stmt = stmt.where(
        CVEData.published_date >= s,
        CVEData.published_date <= e,
        _is_not_rejected_status()
    )
    
    if product:
        # Fuzzy match name against CPE string (e.g. "Google Chrome" -> "%google%chrome%")
        p_str = product.strip().replace(" ", "%")
        stmt = stmt.where(CVECPE.cpe23.ilike(f"%{p_str}%"))
    if vendor:
        stmt = stmt.where(CVECPE.vendor_key == vendor.lower())
    # Basic version check (heuristic) until we have complex range matching
    if version:
        stmt = stmt.where(CVECPE.cpe23.ilike(f"%{version}%"))

    total = (await session.execute(stmt)).scalar_one()
    return {"count": int(total or 0)}


@router.get("/severity-stats")
async def cve_severity_stats(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
):
    s, e = _range_or_default(start, end)
    sev_norm = func.upper(func.coalesce(CVEData.severity, "UNKNOWN"))
    sev_col = case(
        (sev_norm.in_(["", "NONE", "N/A", "NA"]), "UNKNOWN"),
        else_=sev_norm,
    ).label("sev")
    stmt = (
        select(sev_col, func.count().label("count"))
        .where(CVEData.published_date >= s, CVEData.published_date <= e)
        .group_by(sev_col)
    )
    rows = (await session.execute(stmt)).all()
    return [{"severity": r[0], "count": int(r[1] or 0)} for r in rows]


@router.get("/trend")
async def cve_trend(
    request: Request,
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    vendor: Optional[str] = Query(None, description="vendor_key dari cve_cpes (lowercase)"),
    product: Optional[str] = Query(None, description="product_key dari cve_cpes (lowercase)"),
    scope: str = Query("inventory", pattern="^(inventory|tenant|global)$"),
    session: AsyncSession = Depends(get_async_session),
):
    s_dt, e_dt = _range_or_default(start, end)
    s = s_dt.date()
    e = e_dt.date()

    vendor = (vendor or "").strip().lower() or None
    product = (product or "").strip().lower() or None
    tenant = _get_tenant_from_header(request) if scope == "tenant" else None

    if await _mv_exists(session):
        rows = await _query_from_mv(session, s, e, vendor, product, scope, tenant)
    else:
        rows = await _query_on_the_fly(session, s, e, vendor, product, scope, tenant)

    return _rows_to_series(rows, s, e)


@router.get("/trend/top-pairs")
async def cve_trend_top_pairs(
    request: Request,
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    limit: int = Query(10, ge=1, le=100),
    scope: str = Query("inventory", pattern="^(inventory|tenant|global)$"),
    session: AsyncSession = Depends(get_async_session),
):
    s_dt, e_dt = _range_or_default(start, end)
    s = s_dt.date()
    e = e_dt.date()
    tenant = _get_tenant_from_header(request) if scope == "tenant" else None

    if await _mv_exists(session):
        rows = await _top_pairs_from_mv_scoped(session, s, e, limit, scope, tenant)
    else:
        rows = await _top_pairs_on_the_fly_scoped(session, s, e, limit, scope, tenant)

    out = []
    for r in rows:
        out.append(
            {
                "vendor": r["vendor"],
                "product": r["product"],
                "severity": {
                    "CRITICAL": int(r["critical"] or 0),
                    "HIGH": int(r["high"] or 0),
                    "MEDIUM": int(r["medium"] or 0),
                    "LOW": int(r["low"] or 0),
                    "UNKNOWN": int(r["unknown"] or 0),
                },
                "total": int(r["total"] or 0),
                "affected_assets": int(r["affected_assets"] or 0),
                "last_cve_date": r["last_cve_date"].isoformat() if r["last_cve_date"] else None,
            }
        )
    return out


@router.post("/trend/batch")
async def cve_trend_batch(
    payload: dict = Body(
        ...,
        example={
            "pairs": [{"vendor": "cisco", "product": "ios"}, {"vendor": "fortinet", "product": "fortios"}],
            "start": "2025-09-01",
            "end": "2025-10-01",
        },
    ),
    session: AsyncSession = Depends(get_async_session),
):
    pairs_in = payload.get("pairs") or []
    end_s = payload.get("end")
    start_s = payload.get("start")
    s_dt, e_dt = _range_or_default(start_s, end_s)
    s = s_dt.date()
    e = e_dt.date()

    if not pairs_in:
        if await _mv_exists(session):
            sql = text(
                """
                SELECT day, severity, SUM(count) AS count
                FROM mv_cve_trend_daily
                WHERE vendor IS NULL AND product IS NULL
                  AND day BETWEEN :a AND :b
                GROUP BY day, severity
                ORDER BY day, severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            rows = (await session.execute(sql, {"a": s, "b": e})).mappings().all()
        else:
            sql = text(
                """
              WITH base AS (
                SELECT
                  COALESCE(c.published, c.published_date, d.published_date::date) AS day,
                  UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity
                FROM cves c
                LEFT JOIN cve_data d  ON d.id = c.id
                WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
              )
              SELECT day, severity, COUNT(*) AS count
              FROM base
              GROUP BY day, severity
              ORDER BY day, severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            rows = (await session.execute(sql, {"a": s, "b": e})).mappings().all()
        return _rows_to_series(rows, s, e)

    pairs: List[Tuple[str, str]] = [
        ((p.get("vendor") or "").strip().lower(), (p.get("product") or "").strip().lower())
        for p in pairs_in
    ]

    values_sql = ",".join([f"(:v{i}, :p{i})" for i in range(len(pairs))])

    if await _mv_exists(session):
        sql = text(
            f"""
          WITH pairs(v,p) AS (
            VALUES {values_sql}
          )
          SELECT day, severity, SUM(count) AS count
          FROM mv_cve_trend_daily t
          WHERE day BETWEEN :a AND :b
            AND EXISTS (
              SELECT 1 FROM pairs x
              WHERE COALESCE(t.vendor,'')  = COALESCE(x.v,'')
                AND COALESCE(t.product,'') = COALESCE(x.p,'')
            )
          GROUP BY day, severity
          ORDER BY day, severity
        """
        ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
        params: Dict[str, Any] = {"a": s, "b": e}
        for i, (v, p) in enumerate(pairs):
            params[f"v{i}"] = v
            params[f"p{i}"] = p
        rows = (await session.execute(sql, params)).mappings().all()
    else:
        sql = text(
            f"""
          WITH base AS (
            SELECT
              COALESCE(c.published, c.published_date, d.published_date::date) AS day,
              UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity,
              LOWER(cp.vendor_key)  AS vendor,
              LOWER(cp.product_key) AS product
            FROM cves c
            LEFT JOIN cve_data d  ON d.id = c.id
            LEFT JOIN cve_cpes cp ON cp.cve_id = c.id
            WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
          ),
          pairs(v,p) AS (
            VALUES {values_sql}
          )
          SELECT day, severity, COUNT(*) AS count
          FROM base b
          WHERE EXISTS (
            SELECT 1 FROM pairs x
            WHERE COALESCE(b.vendor,'')  = COALESCE(x.v,'' )
              AND COALESCE(b.product,'') = COALESCE(x.p,'')
          )
          GROUP BY day, severity
          ORDER BY day, severity
        """
        ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
        params: Dict[str, Any] = {"a": s, "b": e}
        for i, (v, p) in enumerate(pairs):
            params[f"v{i}"] = v
            params[f"p{i}"] = p
        rows = (await session.execute(sql, params)).mappings().all()

    return _rows_to_series(rows, s, e)


@router.post("/trend/refresh")
async def cve_trend_refresh(session: AsyncSession = Depends(get_async_session)):
    if not await _mv_exists(session):
        return {"status": "mv_not_found", "detail": "Materialized view mv_cve_trend_daily belum ada."}
    await session.execute(text("REFRESH MATERIALIZED VIEW mv_cve_trend_daily;"))
    return {"status": "ok"}


@router.get("/search")
async def cve_search(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    q: Optional[str] = Query(None, description="substring search on id/description"),
    product: Optional[str] = Query(None, description="product name"),
    vendor: Optional[str] = Query(None, description="vendor name"),
    version: Optional[str] = Query(None, description="version string"),
    limit: int = Query(100, ge=1, le=1000),
    session: AsyncSession = Depends(get_async_session),
):
    s, e = _range_or_default(start, end)
    stmt = (
        select(CVEData)
        .where(
            CVEData.published_date >= s,
            CVEData.published_date <= e,
            _is_not_rejected_status(),
        )
        .order_by(CVEData.published_date.desc())
        .limit(limit)
    )

    if product or vendor or version:
        cpe_filters = [CVECPE.cve_id == CVEData.id]
        if product:
            p_str = product.strip().replace(" ", "%")
            cpe_filters.append(CVECPE.cpe23.ilike(f"%{p_str}%"))
        if vendor:
            cpe_filters.append(CVECPE.vendor_key == vendor.lower())
        if version:
            cpe_filters.append(CVECPE.cpe23.ilike(f"%{version}%"))
        stmt = stmt.where(select(CVECPE.cve_id).where(*cpe_filters).exists())

    if q:
        ql = f"%{q.lower()}%"
        stmt = stmt.where(func.lower(CVEData.description).like(ql) | func.lower(CVEData.id).like(ql))
            
    res = await session.execute(stmt)
    cves = res.scalars().all()
    return [
        {
            "id": c.id,
            "description": c.description,
            "severity": (c.severity or "UNKNOWN").upper(),
            "published_date": c.published_date.isoformat() if c.published_date else None,
            "cvss_score": c.cvss_score,
            "source": c.source,
        }
        for c in cves
    ]


@router.get("/recent")
async def cve_recent(
    days: int = Query(7, ge=1, le=120),
    limit: int = Query(100, ge=1, le=100),  # Added explicit limit param
    session: AsyncSession = Depends(get_async_session),
):
    e = _utcnow_naive().replace(hour=23, minute=59, second=59, microsecond=999000)
    s = e - timedelta(days=days)
    stmt = (
        select(CVEData)
        .where(
            CVEData.published_date >= s,
            CVEData.published_date <= e,
            _is_not_rejected_status(),  # Filter rejected CVEs using indexed status column
        )
        .order_by(CVEData.published_date.desc())
        .limit(limit)
    )
    res = await session.execute(stmt)
    cves = res.scalars().all()
    return [
        {
            "id": c.id,
            "description": c.description,
            "severity": (c.severity or "UNKNOWN").upper(),
            "published_date": c.published_date.isoformat() if c.published_date else None,
            "cvss_score": c.cvss_score,
            "source": c.source,
        }
        for c in cves
    ]


@router.get("/total")
async def cve_total(session: AsyncSession = Depends(get_async_session)):
    total = (await session.execute(select(func.count(CVEData.id)))).scalar_one()
    return {"count": int(total or 0)}


# =====================================================================
#                ENDPOINT /updates (tetap, dengan bind types)
# =====================================================================
@router.get("/updates")
async def cve_updates(
    start: str = Query(..., description="YYYY-MM-DD"),
    end: str = Query(..., description="YYYY-MM-DD"),
    type: str = Query("all", pattern="^(all|new|modified)$"),
    q: str | None = Query(None, description="search in id/description/vendor/product"),
    severity: str = Query("ALL"),
    vendor: str | None = None,
    product: str | None = None,
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    session: AsyncSession = Depends(get_async_session),
):
    from datetime import timedelta as _td, datetime as _dt

    # Date-only input => UTC-naive midnight
    sdt = _dt.fromisoformat(start)
    edt = _dt.fromisoformat(end) + _td(days=1)

    sql = text(
        """
    WITH
    base_new AS (
      SELECT
        cd.id                        AS cve_id,
        cd.description               AS summary,
        UPPER(COALESCE(NULLIF(cd.severity,''),'UNKNOWN')) AS severity,
        cd.published_date::date      AS published,
        cd.last_modified::date       AS modified,
        'NEW'::text                  AS change_type
      FROM cve_data cd
      WHERE cd.published_date >= :sdt AND cd.published_date < :edt
        AND cd.status = 'active'
    ),
    base_upd AS (
      SELECT
        cd.id                        AS cve_id,
        cd.description               AS summary,
        UPPER(COALESCE(NULLIF(cd.severity,''),'UNKNOWN')) AS severity,
        cd.published_date::date      AS published,
        cd.last_modified::date       AS modified,
        'UPDATED'::text              AS change_type
      FROM cve_data cd
      WHERE cd.last_modified >= :sdt
        AND cd.last_modified < :edt
        AND cd.last_modified::date > cd.published_date::date
        AND cd.status = 'active'
    ),
    unioned AS (
      SELECT * FROM base_new WHERE :type IN ('all','new')
      UNION ALL
      SELECT * FROM base_upd WHERE :type IN ('all','modified')
    ),
    vp AS (
      SELECT
        cve_id,
        MIN(LOWER(vendor_key))  AS vendor,
        MIN(LOWER(product_key)) AS product
      FROM cve_cpes
      GROUP BY cve_id
    ),
    ranked AS (
      SELECT
        u.*,
        COALESCE(vp.vendor,'')  AS vendor,
        COALESCE(vp.product,'') AS product,
        ROW_NUMBER() OVER (
          PARTITION BY u.cve_id
          ORDER BY CASE WHEN u.change_type='UPDATED' THEN 0 ELSE 1 END,
                   u.modified DESC NULLS LAST,
                   u.published DESC NULLS LAST
        ) AS rn
      FROM unioned u
      LEFT JOIN vp ON vp.cve_id = u.cve_id
    ),
    filtered AS (
      SELECT *
      FROM ranked
      WHERE rn = 1
        AND (:severity = 'ALL' OR severity = :severity)
        AND (:vendor  IS NULL OR :vendor  = '' OR vendor  LIKE '%'||LOWER(:vendor)||'%')
        AND (:product IS NULL OR :product = '' OR product LIKE '%'||LOWER(:product)||'%')
        AND (:q IS NULL OR :q = '' OR
             LOWER(cve_id||' '||COALESCE(summary,'')||' '||vendor||' '||product)
             LIKE '%'||LOWER(:q)||'%')
    ),
    counted AS (
      SELECT COUNT(*)::int AS total FROM filtered
    )
    SELECT jsonb_build_object(
      'items', (
        SELECT jsonb_agg(
          jsonb_build_object(
            'cve_id', cve_id,
            'summary', summary,
            'vendor', vendor,
            'product', product,
            'severity', severity,
            'published', to_char(published, 'YYYY-MM-DD'),
            'modified', to_char(modified, 'YYYY-MM-DD'),
            'change_type', change_type
          )
          ORDER BY
            CASE WHEN change_type='UPDATED' THEN 0 ELSE 1 END,
            modified DESC NULLS LAST,
            published DESC NULLS LAST
        )
        FROM (
          SELECT *
          FROM filtered
          ORDER BY
            CASE WHEN change_type='UPDATED' THEN 0 ELSE 1 END,
            modified DESC NULLS LAST,
            published DESC NULLS LAST
          LIMIT :size OFFSET :offset
        ) t
      ),
      'total', (SELECT total FROM counted)
    ) AS payload;
    """
    ).bindparams(
        bindparam("sdt", type_=DateTime(timezone=False)),
        bindparam("edt", type_=DateTime(timezone=False)),
        bindparam("type", type_=String),
        bindparam("severity", type_=String),
        bindparam("vendor", type_=String),
        bindparam("product", type_=String),
        bindparam("q", type_=String),
        bindparam("size", type_=Integer),
        bindparam("offset", type_=Integer),
    )

    params = {
        "sdt": sdt,
        "edt": edt,
        "type": type,
        "q": (q or ""),
        "severity": severity,
        "vendor": (vendor or ""),
        "product": (product or ""),
        "size": size,
        "offset": (page - 1) * size,
    }

    row = (await session.execute(sql, params)).first()
    return row[0] if row else {"items": [], "total": 0}


# =====================================================================
#                ENDPOINT BARU – ANALYTICS (FE-FRIENDLY)
# =====================================================================
@router.get("/analytics/severity-distribution")
async def cve_severity_distribution(
    request: Request,
    start: str = Query(..., description="YYYY-MM-DD"),
    end: str = Query(..., description="YYYY-MM-DD"),
    scope: str = Query("inventory", pattern="^(inventory|tenant|global)$"),
    session: AsyncSession = Depends(get_async_session),
):
    s = datetime.fromisoformat(start).date()
    e = datetime.fromisoformat(end).date()
    tenant = _get_tenant_from_header(request) if scope == "tenant" else None

    if await _mv_exists(session):
        if scope == "global":
            sql = text(
                """
                SELECT severity, SUM(count) AS cnt
                FROM mv_cve_trend_daily
                WHERE vendor IS NULL AND product IS NULL
                  AND day BETWEEN :a AND :b
                GROUP BY severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            rows = (await session.execute(sql, {"a": s, "b": e})).mappings().all()
        else:
            tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
            pairs_sql = _pairs_cte_sql(scope, tenant_where)
            sql = text(
                f"""
                WITH {pairs_sql}
                SELECT t.severity, SUM(t.count) AS cnt
                FROM mv_cve_trend_daily t
                WHERE t.day BETWEEN :a AND :b
                  AND EXISTS (SELECT 1 FROM pairs x WHERE x.v = t.vendor)
                GROUP BY t.severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            params: Dict[str, Any] = {"a": s, "b": e}
            if scope == "tenant":
                if not tenant:
                    raise ValueError("Missing tenant for scope=tenant")
                params["tenant"] = int(tenant) if tenant_type is Integer and tenant.isdigit() else (
                    int(tenant) if tenant_type is Integer else tenant
                )
                sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))
            rows = (await session.execute(sql, params)).mappings().all()
    else:
        if scope == "global":
            sql = text(
                """
              WITH base AS (
                SELECT
                  UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity
                FROM cves c
                LEFT JOIN cve_data d  ON d.id = c.id
                WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
              )
              SELECT severity, COUNT(*) AS cnt
              FROM base
              GROUP BY severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            rows = (await session.execute(sql, {"a": s, "b": e})).mappings().all()
        else:
            tenant_where, tenant_type, _ = await _tenant_where_sql(session, scope)
            pairs_sql = _pairs_cte_sql(scope, tenant_where)
            sql = text(
                f"""
              WITH {pairs_sql},
              base AS (
                SELECT
                  UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity,
                  LOWER(cp.vendor_key)  AS vendor
                FROM cves c
                LEFT JOIN cve_data d  ON d.id = c.id
                LEFT JOIN cve_cpes cp ON cp.cve_id = c.id
                WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
              )
              SELECT severity, COUNT(*) AS cnt
              FROM base b
              WHERE EXISTS (SELECT 1 FROM pairs x WHERE x.v = b.vendor)
              GROUP BY severity
            """
            ).bindparams(bindparam("a", type_=Date), bindparam("b", type_=Date))
            params: Dict[str, Any] = {"a": s, "b": e}
            if scope == "tenant":
                if not tenant:
                    raise ValueError("Missing tenant for scope=tenant")
                params["tenant"] = int(tenant) if tenant_type is Integer and tenant.isdigit() else (
                    int(tenant) if tenant_type is Integer else tenant
                )
                sql = sql.bindparams(bindparam("tenant", type_=tenant_type or String))
            rows = (await session.execute(sql, params)).mappings().all()

    out = {k: 0 for k in SEV_KEYS}
    for r in rows:
        sev = (r["severity"] or "UNKNOWN").upper()
        out[sev] = int(r["cnt"] or 0)
    return out


@router.get("/analytics/assets/severity")
async def cve_assets_severity(
    request: Request,
    start: str = Query(..., description="YYYY-MM-DD"),
    end: str = Query(..., description="YYYY-MM-DD"),
    session: AsyncSession = Depends(get_async_session),
):
    s = datetime.fromisoformat(start).date()
    e = datetime.fromisoformat(end).date()
    tenant = _get_tenant_from_header(request)
    if not tenant:
        return {"summary": {k: 0 for k in SEV_KEYS}, "by_asset": []}

    col = await _assets_tenant_col(session)
    if not col:
        return {"summary": {k: 0 for k in SEV_KEYS}, "by_asset": []}

    # tenant param type
    if col == "tenant_id":
        try:
            tenant_param: Any = int(tenant)
        except Exception:
            tenant_param = -1
        tenant_pred = "a.tenant_id = :tenant"
        tenant_bind = Integer
    else:
        tenant_param = tenant
        tenant_pred = "a.tenant = :tenant"
        tenant_bind = String

    sql = text(
        f"""
      WITH tenant_assets AS (
        SELECT a.id, a.name, lower(trim(a.vendor)) AS vendor
        FROM assets a
        WHERE {tenant_pred}
      ),
      hits AS (
        SELECT
          ta.id AS asset_id,
          ta.name AS asset_name,
          ta.vendor AS vendor,
          UPPER(COALESCE(NULLIF(c.severity,''), NULLIF(d.severity,''), 'UNKNOWN')) AS severity,
          c.id AS cve_id
        FROM tenant_assets ta
        JOIN cve_cpes cp ON LOWER(cp.vendor_key) = ta.vendor
        JOIN cves c ON c.id = cp.cve_id
        LEFT JOIN cve_data d ON d.id = c.id
        WHERE COALESCE(c.published, c.published_date, d.published_date::date) BETWEEN :a AND :b
        GROUP BY ta.id, ta.name, ta.vendor, severity, c.id
      ),
      agg_asset AS (
        SELECT asset_id, asset_name, vendor, severity, COUNT(DISTINCT cve_id) AS cnt
        FROM hits
        GROUP BY asset_id, asset_name, vendor, severity
      ),
      agg_summary AS (
        SELECT severity, COUNT(DISTINCT cve_id) AS cnt
        FROM hits
        GROUP BY severity
      )
      SELECT 'asset' AS kind, asset_id, asset_name, vendor, severity, cnt
      FROM agg_asset
      UNION ALL
      SELECT 'summary' AS kind, NULL::int, NULL::text, NULL::text, severity, cnt
      FROM agg_summary
    """
    ).bindparams(
        bindparam("a", type_=Date),
        bindparam("b", type_=Date),
        bindparam("tenant", type_=tenant_bind),
    )

    rows = (await session.execute(sql, {"tenant": tenant_param, "a": s, "b": e})).mappings().all()

    summary = {k: 0 for k in SEV_KEYS}
    by_asset_map: Dict[int, Dict[str, Any]] = {}
    for r in rows:
        if r["kind"] == "summary":
            summary[(r["severity"] or "UNKNOWN").upper()] = int(r["cnt"] or 0)
        else:
            aid = int(r["asset_id"])
            item = by_asset_map.setdefault(
                aid,
                {
                    "asset_id": aid,
                    "name": r["asset_name"],
                    "vendor": r["vendor"],
                    "severity": {k: 0 for k in SEV_KEYS},
                },
            )
            item["severity"][(r["severity"] or "UNKNOWN").upper()] = int(r["cnt"] or 0)

    return {"summary": summary, "by_asset": list(by_asset_map.values())}


# =====================================================================
# LEGACY FORWARDERS: /cves/* -> /api/cves/*
# - redirect 307 agar method & body terjaga (POST aman)
# =====================================================================
def _legacy_target_url(request: Request) -> str:
    """
    Convert:
      /cves/xxx?y=z  -> /api/cves/xxx?y=z
      /cves          -> /api/cves
    """
    path = request.url.path or ""
    if path == "/cves":
        new_path = "/api/cves"
    else:
        # path startswith /cves/
        new_path = "/api" + path
    qs = request.url.query
    return new_path + (f"?{qs}" if qs else "")


@legacy_router.api_route("", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
async def legacy_cves_root(request: Request):
    return RedirectResponse(url=_legacy_target_url(request), status_code=307)


@legacy_router.api_route("/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
async def legacy_cves_any(path: str, request: Request):
    return RedirectResponse(url=_legacy_target_url(request), status_code=307)
