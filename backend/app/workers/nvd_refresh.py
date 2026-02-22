# backend/app/workers/nvd_refresh.py


import asyncio
import os
import time
import uuid
from contextlib import suppress
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import psycopg2
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from dotenv import load_dotenv

JOB_ID = "cve-enrichment"

# Prevent overlapping runs (cron + run-on-startup, or slow ETL)
_RUN_LOCK = asyncio.Lock()


# -----------------------------
# Helpers
# -----------------------------
def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _strip_quotes(v: str) -> str:
    s = (v or "").strip()
    if len(s) >= 2 and ((s[0] == s[-1] == '"') or (s[0] == s[-1] == "'")):
        return s[1:-1].strip()
    return s


def _as_bool(v: Optional[str], default: bool = False) -> bool:
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


def _as_int(v: Optional[str], default: int) -> int:
    try:
        return int(str(v).strip())
    except Exception:
        return default


def _print_kv(prefix: str, **fields: Any) -> None:
    parts = [f"{k}={v}" for k, v in fields.items()]
    print(f"{prefix} " + " ".join(parts))


def _print_result(status: str, run_id: str, duration_ms: int, **fields: Any) -> None:
    _print_kv(
        "[CVE]",
        ts=_now_utc_iso(),
        status=status,
        run_id=run_id,
        duration_ms=duration_ms,
        **fields,
    )


def _get_sync_dsn() -> str:
    """
    psycopg2 butuh DSN sync:
      - DATABASE_URL_SYNC (recommended)
      - fallback DATABASE_URL
    Auto-convert from asyncpg URL if needed.
    """
    url = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL") or ""
    url = (url or "").strip()
    if not url:
        raise RuntimeError("Env DATABASE_URL_SYNC / DATABASE_URL is missing")

    if url.startswith("postgresql+asyncpg://"):
        url = url.replace("postgresql+asyncpg://", "postgresql://", 1)

    return url


def _run_sql(conn, sql: str, label: str, fatal: bool = True) -> None:
    with conn.cursor() as cur:
        cur.execute(sql)
    _print_kv("[CVE]", status="sql-ok", label=label)
    if not fatal:
        return


# -----------------------------
# SQL: Derived steps (idempotent)
# -----------------------------

SQL_REFRESH_AIN_CONCURRENT = "REFRESH MATERIALIZED VIEW CONCURRENTLY asset_identifiers_norm;"
SQL_REFRESH_AIN_NONCONCUR = "REFRESH MATERIALIZED VIEW asset_identifiers_norm;"

