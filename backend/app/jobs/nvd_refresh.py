# backend/app/workers/nvd_refresh.py


import asyncio
import os
import time
import uuid
import logging
from contextlib import suppress
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

import psycopg2
from dotenv import load_dotenv

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger

JOB_ID = "cve-enrichment"

# Prevent overlapping runs (cron + run-on-startup, or slow ETL)
_RUN_LOCK = asyncio.Lock()

logging.basicConfig(level=logging.INFO, format="%(levelname)s:%(message)s")

# -----------------------------
# SQL (derived steps)
# -----------------------------

SQL_ENSURE_CVE_CPE_MAP = """
DO $$
BEGIN
  DROP MATERIALIZED VIEW IF EXISTS cve_cpe_map;

  EXECUTE $mv$
    CREATE MATERIALIZED VIEW cve_cpe_map AS
    SELECT DISTINCT
      cve_id,
      cpe23
    FROM cve_cpes
    WHERE cpe23 IS NOT NULL
  $mv$;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname='ix_cve_cpe_map_cve_id'
  ) THEN
    EXECUTE 'CREATE INDEX ix_cve_cpe_map_cve_id ON cve_cpe_map (cve_id)';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE indexname='ux_cve_cpe_map_cve_cpe'
  ) THEN
    EXECUTE 'CREATE UNIQUE INDEX ux_cve_cpe_map_cve_cpe ON cve_cpe_map (cve_id, cpe23)';
  END IF;
END $$;
"""

SQL_REFRESH_CVE_CPE_MAP_CONCUR = "REFRESH MATERIALIZED VIEW CONCURRENTLY cve_cpe_map;"
SQL_REFRESH_CVE_CPE_MAP_NONCONCUR = "REFRESH MATERIALIZED VIEW cve_cpe_map;"

SQL_REBUILD_CVE_CPE_MAP = """
DROP MATERIALIZED VIEW IF EXISTS cve_cpe_map;
CREATE MATERIALIZED VIEW cve_cpe_map AS
SELECT DISTINCT
  cve_id,
  cpe23
FROM cve_cpes
WHERE cpe23 IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_cve_cpe_map_cve_id ON cve_cpe_map (cve_id);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cve_cpe_map_cve_cpe ON cve_cpe_map (cve_id, cpe23);
"""

SQL_REFRESH_AIN_CONCUR = "REFRESH MATERIALIZED VIEW CONCURRENTLY asset_identifiers_norm;"
SQL_REFRESH_AIN_NONCONCUR = "REFRESH MATERIALIZED VIEW asset_identifiers_norm;"

SQL_INSERT_ASSET_CVE = """
INSERT INTO asset_cve (asset_id, cve_id)
SELECT DISTINCT
  a.id AS asset_id,
  c.id
FROM assets a
JOIN asset_identifiers_norm ain ON ain.asset_id = a.id
JOIN cve_cpe_map m ON m.cpe23 = ain.cpe23
JOIN cves c ON c.id = m.cve_id
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_INSERT_ASSET_VULNS = """
INSERT INTO asset_vulns (asset_id, cve_id)
SELECT DISTINCT
  a.id AS asset_id,
  c.id
FROM assets a
JOIN asset_identifiers_norm ain ON ain.asset_id = a.id
JOIN cve_cpe_map m ON m.cpe23 = ain.cpe23
JOIN cves c ON c.id = m.cve_id
ON CONFLICT (asset_id, cve_id) DO NOTHING;
"""

SQL_SYNC_CVE_DATA_FROM_CVES = """
INSERT INTO cve_data (
  id, published_date, last_modified, severity, cvss_score, description
)
SELECT
  c.id,
  c.published_date,
  c.last_modified,
  c.severity,
  c.cvss,
  c.description
FROM cves c
ON CONFLICT (id) DO UPDATE SET
  published_date = EXCLUDED.published_date,
  last_modified = EXCLUDED.last_modified,
  severity = EXCLUDED.severity,
  cvss_score = EXCLUDED.cvss_score,
  description = EXCLUDED.description;
