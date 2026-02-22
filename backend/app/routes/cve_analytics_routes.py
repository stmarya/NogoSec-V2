# app/routes/cve_analytics_routes.py


from datetime import date, timedelta
from typing import Literal, Optional, Dict, Any, List

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session
from app.deps.rbac import require_perms, get_current_user
from app.deps.tenant import get_active_tenant

router = APIRouter(
    prefix="/cves-analytics",
    tags=["CVE Analytics"],
    dependencies=[Depends(get_current_user), Depends(require_perms("asset.read"))]
)

# -------------------------------
# Helpers
# -------------------------------

SEVERITIES = ("CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN")


def _norm(s: Optional[str]) -> Optional[str]:
    return s.strip().lower() if s else None





def _validate_dates(start: date, end: date) -> None:
    if end < start:
        raise HTTPException(status_code=400, detail="Invalid date range: end < start")


def _ensure_row_shape_by_severity(row: Dict[str, Any]) -> Dict[str, Any]:
    # Ensure all severities exist in dict (default 0)
    for s in SEVERITIES:
        row.setdefault(s, 0)
    return row


def _end_plus_one(end: date) -> str:
    # Used in SQL BETWEEN-like filtering with < end+1
    return (end + timedelta(days=1)).isoformat()


# -------------------------------
# Pydantic response models
# -------------------------------

class TrendPoint(BaseModel):
    date: str  # YYYY-MM-DD
    CRITICAL: int = 0
    HIGH: int = 0
    MEDIUM: int = 0
    LOW: int = 0
    UNKNOWN: int = 0


class TopPairRow(BaseModel):
    vendor: str
    product: str
    total: int
    by_severity: Dict[str, int]
    affected_assets: int
    last_cve_date: Optional[str] = None  # YYYY-MM-DD


class SeverityDistribution(BaseModel):
    CRITICAL: int = 0
    HIGH: int = 0
    MEDIUM: int = 0
    LOW: int = 0
    UNKNOWN: int = 0


class TenantAssetSeverityItem(BaseModel):
    asset_id: int
    name: str
    vendor: str
    product: str
    severity: Dict[str, int]


class TenantAssetSeverityResp(BaseModel):
    summary: SeverityDistribution
    by_asset: List[TenantAssetSeverityItem]


# =====================================================================
# 1) GET /cves-analytics/trend  — trend per severity (global/inventory/tenant)
# =====================================================================

