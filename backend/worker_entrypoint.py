#!/usr/bin/env python3
"""
Worker Entrypoint for CTIAPP Background Tasks
==============================================

This script runs all background worker processes in a separate container:
- Outbox Worker: Processes notification queue
- Ransomware Sync: Syncs ransomware data from external sources
- CVE Enrichment: Updates CVE data from NVD

The workers run concurrently using asyncio tasks.
"""


import os
import sys
import asyncio
import signal
from typing import Optional

# Setup path for imports
sys.path.insert(0, os.path.dirname(__file__))

from dotenv import load_dotenv

# Load environment variables
load_dotenv()

# Import database setup
from app.database import engine, Base
from app.database import AsyncSessionLocal

# Import model modules so their tables are registered
import app.tenant
import app.db_models
import app.models.user
import app.models_report


def _env_true(name: str, default: bool = False) -> bool:
    """Check if environment variable is set to true."""
    v = os.getenv(name)
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


def _get_int_env(name: str, default: int) -> int:
    """Get integer value from environment variable."""
    try:
        return int(os.getenv(name, str(default)))
    except Exception:
        return default


# Worker enable flags
ENABLE_OUTBOX = _env_true("WORKER_ENABLE_OUTBOX", default=True)
ENABLE_RANSOMWARE = _env_true("WORKER_ENABLE_RANSOMWARE_SYNC", default=True)
ENABLE_CVE_ENRICHMENT = _env_true("WORKER_ENABLE_CVE_ENRICHMENT", default=True)
ENABLE_OSINT_SCRAPER = _env_true("WORKER_ENABLE_OSINT_SCRAPER", default=False)
ENABLE_SESSION_CLEANUP = _env_true("WORKER_ENABLE_SESSION_CLEANUP", default=True)

# Worker settings
OUTBOX_POLL_SECONDS = float(os.getenv("OUTBOX_POLL_SECONDS", "2.0"))
OSINT_SCRAPER_EVERY_MINUTES = _get_int_env("OSINT_SCRAPER_EVERY_MINUTES", 60)
SESSION_CLEANUP_EVERY_HOURS = _get_int_env("SESSION_CLEANUP_EVERY_HOURS", 24)
SESSION_RETENTION_DAYS = _get_int_env("SESSION_RETENTION_DAYS", 30)


