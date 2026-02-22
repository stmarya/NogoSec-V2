import asyncio
import sys
from app.database import AsyncSessionLocal
from app.utils_version import in_range

async def test_in_range():
    res1 = in_range("*", start_inc="1.0", end_inc="2.0")
    print(f"Wildcard match: {res1}")

if __name__ == "__main__":
    asyncio.run(test_in_range())
