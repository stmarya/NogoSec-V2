import asyncio
from sqlalchemy import text
from app.database import engine

async def create_table():
    async with engine.begin() as conn:
        await conn.execute(text("""
            CREATE TABLE IF NOT EXISTS monitored_software (
                id SERIAL PRIMARY KEY,
                vendor VARCHAR NOT NULL,
                product VARCHAR NOT NULL,
                created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT (now() AT TIME ZONE 'utc'),
                created_by INTEGER
            );
        """))
        print("Table 'monitored_software' created successfully.")

if __name__ == "__main__":
    asyncio.run(create_table())
