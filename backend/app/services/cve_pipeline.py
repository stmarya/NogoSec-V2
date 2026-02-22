# app/services/cve_pipeline.py


"""
CVE Pipeline Orchestrator (single source of truth)
- (Optional) Pull delta CVEs from NVD (lastModified window)
- Refresh MV asset_identifiers_norm (CONCURRENTLY if possible)
- Match asset<->CVE (idempotent)
- Recompute asset_health (UPSERT all assets)
- (Optional) Fill assets.vendor/product from normalized CPEs
- (Optional) Upsert EPSS and set KEV flags
"""

from typing import Iterable, Sequence, Optional, Dict, Any
from datetime import timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

# ---------- SQL blocks ----------

SQL_REFRESH_MV_CONCURRENT = "REFRESH MATERIALIZED VIEW CONCURRENTLY asset_identifiers_norm;"
SQL_REFRESH_MV_PLAIN = "REFRESH MATERIALIZED VIEW asset_identifiers_norm;"

SQL_MATCH_ASSET_CVE = """
INSERT INTO asset_cve (asset_id, cve_id, detected_at)
SELECT DISTINCT ain.asset_id, cc.cve_id, NOW()
FROM asset_identifiers_norm ain
JOIN cve_cpes cc
  ON cc.vendor_key = ain.vendor_key
 AND cc.product_key = ain.product_key
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_MATCH_ASSET_VULNS = """
INSERT INTO asset_vulns (asset_id, cve_id, status, detected_at)
SELECT DISTINCT ain.asset_id, cc.cve_id, 'open', NOW()
FROM asset_identifiers_norm ain
JOIN cve_cpes cc
  ON cc.vendor_key = ain.vendor_key
 AND cc.product_key = ain.product_key
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_RECOMPUTE_ASSET_HEALTH = """
WITH s AS (
  SELECT av.asset_id,
         COUNT(*) AS total,
         COUNT(*) FILTER (WHERE cd.severity='CRITICAL') AS critical,
         COUNT(*) FILTER (WHERE cd.severity='HIGH')     AS high,
         COUNT(*) FILTER (WHERE cd.severity='MEDIUM')   AS medium,
         COUNT(*) FILTER (WHERE cd.severity='LOW')      AS low,
         BOOL_OR(cd.known_exploited)                    AS has_kev
  FROM asset_vulns av
  JOIN cve_data cd ON cd.id = av.cve_id
  WHERE av.status = 'open'
  GROUP BY av.asset_id
)
INSERT INTO asset_health (
  asset_id, last_checked,
  cve_total, sev_critical, sev_high, sev_medium, sev_low, has_kev
)
SELECT
  a.id, NOW(),
  COALESCE(s.total,0),
  COALESCE(s.critical,0),
  COALESCE(s.high,0),
  COALESCE(s.medium,0),
  COALESCE(s.low,0),
  COALESCE(s.has_kev,false)
FROM assets a
LEFT JOIN s ON s.asset_id = a.id
ON CONFLICT (asset_id) DO UPDATE SET
  last_checked = EXCLUDED.last_checked,
  cve_total    = EXCLUDED.cve_total,
  sev_critical = EXCLUDED.sev_critical,
  sev_high     = EXCLUDED.sev_high,
  sev_medium   = EXCLUDED.sev_medium,
  sev_low      = EXCLUDED.sev_low,
  has_kev      = EXCLUDED.has_kev;
"""

SQL_FILL_VENDOR_PRODUCT = """
UPDATE assets a SET
  vendor  = COALESCE(NULLIF(a.vendor,''),  t.vendor_key),
  product = COALESCE(NULLIF(a.product,''), t.product_key)
FROM (
  SELECT asset_id, MIN(vendor_key) AS vendor_key, MIN(product_key) AS product_key
  FROM asset_identifiers_norm
  GROUP BY asset_id
) t
WHERE a.id = t.asset_id
  AND (a.vendor IS NULL OR a.vendor='' OR a.product IS NULL OR a.product='');
"""

SQL_UPSERT_EPSS = """
INSERT INTO epss (cve_id, score, percentile, as_of)
VALUES (:cve_id, :score, :percentile, :as_of::date)
ON CONFLICT (cve_id) DO UPDATE SET
  score = EXCLUDED.score,
  percentile = EXCLUDED.percentile,
  as_of = EXCLUDED.as_of;
"""

