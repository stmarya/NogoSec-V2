import asyncio
import sys
import os

# Ensure backend imports work
sys.path.insert(0, os.path.dirname(__file__))

from app.database import get_async_session
from sqlalchemy import text

keywords = [
    ("globalprotect", "palo"),
    ("openvpn", "openvpn"),
    (".net_framework", "microsoft"),
]

async def search_cpes():
    session_generator = get_async_session()
    session = await anext(session_generator)
    
    try:
        with open("cpe_search_results.txt", "w") as f:
            f.write("=== NVD DICTIONARY SEARCH ===\n")
            for prod, vend in keywords:
                f.write(f"\n[+] Searching for Product LIKE '%{prod}%' and Vendor LIKE '%{vend}%'\n")
                
                query = text("""
                    SELECT DISTINCT vendor_key, product_key 
                    FROM cve_cpes 
                    WHERE product_key ILIKE :prod AND vendor_key ILIKE :vend
                    LIMIT 5
                """)
                
                res = await session.execute(query, {"prod": f"%{prod}%", "vend": f"%{vend}%"})
                cpes = res.mappings().all()
                
                for c in cpes:
                    f.write(f"    - vendor: '{c['vendor_key']}', product: '{c['product_key']}'\n")
                if not cpes:
                    f.write("    No matches found.\n")
            
    finally:
        await session.close()

if __name__ == "__main__":
    asyncio.run(search_cpes())
