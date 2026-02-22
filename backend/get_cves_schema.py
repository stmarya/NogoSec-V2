import asyncio
from sqlalchemy import text
from app.database import engine

async def print_schema():
    async with engine.connect() as conn:
        res = await conn.execute(text("SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'cves'"))
        for r in res.all():
            print(r)

if __name__ == "__main__":
    asyncio.run(print_schema())
