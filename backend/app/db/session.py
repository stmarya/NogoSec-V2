# backend/app/db/session.py



import os
from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine


def _require_env(key: str) -> str:
    val = (os.getenv(key) or "").strip()
    if not val:
        raise RuntimeError(f"Missing required environment variable: {key}")
    return val


DATABASE_URL = _require_env("DATABASE_URL")

# (opsional tapi recommended) enforce async driver
if not DATABASE_URL.startswith("postgresql+asyncpg://"):
    raise RuntimeError("DATABASE_URL must start with 'postgresql+asyncpg://'")


engine = create_async_engine(
    DATABASE_URL,
    future=True,
    pool_pre_ping=True,
    echo=False,  # True hanya untuk debug lokal
)

AsyncSessionFactory = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


# FastAPI dependency: yield AsyncSession
async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionFactory() as session:
        yield session