@router.get("/trend", response_model=List[TrendPoint])
async def get_cve_trend(
    request: Request,
    start: date = Query(..., description="YYYY-MM-DD"),
    end: date = Query(..., description="YYYY-MM-DD"),
    scope: Literal["inventory", "tenant", "global"] = Query("inventory"),
    vendor: Optional[str] = Query(None, description="Exact vendor (normalized)"),
    product: Optional[str] = Query(None, description="Exact product (normalized)"),
    bucket: Literal["day", "week"] = Query("day"),
    tz: str = Query("Asia/Jakarta"),
    session: AsyncSession = Depends(get_async_session),
    active_tenant: Dict[str, Any] = Depends(get_active_tenant),
):
    """
    Return array of {date, CRITICAL, HIGH, MEDIUM, LOW, UNKNOWN}
    Counting rule: DISTINCT (cve_id, vendor_norm, product_norm) per bucket+severity.
    - scope=inventory: hanya vendor+product yang ada di table assets (lintas tenant)
    - scope=tenant: hanya vendor+product yang dimiliki tenant pada header X-Tenant
    - scope=global: seluruh data tanpa pembatas inventory
    Optional filter vendor/product memperketat hasil.
    """
    _validate_dates(start, end)
    end_plus = _end_plus_one(end)

    vnorm = _norm(vendor)
    pnorm = _norm(product)
    vnorm = _norm(vendor)
    pnorm = _norm(product)

    # Use resolved tenant from dependency (secure)
    tenant_val = active_tenant.get("id")
    # If scope=tenant but no resolved tenant (should be caught by get_active_tenant logic usually), ensure error
    if scope == "tenant" and not tenant_val:
         raise HTTPException(status_code=400, detail="Tenant context required for scope=tenant")

    # Build SQL dynamically (CTE 'pairs' only for inventory/tenant to enforce pair-level filtering)
    use_pairs = scope in ("inventory", "tenant")

    sql = """
        WITH {pairs_cte}
        base AS (
            SELECT
                date_trunc(:bucket, timezone(:tz, c.published_date))::date AS bucket_date,
                CASE
                    WHEN COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN') IN ('NONE','N/A','NA') THEN 'UNKNOWN'
                    ELSE COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN')
                END AS severity,
                c.cve_id,
                c.vendor_norm,
                c.product_norm
            FROM cve_cpe_map c
            {join_pairs}
            WHERE c.published_date >= :start::date
              AND c.published_date < :end_plus::date
              {filter_vendor}
              {filter_product}
            GROUP BY bucket_date, severity, c.cve_id, c.vendor_norm, c.product_norm
        ),
        agg AS (
            SELECT bucket_date, severity, COUNT(DISTINCT (cve_id, vendor_norm, product_norm)) AS cnt
            FROM base
            GROUP BY bucket_date, severity
        )
        SELECT bucket_date, severity, cnt
        FROM agg
        ORDER BY bucket_date, severity;
    """

    pairs_cte = ""
    join_pairs = ""
    tenant_cond = "WHERE 1=1"
    if scope == "tenant":
        tenant_cond += " AND a.tenant = :tenant"
    if use_pairs:
        pairs_cte = f"""
        pairs AS (
          SELECT DISTINCT lower(trim(a.vendor)) AS vendor_norm,
                          lower(trim(a.product)) AS product_norm
          FROM assets a
          {tenant_cond}
        ),"""
        join_pairs = "JOIN pairs p ON p.vendor_norm = c.vendor_norm AND p.product_norm = c.product_norm"

    filter_vendor = "AND c.vendor_norm = :vendor_norm" if vnorm else ""
    filter_product = "AND c.product_norm = :product_norm" if pnorm else ""

    sql = sql.format(
        pairs_cte=pairs_cte,
        join_pairs=join_pairs,
        filter_vendor=filter_vendor,
        filter_product=filter_product,
    )

    params = {
        "bucket": bucket,
        "tz": tz,
        "start": start.isoformat(),
        "end_plus": end_plus,
    }
    if scope == "tenant":
        params["tenant"] = tenant
    if vnorm:
        params["vendor_norm"] = vnorm
    if pnorm:
        params["product_norm"] = pnorm

    rows = (await session.execute(text(sql), params)).mappings().all()

    # Fold rows into per-day dict with all severities
    per_day: Dict[str, Dict[str, int]] = {}
    for r in rows:
        d = r["bucket_date"].isoformat()
        sev = (r["severity"] or "UNKNOWN").upper()
        if sev in ("NONE", "N/A", "NA", ""):
            sev = "UNKNOWN"
        cnt = int(r["cnt"] or 0)
        dayrow = per_day.setdefault(d, {s: 0 for s in SEVERITIES})
        dayrow[sev] = dayrow.get(sev, 0) + cnt

    # Ensure shape and sort by date
    result = []
    for d in sorted(per_day.keys()):
        row = {"date": d, **per_day[d]}
        _ensure_row_shape_by_severity(row)
        result.append(TrendPoint(**row))
    return result


# =====================================================================================
# 2) GET /cves-analytics/trend/top-pairs — Top Vendor+Product (global/inventory/tenant)
# =====================================================================================

