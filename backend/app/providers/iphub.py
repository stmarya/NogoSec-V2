import httpx
from typing import Dict, Any, Optional

BASE = "http://v2.api.iphub.info/ip"

async def iphub_lookup(ip: str, api_key: str, client: Optional[httpx.AsyncClient]=None) -> Dict[str, Any]:
    """
    IPHub Lookup
    Simple binary classification: 
    block=0 (Residential/Clean)
    block=1 (Non-residential/Hosting/Proxy)
    block=2 (Unknown)
    """
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=15); close = True
        
    try:
        headers = {"X-Key": api_key}
        url = f"{BASE}/{ip}"
        
        r = await client.get(url, headers=headers)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        
        # Logic
        block = data.get("block", 0) # Default to 0 if missing
        
        if block == 1:
            verdict = "suspicious" # Could be malicious, but IPHub is generic
            score = 60.0
        elif block == 2:
            verdict = "unknown"
            score = 0.0
        else:
            verdict = "clean"
            score = 0.0
            
        return {
            "provider": "iphub",
            "ok": ok,
            "score": score,
            "verdict": verdict,
            "link": f"https://iphub.info/?ip={ip}", 
            "raw": data,
            "ip_profile": {
                "country": data.get("countryCode"),
                "isp": data.get("isp"),
                "asn": f"AS{data.get('asn')}" if data.get("asn") else None,
                "hostname": data.get("hostname")
            }
        }
    except Exception as e:
        return {
            "provider": "iphub",
            "ok": False,
            "score": 0.0,
            "verdict": "unknown",
            "link": "",
            "raw": {"error": str(e)}
        }
    finally:
        if close: await client.aclose()
