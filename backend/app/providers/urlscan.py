import httpx
from typing import Dict, Any, Optional

BASE = "https://urlscan.io/api/v1"

async def urlscan_lookup(value: str, api_key: Optional[str] = None, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> dict:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["API-Key"] = api_key
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(20)); close = True
    try:
        q = f"domain:{value}" if "." in value and not value.startswith("http") else f"url:{value}"
        r = await client.get(f"{BASE}/search/", params={"q": q}, headers=headers, timeout=timeout)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        verdict = "unknown"; score = 0.0
        if ok and (data.get("results") or []):
            item = data["results"][0]
            ov = ((item.get("verdicts") or {}).get("overall") or {})
            score = float(ov.get("score") or 0)
            verdict = "malicious" if score >= 60 else ("suspicious" if score >= 20 else "clean")
            link = f"https://urlscan.io/result/{item.get('_id')}"
        else:
            link = f"https://urlscan.io/search/#{q}"
        return {"provider": "urlscan.io", "ok": ok, "score": score, "verdict": verdict, "link": link, "raw": data}
    finally:
        if close: await client.aclose()