@router.get("/trend/top-pairs", response_model=List[TopPairRow])
async def get_top_vendor_product_pairs(
    request: Request,
    start: date = Query(...),
    end: date = Query(...),
    limit: int = Query(20, ge=1, le=200),
    scope: Literal["inventory", "tenant", "global"] = Query("inventory"),
    session: AsyncSession = Depends(get_async_session),
    active_tenant: Dict[str, Any] = Depends(get_active_tenant),
):
    """
    Top (vendor, product) by DISTINCT CVE count in period.
    Also returns per-severity counts, affected_assets, and last_cve_date.
    """
    _validate_dates(start, end)
    end_plus = _end_plus_one(end)
    tenant_val = active_tenant.get("id")
    if scope == "tenant" and not tenant_val:
        raise HTTPException(status_code=400, detail="Tenant context required")

    use_pairs = scope in ("inventory", "tenant")
    tenant_cond = "WHERE 1=1"
    if scope == "tenant":
        tenant_cond += " AND a.tenant_id = :tenant"

    sql = """
        WITH {pairs_cte}
        cve_pairs AS (
            SELECT
                c.vendor_norm, c.product_norm,
                CASE
                    WHEN COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN') IN ('NONE','N/A','NA') THEN 'UNKNOWN'
                    ELSE COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN')
                END AS severity,
                c.cve_id,
                MAX(c.published_date) AS last_date
            FROM cve_cpe_map c
            {join_pairs}
            WHERE c.published_date >= :start::date
              AND c.published_date < :end_plus::date
            GROUP BY c.vendor_norm, c.product_norm, severity, c.cve_id
        ),
        per_pair AS (
            SELECT
                vendor_norm, product_norm,
                COUNT(DISTINCT cve_id) AS total,
                COUNT(DISTINCT CASE WHEN severity='CRITICAL' THEN cve_id END) AS crit,
                COUNT(DISTINCT CASE WHEN severity='HIGH'     THEN cve_id END) AS high,
                COUNT(DISTINCT CASE WHEN severity='MEDIUM'   THEN cve_id END) AS med,
                COUNT(DISTINCT CASE WHEN severity='LOW'      THEN cve_id END) AS low,
                COUNT(DISTINCT CASE WHEN severity='UNKNOWN'  THEN cve_id END) AS unk,
                MAX(last_date) AS last_cve_date
            FROM cve_pairs
            GROUP BY vendor_norm, product_norm
        ),
        assets_cnt AS (
            SELECT lower(trim(a.vendor)) AS vendor_norm,
                   lower(trim(a.product)) AS product_norm,
                   COUNT(DISTINCT a.id)   AS affected_assets
            FROM assets a
            {tenant_cond}
            GROUP BY 1,2
        )
        SELECT
            p.vendor_norm, p.product_norm, p.total,
            p.crit, p.high, p.med, p.low, p.unk,
            p.last_cve_date,
            COALESCE(ac.affected_assets, 0) AS affected_assets
        FROM per_pair p
        LEFT JOIN assets_cnt ac
          ON ac.vendor_norm = p.vendor_norm AND ac.product_norm = p.product_norm
        ORDER BY p.total DESC, p.vendor_norm, p.product_norm
        LIMIT :limit;
    """

    pairs_cte = ""
    join_pairs = ""
    if use_pairs:
        pairs_cte = f"""
        pairs AS (
           SELECT DISTINCT lower(trim(a.vendor)) AS vendor_norm,
                           lower(trim(a.product)) AS product_norm
           FROM assets a
           {tenant_cond}
        ),"""
        join_pairs = "JOIN pairs p ON p.vendor_norm = c.vendor_norm AND p.product_norm = c.product_norm"

    sql = sql.format(
        pairs_cte=pairs_cte,
        join_pairs=join_pairs,
        tenant_cond=tenant_cond,
    )

    params = {
        "start": start.isoformat(),
        "end_plus": end_plus,
        "limit": limit,
    }
    if scope == "tenant":
        params["tenant"] = tenant_val

    rows = (await session.execute(text(sql), params)).mappings().all()

    result: List[TopPairRow] = []
    for r in rows:
        by_sev = {
            "CRITICAL": int(r["crit"] or 0),
            "HIGH": int(r["high"] or 0),
            "MEDIUM": int(r["med"] or 0),
            "LOW": int(r["low"] or 0),
            "UNKNOWN": int(r["unk"] or 0),
        }
        result.append(
            TopPairRow(
                vendor=r["vendor_norm"],
                product=r["product_norm"],
                total=int(r["total"] or 0),
                by_severity=by_sev,
                affected_assets=int(r["affected_assets"] or 0),
                last_cve_date=(r["last_cve_date"].date().isoformat() if r["last_cve_date"] else None),
            )
        )
    return result


# ============================================================================================
# 3) GET /cves-analytics/severity-distribution  — GLOBAL/INVENTORY/TENANT distribution
# ============================================================================================

@router.get("/severity-distribution", response_model=SeverityDistribution)
async def get_severity_distribution(
    request: Request,
    start: date = Query(...),
    end: date = Query(...),
    scope: Literal["inventory", "tenant", "global"] = Query("inventory"),
    session: AsyncSession = Depends(get_async_session),
    active_tenant: Dict[str, Any] = Depends(get_active_tenant),
):
    """
    Ringkasan severity (CRITICAL/HIGH/MEDIUM/LOW/UNKNOWN) untuk periode.
    Counting rule: DISTINCT (cve_id, vendor_norm, product_norm).
    """
    _validate_dates(start, end)
    end_plus = _end_plus_one(end)
    
    tenant_val = active_tenant.get("id")
    if scope == "tenant" and not tenant_val:
        raise HTTPException(status_code=400, detail="Tenant context required")

    use_pairs = scope in ("inventory", "tenant")
    tenant_cond = "WHERE 1=1"
    if scope == "tenant":
        tenant_cond += " AND a.tenant_id = :tenant"

    sql = """
        WITH {pairs_cte}
        base AS (
            SELECT
                CASE
                    WHEN COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN') IN ('NONE','N/A','NA') THEN 'UNKNOWN'
                    ELSE COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN')
                END AS severity,
                c.cve_id, c.vendor_norm, c.product_norm
            FROM cve_cpe_map c
            {join_pairs}
            WHERE c.published_date >= :start::date
              AND c.published_date < :end_plus::date
            GROUP BY severity, c.cve_id, c.vendor_norm, c.product_norm
        )
        SELECT severity, COUNT(DISTINCT (cve_id, vendor_norm, product_norm)) AS cnt
        FROM base
        GROUP BY severity;
    """

    pairs_cte = ""
    join_pairs = ""
    if use_pairs:
        pairs_cte = f"""
        pairs AS (
          SELECT DISTINCT lower(trim(a.vendor)) AS vendor_norm,
                          lower(trim(a.product)) AS product_norm
          FROM assets a
          {tenant_cond}
        ),"""
        join_pairs = "JOIN pairs p ON p.vendor_norm = c.vendor_norm AND p.product_norm = c.product_norm"

    sql = sql.format(pairs_cte=pairs_cte, join_pairs=join_pairs)

    params = {
        "start": start.isoformat(),
        "end_plus": end_plus,
    }
    if scope == "tenant":
        params["tenant"] = tenant_val

    rows = (await session.execute(text(sql), params)).mappings().all()

    dist = {s: 0 for s in SEVERITIES}
    for r in rows:
        sev = r["severity"] or "UNKNOWN"
        if sev in ("NONE", "N/A", "NA", ""):
            sev = "UNKNOWN"
        dist[sev] = int(r["cnt"] or 0)
    return SeverityDistribution(**dist)