"""

SQL_UPSERT_ASSET_HEALTH = """
INSERT INTO asset_health (asset_id, critical, high, medium, low, total, updated_at)
SELECT
  asset_id,
  COUNT(*) FILTER (WHERE severity = 'CRITICAL') AS critical,
  COUNT(*) FILTER (WHERE severity = 'HIGH')     AS high,
  COUNT(*) FILTER (WHERE severity = 'MEDIUM')   AS medium,
  COUNT(*) FILTER (WHERE severity = 'LOW')      AS low,
  COUNT(*)                                      AS total,
  NOW()                                         AS updated_at
FROM asset_vulns
GROUP BY asset_id
ON CONFLICT (asset_id) DO UPDATE SET
  critical = EXCLUDED.critical,
  high = EXCLUDED.high,
  medium = EXCLUDED.medium,
  low = EXCLUDED.low,
  total = EXCLUDED.total,
  updated_at = EXCLUDED.updated_at;
"""

SQL_REFRESH_TREND_MV = "REFRESH MATERIALIZED VIEW CONCURRENTLY mv_cve_trend_daily;"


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


def _normalize_sync_dsn(dsn: str) -> str:
    """
    psycopg2 tidak menerima scheme SQLAlchemy seperti:
      postgresql+asyncpg://...
    """
    s = (dsn or "").strip()
    if not s:
        return s
    s = s.replace("postgresql+asyncpg://", "postgresql://")
    s = s.replace("postgresql+psycopg2://", "postgresql://")
    return s


def _get_sync_dsn() -> str:
    """
    Prioritas:
      - DATABASE_URL_SYNC (kalau ada)
      - DATABASE_URL      (dibersihkan dari +asyncpg)
    """
    dsn = os.getenv("DATABASE_URL_SYNC") or os.getenv("DATABASE_URL") or ""
    dsn = _normalize_sync_dsn(dsn)
    if not dsn:
        raise RuntimeError("DATABASE_URL (or DATABASE_URL_SYNC) is not set")
    return dsn


def _run_sql(conn, sql: str, label: str) -> int:
    """
    Jalankan SQL dan kembalikan rowcount jika tersedia.
    Untuk REFRESH MV biasanya rowcount = -1 (kita konversi ke 0).
    """
    try:
        with conn.cursor() as cur:
            cur.execute(sql)
            rc = int(cur.rowcount or 0)
            if rc < 0:
                rc = 0
        logging.info("OK: %s", label)
        return rc
    except Exception as e:
        logging.exception("FAILED: %s (%s)", label, e)
        raise


def _try_refresh_cve_cpe_map(conn) -> None:
    # 1) Try concurrent refresh
    try:
        with conn.cursor() as cur:
            cur.execute(SQL_REFRESH_CVE_CPE_MAP_CONCUR)
        logging.info("OK: Refresh cve_cpe_map (concurrently)")
        return
    except Exception as e:
        logging.warning("Concurrent refresh cve_cpe_map failed: %s", e)

    # 2) Try non-concurrent refresh
    try:
        with conn.cursor() as cur:
            cur.execute(SQL_REFRESH_CVE_CPE_MAP_NONCONCUR)
        logging.info("OK: Refresh cve_cpe_map (non-concurrent)")
        return
    except Exception as e:
        logging.warning("Non-concurrent refresh cve_cpe_map failed: %s", e)

    # 3) Recovery: rebuild MV dengan DISTINCT (dedupe)
    logging.warning("Rebuilding cve_cpe_map with DISTINCT definition (dedupe)…")
    with conn.cursor() as cur:
        cur.execute(SQL_REBUILD_CVE_CPE_MAP)
    logging.info("OK: cve_cpe_map dropped & recreated")

    # refresh pertama wajib non-concurrent
    with conn.cursor() as cur:
        cur.execute(SQL_REFRESH_CVE_CPE_MAP_NONCONCUR)
    logging.info("OK: Refresh cve_cpe_map (non-concurrent, after rebuild)")


def _run_cve_enrichment_sync(days: int, refresh_analytics: bool) -> Dict[str, Any]:
    """
    BLOKING (sync) → aman dipanggil lewat asyncio.to_thread().
    """
    load_dotenv()

    sync_dsn = _get_sync_dsn()

    # untuk script ETL (yang masih sync) — beberapa implementasi butuh env ini
    os.environ["DATABASE_URL_SYNC"] = sync_dsn
    os.environ["DAYS"] = str(days)

    etl_ok = False
    etl_error: Optional[str] = None
    etl_ms = 0

    # 1) ETL NVD (ambil last N days)
    t0_etl = time.monotonic()
    try:
        from app.scripts import etl_nvd  # type: ignore
        etl_nvd.main()
        etl_ok = True
    except Exception as e:
        etl_error = e.__class__.__name__
        logging.exception("NVD ETL failed: %s", e)
    finally:
        etl_ms = int((time.monotonic() - t0_etl) * 1000)

    # 2) Derived steps (langsung ke DB)
    asset_cve_inserted = 0
    asset_vulns_inserted = 0
    cve_data_upserted = 0
    asset_health_upserted = 0
    trend_refreshed = 0

    conn = psycopg2.connect(sync_dsn)
    conn.autocommit = True

    try:
        # Ensure MV exists + index
        _run_sql(conn, SQL_ENSURE_CVE_CPE_MAP, "Ensure cve_cpe_map exists (+ indexes)")

        # Refresh cve_cpe_map with recovery
        _try_refresh_cve_cpe_map(conn)

        # Refresh asset_identifiers_norm
        try:
            _run_sql(conn, SQL_REFRESH_AIN_CONCUR, "REFRESH MATERIALIZED VIEW asset_identifiers_norm (concurrently)")
        except Exception:
            with conn.cursor() as cur:
                cur.execute(SQL_REFRESH_AIN_NONCONCUR)
            logging.info("OK: REFRESH MATERIALIZED VIEW asset_identifiers_norm (non-concurrent)")

        # Map CVE ↔ Asset
        asset_cve_inserted = _run_sql(conn, SQL_INSERT_ASSET_CVE, "Insert asset_cve (ON CONFLICT DO NOTHING)")
        asset_vulns_inserted = _run_sql(conn, SQL_INSERT_ASSET_VULNS, "Insert asset_vulns (ON CONFLICT DO NOTHING)")

        # Sync cve_data (untuk analytics endpoint)
        cve_data_upserted = _run_sql(conn, SQL_SYNC_CVE_DATA_FROM_CVES, "Upsert cve_data from cves")

        # Update asset_health summary
        asset_health_upserted = _run_sql(conn, SQL_UPSERT_ASSET_HEALTH, "Upsert asset_health")

        # Optional MV trend
        if refresh_analytics:
            with suppress(Exception):
                trend_refreshed = _run_sql(conn, SQL_REFRESH_TREND_MV, "Refresh mv_cve_trend_daily (optional)")

    finally:
        conn.close()

    return {
        "days": days,
        "refresh_analytics": (1 if refresh_analytics else 0),
        "etl_ok": (1 if etl_ok else 0),
        "etl_error": etl_error,
        "etl_ms": etl_ms,
        "asset_cve_inserted": asset_cve_inserted,
        "asset_vulns_inserted": asset_vulns_inserted,
        "cve_data_upserted": cve_data_upserted,
        "asset_health_upserted": asset_health_upserted,
        "trend_refreshed": trend_refreshed,
    }


# -----------------------------
# Async job entry (scheduler)
# -----------------------------

async def run_cve_enrichment() -> None:
    """
    Job utama CVE enrichment:
      - ETL NVD last N days
      - Refresh MV/derived tables untuk asset-vuln & analytics
    Tanpa token, tanpa panggil endpoint internal.
    """
    if _RUN_LOCK.locked():
        _print_kv("[CVE]", ts=_now_utc_iso(), status="skipped", reason="overlap")
        return

    async with _RUN_LOCK:
        run_id = str(uuid.uuid4())
        t0 = time.monotonic()

        days = _as_int(os.getenv("CVE_ENRICH_DAYS") or os.getenv("NVD_DAYS") or os.getenv("DAYS"), 7)
        refresh_analytics = _as_bool(os.getenv("REFRESH_ANALYTICS"), True)

        try:
            summary = await asyncio.to_thread(_run_cve_enrichment_sync, days, refresh_analytics)
            dt_ms = int((time.monotonic() - t0) * 1000)

            _print_result(
                "ok" if summary.get("etl_ok") else "partial",
                run_id,
                dt_ms,
                days=summary.get("days"),
                refresh_analytics=summary.get("refresh_analytics"),
                etl_ok=summary.get("etl_ok"),
                etl_ms=summary.get("etl_ms"),
                asset_cve=summary.get("asset_cve_inserted"),
                asset_vulns=summary.get("asset_vulns_inserted"),
                cve_data=summary.get("cve_data_upserted"),
                asset_health=summary.get("asset_health_upserted"),
                trend=summary.get("trend_refreshed"),
                etl_error=summary.get("etl_error") or "",
            )

        except Exception as exc:
            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "error",
                run_id,
                dt_ms,
                days=days,
                refresh_analytics=(1 if refresh_analytics else 0),
                error=exc.__class__.__name__,
            )


# -----------------------------
# Scheduler wiring for FastAPI startup
# -----------------------------

def schedule_cve_enrichment(app) -> None:
    """
    Called from FastAPI startup. Schedules the CVE enrichment job via APScheduler.
    """
    enabled = _as_bool(
        os.getenv("WORKER_ENABLE_CVE_ENRICHMENT") or os.getenv("WORKER_ENABLE_NVD_REFRESH"),
        False,
    )
    cron = _strip_quotes(os.getenv("CRON_CVE_ENRICHMENT") or os.getenv("CRON_NVD_REFRESH") or "0 */6 * * *")
    run_on_startup = _as_bool(
        os.getenv("CVE_ENRICH_RUN_ON_STARTUP") or os.getenv("NVD_REFRESH_RUN_ON_STARTUP"),
        False,
    )

    days = _as_int(os.getenv("CVE_ENRICH_DAYS") or os.getenv("NVD_DAYS") or os.getenv("DAYS"), 7)
    refresh_analytics = _as_bool(os.getenv("REFRESH_ANALYTICS"), True)

    _print_kv(
        "[CVE]",
        enable=(1 if enabled else 0),
        cron=cron,
        days=days,
        refresh_analytics=(1 if refresh_analytics else 0),
    )

    if not enabled:
        _print_kv("[CVE]", status="disabled")
        return

    scheduler: Optional[AsyncIOScheduler] = getattr(app.state, "scheduler", None)
    if not scheduler or not isinstance(scheduler, AsyncIOScheduler):
        tz = os.getenv("SCHEDULER_TZ", "UTC")
        scheduler = AsyncIOScheduler(timezone=tz)
        scheduler.start()
        app.state.scheduler = scheduler

    try:
        scheduler.remove_job(JOB_ID)
    except Exception:
        pass

    misfire_grace = _as_int(os.getenv("CVE_ENRICH_MISFIRE_GRACE_SECONDS"), 900)

    scheduler.add_job(
        run_cve_enrichment,
        CronTrigger.from_crontab(cron),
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
            app.state.cve_enrich_task = asyncio.create_task(run_cve_enrichment())
        except Exception:
            pass


if __name__ == "__main__":
    # Allow manual run:
    #   WORKER_ENABLE_CVE_ENRICHMENT=1 CVE_ENRICH_RUN_ON_STARTUP=1 python -m app.workers.nvd_refresh
    async def _run_once():
        await run_cve_enrichment()

    asyncio.run(_run_once())
