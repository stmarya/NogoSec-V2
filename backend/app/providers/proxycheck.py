import httpx
from typing import Dict, Any, Optional

BASE = "https://proxycheck.io/v2"

async def proxycheck_lookup(ip: str, api_key: str, client: Optional[httpx.AsyncClient]=None) -> Dict[str, Any]:
    """
    ProxyCheck.io Lookup
    Returns specific proxy type (VPN, SOCK, etc), provider name, and risk score.
    """
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=15); close = True
        
    try:
        url = f"{BASE}/{ip}"
        params = {
            "key": api_key,
            "vpn": 1,
            "asn": 1,
            "node": 1,
            "risk": 1,
            "port": 1,
            "seen": 1
        }
        
        r = await client.get(url, params=params)
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        
        # ProxyCheck returns data keyed by IP
        ip_data = data.get(ip, {})
        status = data.get("status", "")
        
        if status != "ok" and status != "warning": # warning usually means query working but something minor
             if "denied" in status or "error" in status:
                 ok = False
        
        if not ip_data and ok:
             # Fallback if IP key not found but status ok
             verdict = "clean"
             score = 0.0
        else:
            is_proxy = ip_data.get("proxy") == "yes"
            proxy_type = ip_data.get("type", "")
            risk = int(ip_data.get("risk", 0))
            
            verdict = "clean"
            score = float(risk)
            
            if is_proxy:
                if proxy_type.upper() in ["VPN", "TOR"]:
                    verdict = "malicious"
                    score = max(score, 75.0)
                else:
                    verdict = "suspicious"
                    score = max(score, 50.0)
            elif risk > 50:
                 verdict = "suspicious"
        
        return {
            "provider": "proxycheck.io",
            "ok": ok,
            "score": score,
            "verdict": verdict,
            "link": f"https://proxycheck.io/v2/{ip}?key={api_key}&vpn=1&asn=1", # No direct UI link, using api link as debug
            "raw": data,
            "ip_profile": {
                "country": ip_data.get("isocode"),
                "city": ip_data.get("city"),
                "region": ip_data.get("region"),
                "region_code": ip_data.get("regioncode"),
                "continent": ip_data.get("continent"),
                "continent_code": ip_data.get("continentcode"),
                "latitude": float(ip_data.get("latitude")) if ip_data.get("latitude") else None,
                "longitude": float(ip_data.get("longitude")) if ip_data.get("longitude") else None,
                "timezone": ip_data.get("timezone"),
                "isp": ip_data.get("organisation"),
                "organization": ip_data.get("organisation"), # ProxyCheck uses organisation for ISP often
                "asn": ip_data.get("asn"),
                "hostname": ip_data.get("hostname"),
                "provider": ip_data.get("provider"), # Hosting provider name
                "node": data.get("node"), # Top level node
                "currency": ip_data.get("currency", {}).get("code"),
                "risk_score": risk,
                "threat_types": [ip_data.get("type")] if ip_data.get("type") else [],
            }
        }
    except Exception as e:
        return {
            "provider": "proxycheck.io",
            "ok": False,
            "score": 0.0,
            "verdict": "unknown",
            "link": "",
            "raw": {"error": str(e)}
        }
    finally:
        if close: await client.aclose()
