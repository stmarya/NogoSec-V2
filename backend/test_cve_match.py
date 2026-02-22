import asyncio
import sys
import os

# Ensure backend imports work
sys.path.insert(0, os.path.dirname(__file__))

from app.database import get_async_session
from app.utils_version import normalize_vendor_product, in_range
from sqlalchemy import text

software_list = [
    {"vendor": "Palo Alto Networks", "name": "GlobalProtect", "version": "6.3.3"},
    {"vendor": "OpenVPN", "name": "OpenVPN (ovpn-dco-win)", "version": "2.5.8"},
    {"vendor": "Microsoft", "name": "Microsoft .NET Framework 4 Multi-Targeting Pack", "version": "*"}
]

async def test_cve_matching():
    session_generator = get_async_session()
    session = await anext(session_generator)
    
    try:
        with open("cve_test_results.txt", "w") as f:
            f.write("=== CVE MATCHING TEST ===\n")
            for sw in software_list:
                orig_vendor = sw["vendor"]
                orig_name = sw["name"]
                version = sw["version"]
                
                vk, pk = await normalize_vendor_product(orig_vendor, orig_name, session)
                if not vk: vk = (orig_vendor or "").lower()
                if not pk: pk = (orig_name or "").lower()
                
                f.write(f"\n[+] Original: {orig_vendor} / {orig_name} (v{version})\n")
                f.write(f"    Normalized: vendor_key='{vk}', product_key='{pk}'\n")
                
                # Query the database for this vendor/product combination
                query = text("""
                    SELECT c.id as cve_id, c.severity, cc.version_start_including, cc.version_end_including, cc.version_start_excluding, cc.version_end_excluding
                    FROM cve_cpes cc
                    JOIN cves c ON cc.cve_id = c.id
                    WHERE cc.vendor_key = :vk AND cc.product_key = :pk
                """)
                
                res = await session.execute(query, {"vk": vk, "pk": pk})
                cpes = res.mappings().all()
                
                f.write(f"    Found {len(cpes)} potential CPE/CVE records for this product.\n")
                
                if version == "*":
                    f.write(f"    Skipping version match test because version is '*'.\n")
                    continue
                    
                matched_cves = set()
                for cve in cpes:
                    if in_range(
                        version, 
                        cve["version_start_including"], 
                        cve["version_start_excluding"],
                        cve["version_end_including"],
                        cve["version_end_excluding"]
                    ):
                        matched_cves.add(cve["cve_id"])
                
                f.write(f"    Matched CVEs ({len(matched_cves)}): {list(matched_cves)[:5]}{'...' if len(matched_cves) > 5 else ''}\n")
            
    finally:
        await session.close()

if __name__ == "__main__":
    asyncio.run(test_cve_matching())