SQL_INSERT_ASSET_CVE = """
INSERT INTO asset_cve (asset_id, cve_id, detected_at)
SELECT DISTINCT ain.asset_id, cc.cve_id, NOW()
FROM asset_identifiers_norm ain
JOIN cve_cpes cc
  ON cc.vendor_key = ain.vendor_key
 AND cc.product_key = ain.product_key
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_INSERT_ASSET_VULNS = """
INSERT INTO asset_vulns (asset_id, cve_id, status, detected_at)
SELECT DISTINCT ain.asset_id, cc.cve_id, 'open', NOW()
FROM asset_identifiers_norm ain
JOIN cve_cpes cc
  ON cc.vendor_key = ain.vendor_key
 AND cc.product_key = ain.product_key
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_SYNC_CVE_DATA_FROM_CVES = """
INSERT INTO cve_data (
  id, published_date, last_modified, severity, cvss_score, description, source,
  cvss_version, cvss_vector, exploitability_score, impact_score,
  "references", cwe_ids, cpe_matches
)
SELECT
  c.id,
  COALESCE(c.published::timestamp, NOW()),
  COALESCE(c.last_modified::timestamp, c.published::timestamp, NOW()),
  COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN'),
  NULLIF(c.cvss, 0)::float8,
  NULLIF(c.description, ''),
  'nvd',
  -- Extract rich metrics from intel (cast to jsonb for safety)
  COALESCE(
    c.intel::jsonb #>> '{metrics,cvssMetricV31,0,cvssData,version}',
    c.intel::jsonb #>> '{metrics,cvssMetricV30,0,cvssData,version}',
    c.intel::jsonb #>> '{metrics,cvssMetricV2,0,cvssData,version}'
  ),
  COALESCE(
    c.intel::jsonb #>> '{metrics,cvssMetricV31,0,cvssData,vectorString}',
    c.intel::jsonb #>> '{metrics,cvssMetricV30,0,cvssData,vectorString}',
    c.intel::jsonb #>> '{metrics,cvssMetricV2,0,cvssData,vectorString}'
  ),
  COALESCE(
    (c.intel::jsonb #>> '{metrics,cvssMetricV31,0,exploitabilityScore}')::float,
    (c.intel::jsonb #>> '{metrics,cvssMetricV30,0,exploitabilityScore}')::float,
    (c.intel::jsonb #>> '{metrics,cvssMetricV2,0,exploitabilityScore}')::float
  ),
  COALESCE(
    (c.intel::jsonb #>> '{metrics,cvssMetricV31,0,impactScore}')::float,
    (c.intel::jsonb #>> '{metrics,cvssMetricV30,0,impactScore}')::float,
    (c.intel::jsonb #>> '{metrics,cvssMetricV2,0,impactScore}')::float
  ),
  -- Extract objects
  COALESCE(c.intel::jsonb -> 'references', '[]'::jsonb),
  COALESCE(c.intel::jsonb -> 'weaknesses', '[]'::jsonb),
  COALESCE(c.intel::jsonb -> 'configurations', '[]'::jsonb)
FROM cves c
ON CONFLICT (id) DO UPDATE SET
  published_date    = EXCLUDED.published_date,
  last_modified     = EXCLUDED.last_modified,
  severity          = EXCLUDED.severity,
  cvss_score        = EXCLUDED.cvss_score,
  description       = COALESCE(EXCLUDED.description, cve_data.description),
  source            = EXCLUDED.source,
  cvss_version      = EXCLUDED.cvss_version,
  cvss_vector       = EXCLUDED.cvss_vector,
  exploitability_score = EXCLUDED.exploitability_score,
  impact_score      = EXCLUDED.impact_score,
  "references"      = EXCLUDED."references",
  cwe_ids           = EXCLUDED.cwe_ids,
  cpe_matches       = EXCLUDED.cpe_matches;
"""

SQL_UPSERT_ASSET_HEALTH = """
WITH s AS (
  SELECT
    av.asset_id,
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

# --- FIX UTAMA: cve_cpe_map harus 1 row per (cve_id, vendor_norm, product_norm)
SQL_DROP_CVE_CPE_MAP = "DROP MATERIALIZED VIEW IF EXISTS cve_cpe_map;"

SQL_CREATE_CVE_CPE_MAP = """
CREATE MATERIALIZED VIEW cve_cpe_map AS
SELECT
  cp.cve_id::text AS cve_id,
  MIN(c.published::date) AS published_date,
  MAX(COALESCE(NULLIF(UPPER(c.severity), ''), 'UNKNOWN')) AS severity,
  LOWER(TRIM(cp.vendor_key))  AS vendor_norm,
  LOWER(TRIM(cp.product_key)) AS product_norm
FROM cve_cpes cp
JOIN cves c ON c.id = cp.cve_id
WHERE COALESCE(TRIM(cp.vendor_key), '') <> ''
  AND COALESCE(TRIM(cp.product_key), '') <> ''
GROUP BY cp.cve_id, LOWER(TRIM(cp.vendor_key)), LOWER(TRIM(cp.product_key))
WITH NO DATA;
"""

SQL_CREATE_INDEXES_CVE_CPE_MAP = """
CREATE UNIQUE INDEX IF NOT EXISTS uq_cve_cpe_map
  ON cve_cpe_map (cve_id, vendor_norm, product_norm);
CREATE INDEX IF NOT EXISTS idx_cve_cpe_map_date
  ON cve_cpe_map (published_date);
CREATE INDEX IF NOT EXISTS idx_cve_cpe_map_pair
  ON cve_cpe_map (vendor_norm, product_norm);
