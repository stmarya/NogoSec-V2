# app/workers/outbox_worker.py

import json
import asyncio
from datetime import datetime, timedelta, timezone
from typing import Tuple, Dict, Any

from sqlalchemy import select, update, and_, or_

from app.database import AsyncSessionLocal
from app.models_report import NotificationOutbox, JobStatus
from app.services.notify import build_message_text, send_telegram

from app.workers.job_line import Timer, job_line

# Backoff retry (seconds)
BACKOFF = [5, 30, 120, 300, 900]


def _now_utc():
    return datetime.now(timezone.utc)


async def _process_one(row_id) -> Tuple[bool, str | None]:
    """
    Return: (ok, error_type_or_none)
    """
    async with AsyncSessionLocal() as session:
        row = await session.get(NotificationOutbox, row_id)
        if not row:
            return (False, "not_found")
        
        # If already done, skip (idempotency)
        if row.status == JobStatus.done:
             return (True, "already_done")

        try:
            # Construct message
            msg = build_message_text(row.payload or {}, for_telegram=True)
            if not msg:
                raise RuntimeError("Formatter returned empty message")

            print(f"[OUTBOX] sending → id={row.id} ch={row.channel} attempts={row.attempts}")
            
            # Send (Telegram only for now)
            res = await send_telegram(msg)
            ok = bool(res.get("ok"))

            # Update DB
            await session.execute(
                update(NotificationOutbox)
                .where(NotificationOutbox.id == row.id)
                .values(
                    status=JobStatus.done if ok else JobStatus.error,
                    attempts=(row.attempts or 0) + 1,
                    next_attempt_at=None if ok else _now_utc() + timedelta(seconds=BACKOFF[min((row.attempts or 0), len(BACKOFF) - 1)]),
                    last_error=None if ok else (res.get("text") or res.get("error") or "unknown"),
                    sent_at=_now_utc() if ok else None,
                    response=res,
                    updated_at=_now_utc(),
                )
            )
            await session.commit()
            print(f"[OUTBOX] result  → id={row.id} ok={ok} status={'done' if ok else 'error'}")
            return (ok, None if ok else "send_failed")

        except Exception as e:
            attempts = (row.attempts or 0) + 1
            delay = BACKOFF[min(attempts - 1, len(BACKOFF) - 1)]
            await session.execute(
                update(NotificationOutbox)
                .where(NotificationOutbox.id == row.id)
                .values(
                    status=JobStatus.error,
                    attempts=attempts,
                    next_attempt_at=_now_utc() + timedelta(seconds=delay),
                    last_error=str(e),
                    updated_at=_now_utc(),
                )
            )
            await session.commit()
            print(f"[OUTBOX] error   → id={row.id} err={e!r}")
            return (False, type(e).__name__)


async def run_outbox_worker(poll_seconds: float = 2.0):
    print("[OUTBOX] worker started")
    
    while True:
        try:
            # Find next job
            # 1. status=queued
            # 2. status=error AND next_attempt_at <= now
            async with AsyncSessionLocal() as session:
                q = (
                    select(NotificationOutbox.id)
                    .where(
                        or_(
                            NotificationOutbox.status == JobStatus.queued,
                            and_(
                                NotificationOutbox.status == JobStatus.error,
                                NotificationOutbox.next_attempt_at <= _now_utc()
                            )
                        )
                    )
                    .order_by(NotificationOutbox.created_at.asc())
                    .limit(1)
                    .with_for_update(skip_locked=True)
                )
                
                # NOTE: with_for_update might not work perfect with asyncpg if not in transaction block,
                # but here we just want to grab an ID.
                # Actually, skipping locked is good for multiple workers (if any).
                
                res = await session.execute(q)
                row_id = res.scalar_one_or_none()

            if row_id:
                t = Timer()
                print(f"[OUTBOX] picked 1 job(s)")
                ok, err = await _process_one(row_id)
                # log if needed
                # job_line("OUTBOX", status="ok" if ok else "error", id=row_id, duration_ms=t.ms())
            else:
                # No jobs, sleep
                await asyncio.sleep(poll_seconds)

        except Exception as e:
            print(f"[OUTBOX] loop error: {e}")
            await asyncio.sleep(poll_seconds)
