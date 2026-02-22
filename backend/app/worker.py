# backend/app/worker.py
"""
CTI App — Background Scheduler Worker
- Menjalankan job periodik (ETL NVD, refresh MV trend, OSINT scraping, Outbox dispatcher)
- Aman dijalankan sebagai container/service terpisah dari FastAPI.
- Tidak bergantung pada internal modul-db yang spesifik; untuk refresh MV, worker memanggil endpoint HTTP
  /api/cves/trend/refresh yang sudah tersedia di backend.
"""


import os
import sys
import asyncio
import signal
import logging
from datetime import datetime, timezone
from typing import Optional

# APScheduler (async)
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from apscheduler.triggers.interval import IntervalTrigger

# ---------- Config via env ----------
TZ = os.getenv("TIMEZONE", "Asia/Jakarta")
BACKEND_URL = os.getenv("BACKEND_INTERNAL_URL", "http://backend:8000")

# Toggle features
EN_NVD = os.getenv("WORKER_ENABLE_NVD_REFRESH", "1") not in ("0", "false", "False")
EN_MV = os.getenv("WORKER_ENABLE_MV_REFRESH", "1") not in ("0", "false", "False")
EN_SCRAPER = os.getenv("WORKER_ENABLE_SCRAPER", "1") not in ("0", "false", "False")
EN_OUTBOX = os.getenv("WORKER_ENABLE_OUTBOX", "1") not in ("0", "false", "False")

# Schedules (cron-like)
CRON_NVD = os.getenv("CRON_NVD", "30 1 * * *")          # 01:30 setiap hari
CRON_MV = os.getenv("CRON_MV", "15 2 * * *")            # 02:15 setiap hari
INTV_MV_CATCHUP_MIN = int(os.getenv("INTV_MV_CATCHUP_MIN", "60"))  # hourly
INTV_SCRAPER_MIN = int(os.getenv("INTV_SCRAPER_MIN", "30"))
INTV_OUTBOX_SEC = int(os.getenv("INTV_OUTBOX_SEC", "60"))

LOG_LEVEL = os.getenv("WORKER_LOG_LEVEL", "INFO").upper()


# ---------- Logging ----------
logging.basicConfig(
    level=getattr(logging, LOG_LEVEL, logging.INFO),
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("worker")


# ---------- Utilities ----------
async def run_cmd(description: str, *argv: str, timeout: Optional[int] = None) -> int:
    """Run CLI task (module/script) asynchronously with logging."""
    log.info("JOB START: %s → %s", description, " ".join(argv))
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
        )
        try:
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            log.error("JOB TIMEOUT: %s", description)
            return 124
        if stdout:
            for line in stdout.decode(errors="ignore").splitlines():
                log.debug("[%s] %s", description, line)
        rc = proc.returncode
        if rc == 0:
            log.info("JOB OK: %s", description)
        else:
            log.error("JOB FAIL: %s (rc=%s)", description, rc)
        return rc
    except FileNotFoundError:
        log.exception("Command not found for job %s", description)
        return 127
    except Exception:
        log.exception("Unexpected error while running job %s", description)
        return 1


async def http_post(url: str, timeout: int = 120) -> int:
    """Minimal HTTP POST using stdlib (threaded) to avoid extra deps."""
    import urllib.request
    import urllib.error

    def _do():
        req = urllib.request.Request(url, method="POST")
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status

    log.info("HTTP POST ⇒ %s", url)
    try:
        status = await asyncio.to_thread(_do)
        log.info("HTTP %s → %s", url, status)
        return status
    except urllib.error.HTTPError as e:
        log.error("HTTP ERROR %s → %s %s", url, e.code, e.reason)
        return e.code
    except Exception:
        log.exception("HTTP ERROR %s", url)
        return 599


# ---------- Jobs ----------
async def job_nvd_refresh():
    # Jalankan pipeline ETL NVD (module existing)
    # Catatan: gunakan module -m agar import path konsisten di image backend
    await run_cmd("nvd_refresh", sys.executable, "-m", "app.jobs.nvd_refresh")

async def job_refresh_mv():
    # Refresh materialized view via endpoint backend (sudah ada)
    url = f"{BACKEND_URL.rstrip('/')}/api/cves/trend/refresh"
    status = await http_post(url, timeout=300)
    if status // 100 != 2:
        log.error("Refresh MV HTTP failed: %s", status)

