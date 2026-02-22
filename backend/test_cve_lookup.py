
import asyncio
import sys
import os

# Add backend directory to sys.path
sys.path.append(os.path.join(os.getcwd(), 'backend'))

from sqlalchemy import select, func, text
from app.database import AsyncSessionLocal
from app.models import CVEData, CVECPE

async def test_cve_lookup():
    async with AsyncSessionLocal() as session:
        # 1. Check if we have any CVECPE data
        count = (await session.execute(select(func.count(CVECPE.id)))).scalar()
        print(f"Total CVECPE records: {count}")
        
        if count == 0:
            print("No CVECPE data found. Skipping logic test.")
            return

        # 2. Test Fuzzy Match Logic
        # Simulating "Google Chrome" search
        product_input = "Google Chrome"
        p_str = product_input.strip().replace(" ", "%")
        
        stmt = select(func.count(func.distinct(CVEData.id))).select_from(CVEData)
        stmt = stmt.join(CVECPE, CVECPE.cve_id == CVEData.id)
        stmt = stmt.where(CVECPE.cpe23.ilike(f"%{p_str}%"))

        # Optimization for testing: limit subquery if possible, but for count we need full scan.
        # Let's just print a message before executing.
        print("Executing fuzzy search...")
        
        result = (await session.execute(stmt)).scalar()
        print(f"CVEs matching '{product_input}' (fuzzy): {result}")
        
        # 3. Test Version Match Logic
        # Check a version that likely exists or just formatted
        version_input = "1.0"
        stmt = stmt.where(CVECPE.cpe23.ilike(f"%{version_input}%"))
        result_v = (await session.execute(stmt)).scalar()
        print(f"CVEs matching '{product_input}' AND version '{version_input}': {result_v}")

if __name__ == "__main__":
    asyncio.run(test_cve_lookup())
