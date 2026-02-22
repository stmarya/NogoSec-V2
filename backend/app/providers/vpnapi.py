# app/providers/vpnapi.py
from typing import Dict, Any, List, Optional, Tuple, Union
import httpx

def _verdict_from_security(sec: Dict[str, Any]) -> Tuple[str, float]:
    if any(sec.get(k) for k in ("vpn", "proxy", "tor")):
        return "malicious", 80.0
    if any(sec.get(k) for k in ("relay", "hosting")):
        return "suspicious", 40.0
    return "clean", 0.0

async def vpnapi_lookup(ip: str, api_keys: Optional[Union[List[str], str]] = None, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
    """
    Mendukung multi-key: jika 429 pada key ke-i → coba i+1.
    api_keys boleh list atau string tunggal.
    """
    keys: List[str] = []
    if isinstance(api_keys, list):
        keys = api_keys
    elif isinstance(api_keys, str) and api_keys.strip():
        keys = [api_keys.strip()]

    close = False
    if client is None:
        client = httpx.AsyncClient(timeout=timeout or httpx.Timeout(15)); close = True
    try:
        last_error = None
        if not keys:
            # tetap coba endpoint publik (tanpa key) — banyak limitasi
            r = await client.get(f"https://vpnapi.io/api/{ip}", timeout=timeout)
            ok = r.status_code == 200
            data = r.json() if ok else {"status_code": r.status_code, "text": r.text}
            sec = data.get("security") or {}
            verdict, score = _verdict_from_security(sec) if ok else ("unknown", 0.0)
            return {"provider": "vpnapi", "ok": ok, "score": score, "verdict": verdict, "link": f"https://vpnapi.io/ip/{ip}", "raw": data}

        for idx, key in enumerate(keys):
            try:
                r = await client.get(f"https://vpnapi.io/api/{ip}", params={"key": key}, timeout=timeout)
            except httpx.RequestError as e:
                last_error = {"error": f"{type(e).__name__}: {str(e)}", "key_index": idx}
                break

            if r.status_code == 429:
                last_error = {"status_code": 429, "text": "rate_limited", "key_index": idx}
                continue

            ok = r.status_code == 200
            data = r.json() if ok else {"status_code": r.status_code, "text": r.text, "key_index": idx}
            if ok:
                sec = (data.get("security") or {})
                verdict, score = _verdict_from_security(sec)
            else:
                verdict, score = ("unknown", 0.0)

            return {
                "provider": "vpnapi",
                "ok": ok,
                "score": score,
                "verdict": verdict,
                "link": f"https://vpnapi.io/ip/{ip}",
                "raw": data,
            }

        # semua key gagal/429
        return {"provider": "vpnapi", "ok": False, "score": 0.0, "verdict": "unknown", "link": f"https://vpnapi.io/ip/{ip}", "raw": {"error": "all keys failed or rate-limited", "last": last_error}}
    finally:
        if close:
            await client.aclose()