async def job_osint_scrape():
    # Jalankan agregator web-scraper OSINT (module existing)
    await run_cmd("osint_aggregator", sys.executable, "-m", "app.scrapers.osint_aggregator")

async def job_outbox_dispatch():
    # Jalankan outbox dispatcher (module existing)
    await run_cmd("outbox_dispatch", sys.executable, "-m", "app.jobs.outbox_dispatch")

# ---------- Scheduler setup ----------
def _add_cron(sched: AsyncIOScheduler, fn, cron_expr: str, job_id: str, jitter: int = 30):
    # cron_expr: "m h dom mon dow"  (5 fields)
    try:
        m, h, dom, mon, dow = cron_expr.split()
        trigger = CronTrigger(minute=m, hour=h, day=dom, month=mon, day_of_week=dow, timezone=TZ)
        sched.add_job(fn, trigger, id=job_id, coalesce=True, misfire_grace_time=3600, jitter=jitter, max_instances=1, replace_existing=True)
        log.info("Scheduled %s: %s (TZ=%s)", job_id, cron_expr, TZ)
    except Exception:
        log.exception("Invalid cron for %s: %s", job_id, cron_expr)
        raise

def _add_interval_minutes(sched: AsyncIOScheduler, fn, minutes: int, job_id: str, jitter: int = 10):
    sched.add_job(fn, IntervalTrigger(minutes=minutes, timezone=TZ),
                  id=job_id, coalesce=True, misfire_grace_time=1800, jitter=jitter, max_instances=1, replace_existing=True)
    log.info("Scheduled %s every %s min", job_id, minutes)

def _add_interval_seconds(sched: AsyncIOScheduler, fn, seconds: int, job_id: str, jitter: int = 2):
    sched.add_job(fn, IntervalTrigger(seconds=seconds, timezone=TZ),
                  id=job_id, coalesce=True, misfire_grace_time=300, jitter=jitter, max_instances=1, replace_existing=True)
    log.info("Scheduled %s every %s sec", job_id, seconds)

async def main(run_now: Optional[str] = None):
    log.info("Worker booting… TZ=%s, backend=%s", TZ, BACKEND_URL)

    scheduler = AsyncIOScheduler(timezone=TZ)
    scheduler.start()

    # Jobs
    if EN_NVD:
        _add_cron(scheduler, job_nvd_refresh, CRON_NVD, "nvd_refresh")
    if EN_MV:
        _add_cron(scheduler, job_refresh_mv, CRON_MV, "refresh_mv_daily")
        if INTV_MV_CATCHUP_MIN > 0:
            _add_interval_minutes(scheduler, job_refresh_mv, INTV_MV_CATCHUP_MIN, "refresh_mv_catchup")
    if EN_SCRAPER and INTV_SCRAPER_MIN > 0:
        _add_interval_minutes(scheduler, job_osint_scrape, INTV_SCRAPER_MIN, "osint_scrape")
    if EN_OUTBOX and INTV_OUTBOX_SEC > 0:
        _add_interval_seconds(scheduler, job_outbox_dispatch, INTV_OUTBOX_SEC, "outbox_dispatch")

    # Optional immediate run for a job id (debug/manual)
    if run_now:
        # Peta nama-ringkas → fungsi
        mapping = {
            "nvd": job_nvd_refresh,
            "mv": job_refresh_mv,
            "scrape": job_osint_scrape,
            "outbox": job_outbox_dispatch,
        }
        fn = mapping.get(run_now)
        if fn:
            log.info("Run-now requested: %s", run_now)
            await fn()
        else:
            log.warning("Unknown run-now key: %s (valid: %s)", run_now, ", ".join(mapping))

    # Graceful shutdown hooks
    loop = asyncio.get_running_loop()
    stop_event = asyncio.Event()

    def _stop(*_):
        log.info("Stopping worker…")
        try:
            scheduler.shutdown(wait=False)
        except Exception:
            pass
        stop_event.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, _stop)
        except NotImplementedError:
            # Windows event loop may not support add_signal_handler
            pass

    await stop_event.wait()
    log.info("Worker stopped.")

if __name__ == "__main__":
    run_now_arg = None
    if len(sys.argv) >= 3 and sys.argv[1] in ("--run-now", "-r"):
        run_now_arg = sys.argv[2]
    asyncio.run(main(run_now_arg))
