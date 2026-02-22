import asyncio
import sys
import os

# Ensure backend imports work
sys.path.insert(0, os.path.dirname(__file__))

from app.database import get_async_session
from sqlalchemy import text

async def check_assets():
    # get_async_session is a generator, so we need to iterate it
    session_generator = get_async_session()
    session = await anext(session_generator)
    
    try:
        # 1. Check if there are any Monitored Application assets
        print("--- Monitored Application Assets ---")
        res = await session.execute(text("SELECT id, name, vendor, product, is_monitored FROM assets WHERE category='Monitored Application'"))
        for row in res.mappings():
            print(dict(row))
        print("------------------------------------\n")
        
    finally:
        await session.close()

if __name__ == "__main__":
    asyncio.run(check_assets())
