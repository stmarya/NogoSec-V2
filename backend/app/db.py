# backend/app/db.py


import os
from typing import Any, Optional, Sequence

import asyncpg
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import NoSuchModuleError


def _redact_url(url: str) -> str:
    """Render URL tanpa password (aman untuk error message/log)."""
    try:
        return make_url(url).render_as_string(hide_password=True)
    except Exception:
        return "<invalid DATABASE_URL>"


def _require_env(key: str) -> str:
    val = (os.getenv(key) or "").strip()
    if not val:
        raise RuntimeError(f"{key} env is not set")
    return val


def _to_asyncpg_dsn(database_url: str) -> str:
    """
    asyncpg menerima 'postgresql://' / 'postgres://'.
    Jika env memakai 'postgresql+asyncpg://', konversi jadi 'postgresql://'.
    """
    u = make_url(database_url)
    if u.drivername == "postgresql+asyncpg":
        u = u.set(drivername="postgresql")
    return u.render_as_string(hide_password=False)


def _build_sync_engine(database_url: str) -> Engine:
    """
    Sync SQLAlchemy engine tidak bisa pakai driver asyncpg.
    Jika DATABASE_URL async, coba konversi ke driver sync yang tersedia.
    """
    u = make_url(database_url)

    candidates: list[str]
    if u.drivername == "postgresql+asyncpg":
        # urutan coba driver sync yang umum
        candidates = ["postgresql+psycopg2", "postgresql+psycopg", "postgresql"]
    else:
        candidates = [u.drivername]

    last_err: Optional[Exception] = None
    for drv in candidates:
        try:
            url_try = u.set(drivername=drv)
            return create_engine(
                url_try.render_as_string(hide_password=False),
                pool_pre_ping=True,
                future=True,
            )
        except NoSuchModuleError as e:
            last_err = e
            continue

    raise RuntimeError(
        "No suitable PostgreSQL sync driver found for SQLAlchemy. "
        "Install one of: psycopg2-binary or psycopg.\n"
        f"DATABASE_URL (redacted): {_redact_url(database_url)}\n"
        f"Original driver: {u.drivername!r}"
    ) from last_err


# ===================== Public exports =====================

# ✅ No hard-coded fallback (fix Sonar secrets)
DATABASE_URL = _require_env("DATABASE_URL")

# SQLAlchemy engine for sync queries (used in routes/cve_routes.py)
engine: Engine = _build_sync_engine(DATABASE_URL)


class _DB:
    """AsyncPG pool wrapper (safe + typed)."""

    def __init__(self, dsn: str | None = None):
        # dsn opsional untuk test; kalau kosong ambil env saat connect()
        self._database_url = (dsn or os.getenv("DATABASE_URL") or "").strip()
        self._dsn_asyncpg = _to_asyncpg_dsn(self._database_url) if self._database_url else ""
        self.pool: asyncpg.Pool | None = None

    def _require_pool(self) -> asyncpg.Pool:
        # ✅ Fix Pylance: setelah guard ini, pool bukan None
        pool = self.pool
        if pool is None:
            raise RuntimeError("DB pool not initialized. Call 'await db.connect()' first.")
        return pool

    async def connect(self) -> None:
        if self.pool is not None:
            return  # idempotent

        database_url = (self._database_url or os.getenv("DATABASE_URL") or "").strip()
        if not database_url:
            raise RuntimeError("DATABASE_URL env is not set")

        self._database_url = database_url
        self._dsn_asyncpg = _to_asyncpg_dsn(database_url)

        min_size = int(os.getenv("DB_POOL_MIN_SIZE", "1"))
        max_size = int(os.getenv("DB_POOL_MAX_SIZE", "10"))
        command_timeout = float(os.getenv("DB_COMMAND_TIMEOUT", "60"))

        self.pool = await asyncpg.create_pool(
            dsn=self._dsn_asyncpg,
            min_size=min_size,
            max_size=max_size,
            command_timeout=command_timeout,
        )

    async def disconnect(self) -> None:
        if self.pool:
            await self.pool.close()
            self.pool = None

    async def fetch(self, query: str, *args: Any) -> Sequence[asyncpg.Record]:
        pool = self._require_pool()
        async with pool.acquire() as con:
            return await con.fetch(query, *args)

    async def fetchrow(self, query: str, *args: Any) -> asyncpg.Record | None:
        pool = self._require_pool()
        async with pool.acquire() as con:
            return await con.fetchrow(query, *args)

    async def fetchval(self, query: str, *args: Any) -> Any:
        pool = self._require_pool()
        async with pool.acquire() as con:
            return await con.fetchval(query, *args)

    async def execute(self, query: str, *args: Any) -> str:
        pool = self._require_pool()
        async with pool.acquire() as con:
            return await con.execute(query, *args)


db = _DB()
