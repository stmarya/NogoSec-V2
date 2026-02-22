import asyncio
from sqlalchemy import select
from app.database import AsyncSessionLocal
from app.db_models import MonitoredSoftware, Asset

async def verify():
    async with AsyncSessionLocal() as session:
        print("Checking MonitoredSoftware table...")
        try:
            result = await session.execute(select(MonitoredSoftware))
            rows = result.scalars().all()
            print(f"Success! Found {len(rows)} monitored software entries.")
            
            # Also quickly check Asset table to ensure models are loading fine
            res_assets = await session.execute(select(Asset).limit(1))
            print("Assets table also accessible.")
        except Exception as e:
            print(f"Error accessing table: {e}")

if __name__ == "__main__":
    asyncio.run(verify())