"""

SQL_REFRESH_CVE_CPE_MAP_CONCURRENT = "REFRESH MATERIALIZED VIEW CONCURRENTLY cve_cpe_map;"
SQL_REFRESH_CVE_CPE_MAP_NONCONCUR = "REFRESH MATERIALIZED VIEW cve_cpe_map;"

SQL_REFRESH_TREND_MV = "REFRESH MATERIALIZED VIEW CONCURRENTLY mv_cve_trend_daily;"


def _matview_exists(conn, name: str) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT 1 FROM pg_matviews WHERE schemaname='public' AND matviewname=%s LIMIT 1;",
            (name,),
        )
        return cur.fetchone() is not None


def _ensure_cve_cpe_map(conn) -> None:
    """
    Ensure cve_cpe_map exists with the correct definition (GROUP BY pair).
    We rebuild if:
      - matview missing, OR
      - required columns missing (schema mismatch).
    """
    required_cols = {"cve_id", "published_date", "severity", "vendor_norm", "product_norm"}

    needs_rebuild = not _matview_exists(conn, "cve_cpe_map")

    if not needs_rebuild:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT column_name
                FROM information_schema.columns
                WHERE table_schema='public' AND table_name='cve_cpe_map';
                """
            )
            cols = {r[0] for r in cur.fetchall()}
        if not required_cols.issubset(cols):
            needs_rebuild = True

    if needs_rebuild:
        _print_kv("[CVE]", status="rebuild", target="cve_cpe_map")
        _run_sql(conn, SQL_DROP_CVE_CPE_MAP, "Drop cve_cpe_map", fatal=False)
        _run_sql(conn, SQL_CREATE_CVE_CPE_MAP, "Create cve_cpe_map (group-by pair)")
        _run_sql(conn, SQL_CREATE_INDEXES_CVE_CPE_MAP, "Create indexes for cve_cpe_map")
        # First populate MUST be non-concurrent
        _run_sql(conn, SQL_REFRESH_CVE_CPE_MAP_NONCONCUR, "Refresh cve_cpe_map (first fill)")
        return

    # If already exists: make sure indexes exist, then refresh (try concurrent, fallback)
    _run_sql(conn, SQL_CREATE_INDEXES_CVE_CPE_MAP, "Ensure indexes for cve_cpe_map", fatal=False)

    try:
        _run_sql(conn, SQL_REFRESH_CVE_CPE_MAP_CONCURRENT, "Refresh cve_cpe_map (concurrently)", fatal=True)
    except Exception as e:
        msg = str(e)
        _print_kv("[CVE]", status="warn", step="refresh-concurrent-failed", reason=msg[:180])
        _run_sql(conn, SQL_REFRESH_CVE_CPE_MAP_NONCONCUR, "Refresh cve_cpe_map (non-concurrent)", fatal=True)


def _run_cve_enrichment_sync(days: int, batch_size: int, refresh_analytics: bool) -> Dict[str, Any]:
    """
    Heavy sync steps (runs in a thread):
      1) Run NVD ETL script (app.scripts.etl_nvd)
      2) Derived refresh steps (MV + asset mapping + cve_data + health)
    """
    load_dotenv()

    # Prepare sync DSN
    sync_dsn = _get_sync_dsn()
    os.environ["DATABASE_URL_SYNC"] = sync_dsn

    # Provide common env aliases for ETL script compatibility
    os.environ["DAYS"] = str(days)
    os.environ["NVD_DAYS"] = str(days)
    os.environ["BATCH_SIZE"] = str(batch_size)

    # 1) ETL NVD
    from app.scripts import etl_nvd  # type: ignore

    etl_nvd.main()

    # 2) Derived steps
    conn = psycopg2.connect(sync_dsn)
    conn.autocommit = True

    try:
        # Ensure + refresh cve_cpe_map (FIXED)
        _ensure_cve_cpe_map(conn)

        if refresh_analytics:
            # Refresh asset_identifiers_norm
            try:
                _run_sql(conn, SQL_REFRESH_AIN_CONCURRENT, "Refresh asset_identifiers_norm (concurrently)", fatal=True)
            except Exception as e:
                _print_kv("[CVE]", status="warn", step="ain-concurrent-failed", reason=str(e)[:180])
                _run_sql(conn, SQL_REFRESH_AIN_NONCONCUR, "Refresh asset_identifiers_norm (non-concurrent)", fatal=True)

            # Map CVE ↔ Asset
            _run_sql(conn, SQL_INSERT_ASSET_CVE, "Insert asset_cve (ON CONFLICT DO NOTHING)", fatal=True)
            _run_sql(conn, SQL_INSERT_ASSET_VULNS, "Insert asset_vulns (ON CONFLICT DO NOTHING)", fatal=True)

            # Sync cve_data for analytics endpoints
            _run_sql(conn, SQL_SYNC_CVE_DATA_FROM_CVES, "Upsert cve_data from cves", fatal=True)

            # Update asset health summary
            _run_sql(conn, SQL_UPSERT_ASSET_HEALTH, "Upsert asset_health", fatal=True)

            # Optional trend MV
            with suppress(Exception):
                _run_sql(conn, SQL_REFRESH_TREND_MV, "Refresh mv_cve_trend_daily (optional)", fatal=False)

    finally:
        conn.close()

    return {"days": days, "batch": batch_size, "refresh_analytics": refresh_analytics}


