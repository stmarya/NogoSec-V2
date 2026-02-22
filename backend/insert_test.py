import asyncio
import sys
import os

# Ensure backend imports work
sys.path.insert(0, os.path.dirname(__file__))

from app.database import get_async_session
from app.db_models import Asset
from sqlalchemy import text

async def test_insert():
    # get_async_session is a generator, so we need to iterate it
    session_generator = get_async_session()
    session = await anext(session_generator)
    
    try:
        res = await session.execute(text("SELECT 1 FROM assets WHERE category='Monitored Application' AND vendor='Nginx' AND product='Nginx'"))
        if not res.scalar():
            new_asset = Asset(
                client='Default',
                category='Monitored Application',
                name='Nginx',
                version='*',
                vendor='Nginx',
                product='Nginx',
                description='Auto-monitored software: Nginx Nginx',
                is_monitored=True,
                tenant_id=1
            )
            session.add(new_asset)
            await session.commit()
            print('Asset created!')
        else:
            print('Asset already exists!')
    finally:
        await session.close()

if __name__ == "__main__":
    asyncio.run(test_insert())
