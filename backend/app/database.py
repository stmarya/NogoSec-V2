# backend/app/database.py


from typing import AsyncGenerator

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import declarative_base
from sqlalchemy.engine import make_url

from app.core.config import settings

Base = declarative_base()

db_url = (settings.DATABASE_URL or "").strip()
if not db_url:
    raise RuntimeError("DATABASE_URL is not set.")

# Validate scheme/driver WITHOUT echoing credentials
try:
    parsed = make_url(db_url)
except Exception as e:
    raise RuntimeError("DATABASE_URL is invalid.") from e

if parsed.drivername != "postgresql+asyncpg":
    raise RuntimeError(
        "DATABASE_URL must use async driver 'postgresql+asyncpg'. "
        f"Current driver: {parsed.drivername!r}"
    )

engine: AsyncEngine = create_async_engine(
    db_url,
    echo=False,          # set True hanya untuk debug lokal
    pool_pre_ping=True,  # lebih stabil untuk koneksi idle
    pool_size=20,        # Max persistent connections (default: 5)
    max_overflow=10,     # Allow temporary overflow (default: 10)
    pool_recycle=3600,   # Recycle connections after 1 hour (prevents stale connections)
    pool_timeout=30,     # Wait max 30s for connection (default: 30)
)

# Async session factory (SQLAlchemy async-typed)
AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)

async def get_async_session() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session

# Aliases (kompat kode lama)
get_session = get_async_session
async_session = AsyncSessionLocal
SessionLocal = AsyncSessionLocal
get_db = get_async_session