class WorkerManager:
    """Manages all background worker tasks."""

    def __init__(self):
        self.tasks = []
        self.shutdown_event = asyncio.Event()

    async def setup_database(self):
        """Initialize database tables."""
        print("[WORKER] Initializing database...")
        try:
            async with engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
            print("[WORKER] Database initialized successfully")
        except Exception as e:
            print(f"[WORKER] Database initialization error: {e}")
            raise

    async def start_outbox_worker(self):
        """Start the outbox worker for processing notifications."""
        try:
            from app.workers.outbox_worker import run_outbox_worker
            print(f"[WORKER] Starting outbox worker (poll every {OUTBOX_POLL_SECONDS}s)...")
            await run_outbox_worker(poll_seconds=OUTBOX_POLL_SECONDS)
        except Exception as e:
            print(f"[WORKER] Outbox worker error: {e}")
            raise

    async def start_ransomware_sync(self):
        """Start the ransomware data sync scheduler."""
        try:
            from app.workers.ransomware_live import schedule_ransomware_sync
            print("[WORKER] Starting ransomware sync scheduler...")
            
            # Create a simple app-like object for compatibility
            class AppState:
                def __init__(self):
                    self.scheduler = None
            
            app_state = AppState()
            schedule_ransomware_sync(app_state)
            
            # Keep the task alive
            while not self.shutdown_event.is_set():
                await asyncio.sleep(60)
                
        except Exception as e:
            print(f"[WORKER] Ransomware sync error: {e}")
            raise

    async def start_cve_enrichment(self):
        """Start the CVE enrichment scheduler."""
        try:
            from app.workers.nvd_refresh import schedule_cve_enrichment
            print("[WORKER] Starting CVE enrichment scheduler...")
            
            # Create a simple app-like object for compatibility
            class AppState:
                def __init__(self):
                    self.scheduler = None
            
            app_state = AppState()
            schedule_cve_enrichment(app_state)
            
            # Keep the task alive
            while not self.shutdown_event.is_set():
                await asyncio.sleep(60)
                
        except Exception as e:
            print(f"[WORKER] CVE enrichment error: {e}")
            raise

    async def start_osint_scraper(self):
        """Start the OSINT scraper if configured."""
        if not ENABLE_OSINT_SCRAPER:
            print("[WORKER] OSINT scraper disabled (WORKER_ENABLE_OSINT_SCRAPER=false)")
            return

        if OSINT_SCRAPER_EVERY_MINUTES <= 0:
            print("[WORKER] OSINT scraper disabled (OSINT_SCRAPER_EVERY_MINUTES=0)")
            return

        try:
            from app.routes import osint_scraper_routes
            if hasattr(osint_scraper_routes, "periodic_scrape_task"):
                print(f"[WORKER] Starting OSINT scraper (every {OSINT_SCRAPER_EVERY_MINUTES} min)...")
                
                # Create a simple app-like object
                class AppState:
                    pass
                
                app_state = AppState()
                await osint_scraper_routes.periodic_scrape_task(
                    app_state, 
                    every_minutes=OSINT_SCRAPER_EVERY_MINUTES
                )
            else:
                print("[WORKER] OSINT scraper not available")
        except ImportError:
            print("[WORKER] OSINT scraper module not found")
        except Exception as e:
            print(f"[WORKER] OSINT scraper error: {e}")

    async def start_session_cleanup(self):
        """Periodically cleanup old revoked sessions."""
        if not ENABLE_SESSION_CLEANUP:
            print("[WORKER] Session cleanup disabled (WORKER_ENABLE_SESSION_CLEANUP=false)")
            return

        interval_hours = max(1, SESSION_CLEANUP_EVERY_HOURS)
        retention_days = max(1, SESSION_RETENTION_DAYS)
        sleep_seconds = interval_hours * 3600

        print(
            f"[WORKER] Starting session cleanup (every {interval_hours}h, retention {retention_days} days)..."
        )

        from app.services.sessions import cleanup_old_sessions

        while not self.shutdown_event.is_set():
            try:
                async with AsyncSessionLocal() as session:
                    deleted = await cleanup_old_sessions(
                        session,
                        retention_days=retention_days,
                        commit=True,
                    )
                print(f"[WORKER] Session cleanup completed (deleted={deleted})")
            except Exception as e:
                print(f"[WORKER] Session cleanup error: {e}")

            try:
                await asyncio.wait_for(self.shutdown_event.wait(), timeout=sleep_seconds)
            except asyncio.TimeoutError:
                continue

    async def run(self):
        """Run all enabled workers."""
        print("=" * 60)
        print("CTIAPP Worker Manager Starting")
        print("=" * 60)
        print(f"Outbox Worker: {'ENABLED' if ENABLE_OUTBOX else 'DISABLED'}")
        print(f"Ransomware Sync: {'ENABLED' if ENABLE_RANSOMWARE else 'DISABLED'}")
        print(f"CVE Enrichment: {'ENABLED' if ENABLE_CVE_ENRICHMENT else 'DISABLED'}")
        print(f"OSINT Scraper: {'ENABLED' if ENABLE_OSINT_SCRAPER else 'DISABLED'}")
        print(f"Session Cleanup: {'ENABLED' if ENABLE_SESSION_CLEANUP else 'DISABLED'}")
        print("=" * 60)

        # Initialize database
        await self.setup_database()

        # Start workers based on configuration
        if ENABLE_OUTBOX:
            task = asyncio.create_task(self.start_outbox_worker())
            self.tasks.append(task)

        if ENABLE_RANSOMWARE:
            task = asyncio.create_task(self.start_ransomware_sync())
            self.tasks.append(task)

        if ENABLE_CVE_ENRICHMENT:
            task = asyncio.create_task(self.start_cve_enrichment())
            self.tasks.append(task)

        # Start OSINT scraper if configured
        task = asyncio.create_task(self.start_osint_scraper())
        self.tasks.append(task)

        # Start session cleanup worker
        task = asyncio.create_task(self.start_session_cleanup())
        self.tasks.append(task)

        if not self.tasks:
            print("[WORKER] No workers enabled! Exiting...")
            return

        print(f"[WORKER] Started {len(self.tasks)} worker task(s)")
        print("[WORKER] Press Ctrl+C to stop...")

        # Wait for all tasks
        try:
            await asyncio.gather(*self.tasks)
        except asyncio.CancelledError:
            print("[WORKER] Shutting down...")
        except Exception as e:
            print(f"[WORKER] Unexpected error: {e}")
            raise

    async def shutdown(self):
        """Gracefully shutdown all workers."""
        print("[WORKER] Shutdown signal received")
        self.shutdown_event.set()

        # Cancel all tasks
        for task in self.tasks:
            if not task.done():
                task.cancel()

        # Wait for tasks to complete
        if self.tasks:
            await asyncio.gather(*self.tasks, return_exceptions=True)

        print("[WORKER] All workers stopped")


# Global worker manager instance
worker_manager: Optional[WorkerManager] = None


def signal_handler(signum, frame):
    """Handle shutdown signals."""
    print(f"\n[WORKER] Received signal {signum}")
    if worker_manager:
        asyncio.create_task(worker_manager.shutdown())


async def main():
    """Main entry point for worker process."""
    global worker_manager

    # Setup signal handlers
    signal.signal(signal.SIGINT, signal_handler)
    signal.signal(signal.SIGTERM, signal_handler)

    # Create and run worker manager
    worker_manager = WorkerManager()
    
    try:
        await worker_manager.run()
    except KeyboardInterrupt:
        print("\n[WORKER] Keyboard interrupt received")
    except Exception as e:
        print(f"[WORKER] Fatal error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
    finally:
        await worker_manager.shutdown()
        print("[WORKER] Exiting")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\n[WORKER] Stopped by user")
        sys.exit(0)
