# backend/app/workers/ransomware_live.py


import os
import asyncio
import time
import uuid
from datetime import datetime, timezone
from typing import Optional, Any

import httpx
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from sqlalchemy.ext.asyncio import async_sessionmaker
from zoneinfo import ZoneInfo

from app.database import engine
from app.integrations.ransomware_live_client import RansomwareLiveClient
from app.services.ransomware_sync import sync_recent_victims, sync_stats_daily

JOB_ID = "ransomware-sync"
_RUN_LOCK = asyncio.Lock()


# -----------------------------
# Helpers
# -----------------------------
def _now_utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _as_bool(v: Optional[str], default: bool = False) -> bool:
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


def _as_int(v: Optional[str], default: int) -> int:
    try:
        return int(str(v).strip())
    except Exception:
        return default


def _strip_quotes(v: str) -> str:
    s = (v or "").strip()
    if len(s) >= 2 and ((s[0] == s[-1] == '"') or (s[0] == s[-1] == "'")):
        return s[1:-1].strip()
    return s


def _sanitize_order(v: Optional[str]) -> str:
    s = (v or "discovered").strip().lower()
    return s if s in {"discovered", "published"} else "discovered"


def _print_kv(prefix: str, **fields: Any) -> None:
    parts = [f"{k}={v}" for k, v in fields.items()]
    print(f"{prefix} " + " ".join(parts))


def _print_result(status: str, run_id: str, duration_ms: int, **fields: Any) -> None:
    _print_kv(
        "[RANSOM]",
        ts=_now_utc_iso(),
        status=status,
        run_id=run_id,
        duration_ms=duration_ms,
        **fields,
    )


# -----------------------------
# Core job
# -----------------------------
async def run_ransomware_sync() -> None:
    """
    Sync ransomware.live ingestion WITHOUT calling internal API endpoints.
    So it does NOT require any Bearer token (no 401).
    """
    if _RUN_LOCK.locked():
        _print_kv("[RANSOM]", ts=_now_utc_iso(), status="skipped", reason="overlap")
        return

    async with _RUN_LOCK:
        run_id = str(uuid.uuid4())
        t0 = time.monotonic()

        order = _sanitize_order(os.getenv("RANSOMWARE_SYNC_ORDER"))
        lookback_days = _as_int(os.getenv("RANSOMWARE_SYNC_LOOKBACK_DAYS"), 7)
        batch = _as_int(os.getenv("RANSOMWARE_SYNC_BATCH_SIZE"), 500)

        victims_fetched = 0
        victims_inserted = 0
        victims_updated = 0
        victims_skipped = 0
        victims_errors = 0

        stats_upserted = 0
        stats_as_of: Optional[str] = None

        session_factory = async_sessionmaker(bind=engine, expire_on_commit=False)

        client: Optional[RansomwareLiveClient] = None
        try:
            client = RansomwareLiveClient()

            # Victims sync
            async with session_factory() as session:
                vres = await sync_recent_victims(
                    session=session,
                    client=client,
                    order=order,
                    lookback_days=lookback_days,
                    limit=batch,
                )

            victims_fetched = int(vres.get("fetched") or 0)
            victims_inserted = int(vres.get("inserted") or 0)
            victims_updated = int(vres.get("updated") or 0)
            victims_skipped = int(vres.get("skipped") or 0)
            victims_errors = int(vres.get("errors_count") or 0)

            # Stats sync
            async with session_factory() as session:
                sres = await sync_stats_daily(session=session, client=client)

            stats_upserted = 1
            stats_as_of = sres.get("as_of_date")

            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "ok",
                run_id,
                dt_ms,
                order=order,
                lookback_days=lookback_days,
                batch=batch,
                fetched=victims_fetched,
                inserted=victims_inserted,
                updated=victims_updated,
                skipped=victims_skipped,
                errors=victims_errors,
                stats_upserted=stats_upserted,
                stats_as_of=stats_as_of,
            )

        except httpx.HTTPStatusError as exc:
            dt_ms = int((time.monotonic() - t0) * 1000)
            code = getattr(getattr(exc, "response", None), "status_code", None)
            _print_result(
                "error",
                run_id,
                dt_ms,
                order=order,
                lookback_days=lookback_days,
                batch=batch,
                fetched=victims_fetched,
                inserted=victims_inserted,
                updated=victims_updated,
                skipped=victims_skipped,
                errors=(victims_errors + 1),
                error="HTTPStatusError",
                http_status=code,
            )
        except Exception as exc:
            dt_ms = int((time.monotonic() - t0) * 1000)
            _print_result(
                "error",
                run_id,
                dt_ms,
                order=order,
                lookback_days=lookback_days,
                batch=batch,
                fetched=victims_fetched,
                inserted=victims_inserted,
                updated=victims_updated,
                skipped=victims_skipped,
                errors=(victims_errors + 1),
                error=exc.__class__.__name__,
            )
        finally:
            if client:
                try:
                    await client.close()
                except Exception:
                    pass


# -----------------------------
# Scheduler wiring for FastAPI startup
# -----------------------------
def schedule_ransomware_sync(app) -> None:
    """
    Idempotent: safe to call multiple times.
    Re-uses app.state.scheduler if present.
    """
    enabled = _as_bool(os.getenv("WORKER_ENABLE_RANSOMWARE"), False)
    cron = _strip_quotes(os.getenv("CRON_RANSOMWARE_SYNC", "*/30 * * * *"))
    run_on_startup = _as_bool(os.getenv("RANSOMWARE_RUN_ON_STARTUP"), False)

    tz_name = (os.getenv("SCHEDULER_TIMEZONE") or "UTC").strip()
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")
        tz_name = "UTC"

    order = _sanitize_order(os.getenv("RANSOMWARE_SYNC_ORDER"))

    _print_kv(
        "[RANSOM]",
        enable=(1 if enabled else 0),
        cron=cron,
        tz=tz_name,
        order=order,
        lookback_days=_as_int(os.getenv("RANSOMWARE_SYNC_LOOKBACK_DAYS"), 7),
        batch=_as_int(os.getenv("RANSOMWARE_SYNC_BATCH_SIZE"), 500),
    )

    if not enabled:
        _print_kv("[RANSOM]", status="disabled")
        return

    scheduler: Optional[AsyncIOScheduler] = getattr(app, "scheduler", None)
    if not scheduler or not isinstance(scheduler, AsyncIOScheduler):
        scheduler = AsyncIOScheduler(timezone=tz)
        scheduler.start()
        app.scheduler = scheduler

    try:
        scheduler.remove_job(JOB_ID)
    except Exception:
        pass

    misfire_grace = _as_int(os.getenv("RANSOMWARE_MISFIRE_GRACE_SECONDS"), 900)

    try:
        trigger = CronTrigger.from_crontab(cron, timezone=tz)
    except Exception:
        cron = "*/30 * * * *"
        trigger = CronTrigger.from_crontab(cron, timezone=tz)

    scheduler.add_job(
        run_ransomware_sync,
        trigger=trigger,
        id=JOB_ID,
        name=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=misfire_grace,
    )

    _print_kv("[RANSOM]", status="scheduled", job_id=JOB_ID, cron=cron)

    if run_on_startup:
        _print_kv("[RANSOM]", status="run-on-startup", action="triggering-once")
        try:
            asyncio.create_task(run_ransomware_sync())
        except Exception:
            pass
