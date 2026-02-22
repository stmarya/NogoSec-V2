import asyncio
import sys
import os

# Ensure backend imports work
sys.path.insert(0, os.path.dirname(__file__))

from app.database import engine
from app.db_models import Base

# We import all models so metadata knows about them
import app.db_models

async def create_new_tables():
    print("Creating new tables...")
    async with engine.begin() as conn:
        # We can use run_sync to create all tables (it will only create tables that don't exist)
        await conn.run_sync(Base.metadata.create_all)
    print("Tables created successfully.")

if __name__ == "__main__":
    asyncio.run(create_new_tables())
