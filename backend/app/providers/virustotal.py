# app/providers/virustotal.py
import base64
import httpx
from typing import Dict, Any, Optional

VT_BASE = "https://www.virustotal.com/api/v3"

def _url_id(url: str) -> str:
    return base64.urlsafe_b64encode(url.encode()).decode().strip("=")

def _normalize(stats: Dict[str, Any]) -> tuple[float, str]:
    mal = int(stats.get("malicious", 0))
    sus = int(stats.get("suspicious", 0))
    score = min(100.0, (mal * 12 + sus * 6))
    if score >= 60:
        return score, "malicious"
    if score >= 20:
        return score, "suspicious"
    return 0.0, "clean"

async def vt_lookup(value: str, typ: str, api_key: str, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
    headers = {"x-apikey": api_key}
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(15)); close = True
    try:
        if typ == "url":
            vid = _url_id(value)
            url = f"{VT_BASE}/urls/{vid}"
        elif typ == "domain":
            url = f"{VT_BASE}/domains/{value}"
        elif typ == "ip":
            url = f"{VT_BASE}/ip_addresses/{value}"
        else:
            # hash
            url = f"{VT_BASE}/files/{value}"

        r = await client.get(url, headers=headers, timeout=timeout)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        stats = ((data.get("data") or {}).get("attributes") or {}).get("last_analysis_stats") or {}
        attrs = ((data.get("data") or {}).get("attributes") or {})
        trusted = (attrs.get("trusted_verdict") or {}).get("verdict")
        threat_label = ((attrs.get("popular_threat_classification") or {}).get("suggested_threat_label"))

        if stats:
            score, verdict = _normalize(stats)
        elif trusted:
            verdict = "clean" if str(trusted).lower() == "goodware" else "unknown"
            score = 0.0 if verdict == "clean" else 20.0
        else:
            score, verdict = 0.0, "unknown"

        return {
            "provider": "virustotal",
            "ok": ok,
            "score": score,
            "verdict": verdict,
            "link": f"https://www.virustotal.com/gui/search/{value}",
            "raw": data,
            "extra": {"suggested_threat_label": threat_label, "trusted_verdict": trusted},
        }
    finally:
        if close: await client.aclose()
