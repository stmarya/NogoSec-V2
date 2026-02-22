import httpx
from typing import Dict, Any, Optional

BASE = "https://api.criminalip.io/v1"

async def criminalip_lookup(ip: str, api_key: str, client: Optional[httpx.AsyncClient]=None) -> Dict[str, Any]:
    headers = {"x-api-key": api_key}
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=15); close = True
    try:
        # Get IP data
        r = await client.get(f"{BASE}/ip/data", headers=headers, params={"ip": ip})
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        
        # Extract geolocation
        geo = (data.get("data") or {}).get("geolocation") or {}
        country = geo.get("country_name")
        country_code = geo.get("country_code")
        
        # Analyze security/threat indicators
        verdict = "unknown"
        score = 0.0
        
        if ok:
            security = (data.get("data") or {}).get("security") or {}
            # Check threat indicators
            is_vpn = security.get("vpn", False)
            is_proxy = security.get("proxy", False)
            is_tor = security.get("tor", False)
            is_hosting = security.get("hosting", False)
            
            # Determine verdict based on security flags
            if is_tor or is_vpn or is_proxy:
                verdict = "malicious"
                score = 70.0
            elif is_hosting:
                verdict = "suspicious"
                score = 40.0
            else:
                # No threats detected - clean
                verdict = "clean"
                score = 0.0
        
        # Get open ports (best effort)
        ports = []
        try:
            rp = await client.get(f"{BASE}/ip/port", headers=headers, params={"ip": ip})
            if rp.status_code == 200:
                pdata = rp.json() or {}
                ports = [int(p.get("port")) for p in (pdata.get("data") or []) if p.get("port")]
        except Exception:
            pass
        
        return {
            "provider": "criminalip",
            "ok": ok,
            "score": score,
            "verdict": verdict,
            "link": f"https://www.criminalip.io/asset/ip/{ip}",
            "raw": data,
            "ip_profile": {
                "country": country, 
                "country_code": (country_code or "").upper(), 
                "open_ports": ports
            }
        }
    finally:
        if close: await client.aclose()