async def run_cve_enrichment(days: int, batch_size: int, refresh_analytics: bool) -> Dict[str, Any]:
    """
    Async wrapper that runs heavy sync in a thread and returns a summary dict.
    """
    summary = await asyncio.to_thread(_run_cve_enrichment_sync, days, batch_size, refresh_analytics)
    return summary


# -----------------------------
# APScheduler job
# -----------------------------
async def run_cve_enrichment_job() -> None:
    if _RUN_LOCK.locked():
        _print_kv("[CVE]", ts=_now_utc_iso(), status="skipped", reason="overlap")
        return

    async with _RUN_LOCK:
        run_id = str(uuid.uuid4())
        t0 = time.monotonic()

        days = _as_int(os.getenv("CVE_ENRICH_DAYS"), 120)
        batch = _as_int(os.getenv("CVE_ENRICH_BATCH_SIZE"), 300)
        refresh_analytics = _as_bool(os.getenv("REFRESH_ANALYTICS"), True)

        try:
            await run_cve_enrichment(days=days, batch_size=batch, refresh_analytics=refresh_analytics)

            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "ok",
                run_id,
                dt_ms,
                days=days,
                batch=batch,
                refresh_analytics=(1 if refresh_analytics else 0),
            )

        except asyncio.CancelledError:
            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "cancelled",
                run_id,
                dt_ms,
                days=days,
                batch=batch,
                refresh_analytics=(1 if refresh_analytics else 0),
            )
            _print_kv("[CVE]", status="cancelled", reason="shutdown-or-reload")
            return

        except Exception as exc:
            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "error",
                run_id,
                dt_ms,
                days=days,
                batch=batch,
                refresh_analytics=(1 if refresh_analytics else 0),
                error=exc.__class__.__name__,
            )
            print(f"[CVE] enrichment failed: {exc}")


def schedule_cve_enrichment(app) -> None:
    """
    Called from FastAPI startup. Schedules the CVE enrichment job via APScheduler.
    Re-uses app.state.scheduler if available.
    """
    enabled = _as_bool(os.getenv("WORKER_ENABLE_CVE_ENRICHMENT") or os.getenv("WORKER_ENABLE_CVE_ENRICH"), False)
    cron = _strip_quotes(os.getenv("CRON_CVE_ENRICHMENT", "*/30 * * * *"))
    run_on_startup = _as_bool(os.getenv("CVE_ENRICH_RUN_ON_STARTUP"), False)

    tz = (os.getenv("SCHEDULER_TIMEZONE") or os.getenv("SCHEDULER_TZ") or "UTC").strip() or "UTC"
    days = _as_int(os.getenv("CVE_ENRICH_DAYS"), 120)
    batch = _as_int(os.getenv("CVE_ENRICH_BATCH_SIZE"), 300)
    refresh_analytics = _as_bool(os.getenv("REFRESH_ANALYTICS"), True)

    _print_kv(
        "[CVE]",
        enable=(1 if enabled else 0),
        cron=cron,
        tz=tz,
        days=days,
        batch=batch,
        refresh_analytics=(1 if refresh_analytics else 0),
    )

    if not enabled:
        _print_kv("[CVE]", status="disabled")
        return

    scheduler: Optional[AsyncIOScheduler] = getattr(app, "scheduler", None)
    if not scheduler or not isinstance(scheduler, AsyncIOScheduler):
        scheduler = AsyncIOScheduler(timezone=tz)
        scheduler.start()
        app.scheduler = scheduler

    # Replace existing job if any
    try:
        scheduler.remove_job(JOB_ID)
    except Exception:
        pass

    misfire_grace = _as_int(os.getenv("CVE_ENRICH_MISFIRE_GRACE_SECONDS"), 900)

    scheduler.add_job(
        run_cve_enrichment_job,
        CronTrigger.from_crontab(cron, timezone=tz),
        id=JOB_ID,
        name=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=misfire_grace,
    )

    _print_kv("[CVE]", status="scheduled", job_id=JOB_ID, cron=cron)

    if run_on_startup:
        _print_kv("[CVE]", status="run-on-startup", action="triggering-once")
        try:
            asyncio.create_task(run_cve_enrichment_job())
        except Exception:
            pass