# ==================================================================================
# 4) GET /cves-analytics/assets/severity  — tenant-only severity by asset + summary
# ==================================================================================

@router.get("/assets/severity", response_model=TenantAssetSeverityResp)
async def get_tenant_assets_severity(
    request: Request,
    start: date = Query(...),
    end: date = Query(...),
    session: AsyncSession = Depends(get_async_session),
    active_tenant: Dict[str, Any] = Depends(get_active_tenant),
):
    """
    Severity untuk aset tenant aktif (header X-Tenant).
    - summary: total per severity (distinct per CVE)
    - by_asset: per asset_id + nama + vendor/product + map severity
    """
    _validate_dates(start, end)
    end_plus = _end_plus_one(end)

    tenant_val = active_tenant.get("id")
    if not tenant_val:
        raise HTTPException(status_code=400, detail="Tenant context required")

    sql = """
        WITH tenant_assets AS (
            SELECT
                a.id,
                a.name,
                lower(trim(a.vendor))  AS vendor_norm,
                lower(trim(a.product)) AS product_norm
            FROM assets a
            WHERE a.tenant_id = :tenant
        ),
        hits AS (
            SELECT
                ta.id                AS asset_id,
                ta.name              AS asset_name,
                ta.vendor_norm,
                ta.product_norm,
                CASE
                    WHEN COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN') IN ('NONE','N/A','NA') THEN 'UNKNOWN'
                    ELSE COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN')
                END AS severity,
                c.cve_id
            FROM tenant_assets ta
            JOIN cve_cpe_map c
              ON c.vendor_norm = ta.vendor_norm AND c.product_norm = ta.product_norm
            WHERE c.published_date >= :start::date
              AND c.published_date < :end_plus::date
            GROUP BY ta.id, ta.name, ta.vendor_norm, ta.product_norm, severity, c.cve_id
        ),
        agg_asset AS (
            SELECT asset_id, asset_name, vendor_norm, product_norm, severity,
                   COUNT(DISTINCT cve_id) AS cnt
            FROM hits
            GROUP BY asset_id, asset_name, vendor_norm, product_norm, severity
        ),
        agg_summary AS (
            SELECT severity, COUNT(DISTINCT cve_id) AS cnt
            FROM hits
            GROUP BY severity
        )
        SELECT 'asset' AS kind, asset_id, asset_name, vendor_norm, product_norm, severity, cnt, NULL::text AS dummy
        FROM agg_asset
        UNION ALL
        SELECT 'summary' AS kind, NULL::int, NULL::text, NULL::text, NULL::text, severity, cnt, NULL::text
        FROM agg_summary
        ;
    """

    params = {
        "tenant": tenant_val,
        "start": start.isoformat(),
        "end_plus": end_plus,
    }

    rows = (await session.execute(text(sql), params)).mappings().all()

    # Build response
    summary = {s: 0 for s in SEVERITIES}
    by_asset_map: Dict[int, Dict[str, Any]] = {}

    for r in rows:
        kind = r["kind"]
        sev = r["severity"] or "UNKNOWN"
        if sev in ("NONE", "N/A", "NA", ""):
            sev = "UNKNOWN"
        cnt = int(r["cnt"] or 0)
        if kind == "summary":
            summary[sev] = cnt
        else:
            aid = int(r["asset_id"])
            item = by_asset_map.setdefault(
                aid,
                {
                    "asset_id": aid,
                    "name": r["asset_name"],
                    "vendor": r["vendor_norm"],
                    "product": r["product_norm"],
                    "severity": {s: 0 for s in SEVERITIES},
                },
            )
            item["severity"][sev] = cnt

    return TenantAssetSeverityResp(
        summary=SeverityDistribution(**summary),
        by_asset=[TenantAssetSeverityItem(**v) for v in by_asset_map.values()],
    )