SQL_SET_KEV_FALSE_ALL = "UPDATE cve_data SET known_exploited = FALSE WHERE known_exploited = TRUE;"
SQL_SET_KEV_TRUE_IDS = "UPDATE cve_data SET known_exploited = TRUE WHERE id = ANY(:ids);"

# ---------- Helpers ----------

async def _refresh_mv(session: AsyncSession) -> None:
    try:
        await session.execute(text(SQL_REFRESH_MV_CONCURRENT))
    except Exception:
        await session.execute(text(SQL_REFRESH_MV_PLAIN))

async def _match_assets(session: AsyncSession) -> Dict[str, int]:
    r1 = await session.execute(text(SQL_MATCH_ASSET_CVE))
    r2 = await session.execute(text(SQL_MATCH_ASSET_VULNS))
    return {
        "asset_cve_inserted": (r1.rowcount or 0),
        "asset_vulns_inserted": (r2.rowcount or 0),
    }

async def _recompute_asset_health(session: AsyncSession) -> int:
    r = await session.execute(text(SQL_RECOMPUTE_ASSET_HEALTH))
    return r.rowcount or 0

async def _fill_vendor_product(session: AsyncSession) -> int:
    r = await session.execute(text(SQL_FILL_VENDOR_PRODUCT))
    return r.rowcount or 0

async def upsert_epss_rows(session: AsyncSession, rows: Iterable[Dict[str, Any]]) -> int:
    total = 0
    for row in rows:
        await session.execute(text(SQL_UPSERT_EPSS), {
            "cve_id": row["cve_id"],
            "score": row["score"],
            "percentile": row["percentile"],
            "as_of": row["as_of"],
        })
        total += 1
    return total

async def set_kev_from_ids(session: AsyncSession, kev_ids: Sequence[str]) -> Dict[str, int]:
    if not kev_ids:
        return {"kev_true": 0, "kev_reset": 0}
    r0 = await session.execute(text(SQL_SET_KEV_FALSE_ALL))
    r1 = await session.execute(text(SQL_SET_KEV_TRUE_IDS), {"ids": list(kev_ids)})
    return {"kev_reset": (r0.rowcount or 0), "kev_true": (r1.rowcount or 0)}

# ---------- Optional: NVD ETL wrapper ----------
async def refresh_nvd_delta(last_days: int = 7) -> Optional[int]:
    """
    Best-effort wrapper to call existing ETL code if present.
    """
    try:
        # Option 1: etl_nvd.run_delta(days=...)
        from app import etl_nvd  # type: ignore
        if hasattr(etl_nvd, "run_delta"):
            return await etl_nvd.run_delta(last_days)  # type: ignore
    except Exception:
        pass

    try:
        # Option 2: fetch_nvd.fetch_nvd_data(session, days=...)
        # We don't have session here; the route can invoke its own if needed.
        # This wrapper is deliberately permissive.
        from app.routes import fetch_nvd  # type: ignore
        if hasattr(fetch_nvd, "fetch_nvd_data"):
            # Not invoking directly here due to missing session in this layer.
            return None
    except Exception:
        pass

    return None

# ---------- Public orchestrator ----------
async def run_pipeline(
    session: AsyncSession,
    *,
    run_nvd_etl: bool = False,
    last_days: int = 7,
    fill_vendor_product_cols: bool = False,
    kev_ids: Optional[Sequence[str]] = None,
    epss_rows: Optional[Iterable[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    summary: Dict[str, Any] = {}

    if run_nvd_etl:
        summary["nvd_processed"] = await refresh_nvd_delta(last_days=last_days)

    await _refresh_mv(session)
    summary["mv_refreshed"] = True

    summary.update(await _match_assets(session))

    summary["asset_health_upserted"] = await _recompute_asset_health(session)

    if fill_vendor_product_cols:
        summary["assets_filled_vendor_product"] = await _fill_vendor_product(session)

    if kev_ids is not None:
        summary.update(await set_kev_from_ids(session, kev_ids))

    if epss_rows is not None:
        summary["epss_upserted"] = await upsert_epss_rows(session, epss_rows)

    return summary
