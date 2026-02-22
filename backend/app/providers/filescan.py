import httpx
from typing import Dict, Any, Optional

BASE = "https://api.filescan.io/v2"

async def filescan_lookup(sha256: str, api_key: str, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
    headers = {"x-apikey": api_key}
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(15)); close = True
    try:
        r = await client.get(f"{BASE}/file/{sha256}", headers=headers, timeout=timeout)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        verdict = (data.get("analysis") or {}).get("verdict") or "unknown"
        verdict_l = verdict.lower()
        score = 80.0 if verdict_l == "malicious" else (40.0 if verdict_l == "suspicious" else 0.0)
        return {
            "provider": "filescan.io",
            "ok": ok,
            "score": score,
            "verdict": "malicious" if verdict_l == "malicious" else ("suspicious" if verdict_l == "suspicious" else "clean" if verdict_l == "clean" else "unknown"),
            "link": f"https://www.filescan.io/search-result?query={sha256}",
            "raw": data,
        }
    finally:
        if close: await client.aclose()
