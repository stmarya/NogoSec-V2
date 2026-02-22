import httpx
from typing import Dict, Any, Optional

BASE = "https://opentip.kaspersky.com/api/v1"

ZONE_MAP = {"Red": "malicious", "Yellow": "suspicious", "Green": "clean"}

async def opentip_hash(hash_value: str, api_key: str, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
    headers = {"x-api-key": api_key}
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(20)); close = True
    try:
        r = await client.get(f"{BASE}/search/hash", headers=headers, params={"request": hash_value}, timeout=timeout)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        zone = (data.get("Zone") or data.get("zone")) or None
        verdict = ZONE_MAP.get(zone, "unknown")
        score = 80.0 if verdict == "malicious" else 40.0 if verdict == "suspicious" else 0.0
        return {"provider": "kaspersky-opentip", "ok": ok, "score": score, "verdict": verdict, "link": f"https://opentip.kaspersky.com/{hash_value}", "raw": data}
    finally:
        if close: await client.aclose()
