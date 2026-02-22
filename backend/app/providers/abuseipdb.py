import httpx
from typing import Dict, Any, Optional

ABUSE_BASE = "https://api.abuseipdb.com/api/v2"

def _normalize(score: int) -> tuple[float, str]:
    s = float(score or 0)
    label = "clean"
    if s >= 70: label = "malicious"
    elif s >= 20: label = "suspicious"
    return s, label

async def abuse_lookup(ip: str, api_key: str, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
    headers = {"Key": api_key, "Accept": "application/json"}
    params = {"ipAddress": ip, "maxAgeInDays": 90}
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(15)); close = True
    try:
        r = await client.get(f"{ABUSE_BASE}/check", headers=headers, params=params, timeout=timeout)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        s = int((data.get("data") or {}).get("abuseConfidenceScore", 0))
        score, verdict = _normalize(s)
        link = f"https://www.abuseipdb.com/check/{ip}"
        return {"provider": "abuseipdb", "ok": ok, "score": score, "verdict": verdict, "link": link, "raw": data}
    finally:
        if close: await client.aclose()
