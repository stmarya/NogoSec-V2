import asyncio
import sys
import os
import time

from dotenv import load_dotenv

# Add parent directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import AsyncSessionLocal
from app.routes.intel_routes import lookup, LookupRequest

async def main():
    load_dotenv()
    print("Testing Caching Mechanism...")
    
    test_ip = "208.67.222.222" # OpenDNS
    
    async with AsyncSessionLocal() as session:
        print(f"\n[1] First Lookup for {test_ip} (Should hit APIs)")
        start = time.time()
        req = LookupRequest(value=test_ip, type="ip")
        res = await lookup(req, session)
        dur = time.time() - start
        
        # Check status
        for r in res["reports"]:
            print(f"    - {r.get('provider')}: {r.get('status', 'ok')} | {r.get('verdict')}")
            
        print(f"    IP Profile Keys: {list(res.get('ip_profile', {}).keys())}")
        
        # We expect this to take some time (>1s) if APIs are called.
        
        print("\n[2] Second Lookup for {test_ip} (Should use CACHE)")
        start2 = time.time()
        res2 = await lookup(req, session)
        dur2 = time.time() - start2
        
        print(f"    Duration: {dur2:.2f}s")
        provs2 = [r["provider"] for r in res2["reports"]]
        print(f"    Providers found: {len(provs2)}")
        for r in res2["reports"]:
             print(f"    - {r.get('provider')}: Profile keys: {list((r.get('ip_profile') or {}).keys())}")
        
        print(f"    IP Profile Keys: {list(res2.get('ip_profile', {}).keys())}")
        
        if dur2 < 0.5:
             print("\n[SUCCESS] CACHE HIT CONFIRMED (Duration < 0.5s)")
        else:
             print("\n[INFO] Duration > 0.5s, check logs.")
             
        # Verify profile is rich
        p = res2.get("ip_profile", {})
        if p.get("timezone") or p.get("score"):
            print("[SUCCESS] Rich Profile Data Preserved in Cache")
        else:
            print("[FAIL] Rich Profile Data MISSING in Cache")

if __name__ == "__main__":
    if sys.platform == 'win32':
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    asyncio.run(main())
