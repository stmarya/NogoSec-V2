
import asyncio
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

DATABASE_URL = "postgresql+asyncpg://ctI_user:secret@localhost:5432/cti_db"

async def get_uuid():
    engine = create_async_engine(DATABASE_URL)
    async with engine.connect() as conn:
        result = await conn.execute(text("SELECT uuid FROM tenants WHERE id=1"))
        row = result.fetchone()
        if row:
            print(f"UUID: {row.uuid}")
        else:
            print("Tenant 1 not found")
    await engine.dispose()

if __name__ == "__main__":
    asyncio.run(get_uuid())
