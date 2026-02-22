import httpx
from typing import Dict, Any, Optional

BASE = "https://ipqualityscore.com/api/json/ip"

async def ipqualityscore_lookup(ip: str, api_key: str, client: Optional[httpx.AsyncClient]=None) -> Dict[str, Any]:
    """
    IPQualityScore Lookup
    Returns fraud score (0-100), active status, and detailed threat info.
    """
    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=15); close = True
        
    try:
        # Construct URL: BASE / KEY / IP
        url = f"{BASE}/{api_key}/{ip}"
        params = {
            "strictness": 0,
            "allow_public_access_points": "true",
            "fast": "false",
            "mobile": "true"
        }
        
        r = await client.get(url, params=params)
        
        # IPQS returns 200 even for errors often, check "success" field
        ok = r.status_code == 200
        data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
        
        if ok and not data.get("success", True):
            # Sometimes success: false is returned with a message
            ok = False
            
        # Analysis
        fraud_score = data.get("fraud_score", 0)
        is_vpn = data.get("vpn", False) or data.get("active_vpn", False)
        is_tor = data.get("tor", False) or data.get("active_tor", False)
        is_proxy = data.get("proxy", False)
        recent_abuse = data.get("recent_abuse", False)
        
        # Verdict Logic
        verdict = "clean"
        score = float(fraud_score)
        
        if fraud_score >= 75 or data.get("active_tor") or data.get("active_vpn"):
            verdict = "malicious"
        elif fraud_score >= 50 or is_vpn or is_proxy or recent_abuse:
            verdict = "suspicious"
        elif fraud_score > 0:
            # Low score but not zero
            pass
            
        return {
            "provider": "ipqualityscore",
            "ok": ok,
            "score": score,
            "verdict": verdict,
            "link": f"https://www.ipqualityscore.com/free-ip-lookup-proxy-vpn-test/lookup/{ip}",
            "raw": data,
            "ip_profile": {
                "country": data.get("country_code"),
                "city": data.get("city"),
                "region": data.get("region"),
                "latitude": data.get("latitude"),
                "longitude": data.get("longitude"),
                "timezone": data.get("timezone"),
                "isp": data.get("ISP"),
                "organization": data.get("organization"),
                "asn": f"AS{data.get('ASN', '')}" if data.get("ASN") else None,
                "hostname": data.get("host"),
                "is_mobile": data.get("mobile"),
                "is_crawler": data.get("is_crawler"),
                "connection_type": data.get("connection_type") if "Premium" not in str(data.get("connection_type")) else None,
                "abuse_velocity": data.get("abuse_velocity") if "Premium" not in str(data.get("abuse_velocity")) else None,
                "recent_abuse": recent_abuse,
                "bot_status": data.get("bot_status"),
                "threat_types": [k for k,v in {
                    "vpn": is_vpn, "tor": is_tor, "proxy": is_proxy, "bot": data.get("bot_status")
                }.items() if v]
            }
        }
    except Exception as e:
        return {
            "provider": "ipqualityscore",
            "ok": False,
            "score": 0.0,
            "verdict": "unknown",
            "link": "",
            "raw": {"error": str(e)}
        }
    finally:
        if close: await client.aclose()
