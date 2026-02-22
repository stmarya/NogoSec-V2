# backend/app/routes/intel_routes.py
import os
import re
import asyncio
import hashlib
import uuid
import datetime as dt
import logging
import time
from typing import Optional, List, Dict, Any, Callable, Awaitable
from collections import Counter

import ipaddress
import httpx
from fastapi import APIRouter, Depends, Query, UploadFile, File, HTTPException
from pydantic import BaseModel

from sqlalchemy import select, func, update, desc, insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import declarative_base, mapped_column, Mapped
from sqlalchemy.dialects.postgresql import UUID, JSONB, insert as pg_insert

from app.database import get_async_session, Base
from app.deps.rbac import require_perms  # For router-level authentication

# Providers
from app.providers.utils import pick_key, is_safe_ip


from app.providers.virustotal import vt_lookup
from app.providers.abuseipdb import abuse_lookup
from app.providers.vpnapi import vpnapi_lookup
from app.providers.criminalip import criminalip_lookup
from app.providers.ipqualityscore import ipqualityscore_lookup
from app.providers.iphub import iphub_lookup
from app.providers.proxycheck import proxycheck_lookup
from app.providers.opentip import opentip_hash
from app.providers.filescan import filescan_lookup
from app.providers.urlscan import urlscan_lookup
from app.providers.malprob import malprob_link

log = logging.getLogger(__name__)
# Base is now imported from app.database

# -------------------- ORM MODELS --------------------
class Observable(Base):
    __tablename__ = "observables"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    type: Mapped[str] = mapped_column()
    value: Mapped[str] = mapped_column()
    first_seen: Mapped[dt.datetime] = mapped_column(default=func.now())
    last_seen: Mapped[dt.datetime] = mapped_column(default=func.now())


class ObservableReport(Base):
    __tablename__ = "observable_reports"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    observable_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    provider: Mapped[str] = mapped_column()
    observed_at: Mapped[dt.datetime] = mapped_column(default=func.now())
    verdict: Mapped[Optional[str]] = mapped_column(nullable=True)
    score: Mapped[Optional[float]] = mapped_column(nullable=True)
    link: Mapped[Optional[str]] = mapped_column(nullable=True)
    raw: Mapped[Dict[str, Any]] = mapped_column(JSONB)
    profile: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONB, nullable=True)


class ObservableFile(Base):
    __tablename__ = "observable_files"
    observable_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    filename: Mapped[Optional[str]] = mapped_column(nullable=True)
    size_bytes: Mapped[Optional[int]] = mapped_column(nullable=True)
    md5: Mapped[Optional[str]] = mapped_column(nullable=True)
    sha1: Mapped[Optional[str]] = mapped_column(nullable=True)
    sha256: Mapped[Optional[str]] = mapped_column(nullable=True)
    uploaded_at: Mapped[dt.datetime] = mapped_column(default=func.now())


# -------------------- SCHEMAS --------------------
class LookupRequest(BaseModel):
    value: str
    type: Optional[str] = None        # ip/domain/url/hash/file
    providers: Optional[List[str]] = None


class LookupResponse(BaseModel):
    observable: Dict[str, Any]
    risk: Dict[str, Any]
    reports: List[Dict[str, Any]]
    filemeta: Optional[Dict[str, Any]] = None
    ip_profile: Optional[Dict[str, Any]] = None


# -------------------- HELPERS --------------------
_ip_re = re.compile(r"^(?:(?:25[0-5]|2[0-4]\d|1?\d{1,2})\.){3}(?:25[0-5]|2[0-4]\d|1?\d{1,2})$")
_domain_re = re.compile(r"^(?!-)(?:[a-zA-Z0-9-]{1,63}\.)+[A-Za-z]{2,}$")
_hash_re = re.compile(r"^[A-Fa-f0-9]{32}$|^[A-Fa-f0-9]{40}$|^[A-Fa-f0-9]{64}$")

WEIGHTS = {
    "virustotal": 1.0,
    "ipqualityscore": 0.95,
    "kaspersky-opentip": 0.9,
    "abuseipdb": 0.9,
    "proxycheck.io": 0.85,
    "filescan.io": 0.7,
    "iphub": 0.7,
    "criminalip": 0.6,
    "vpnapi": 0.5,
    "urlscan.io": 0.5,
    "malprob": 0.0,  # link-only
}
SEV_RANK = {"malicious": 3, "suspicious": 2, "clean": 1, "unknown": 0}
VALID_VERDICTS = {"malicious", "suspicious", "clean"}  # <— hanya ini yang dihitung


def detect_type(v: str) -> str:
    v = v.strip()
    if _ip_re.match(v):
        return "ip"
    if v.startswith("http://") or v.startswith("https://"):
        return "url"
    if _hash_re.match(v):
        return "hash"
    if _domain_re.match(v):
        return "domain"
    return "file"


def _suggested_label_from_vt(reports: List[Dict[str, Any]]) -> Optional[str]:
    """Ambil popular_threat_classification.suggested_threat_label dari VT bila ada."""
    try:
        vt = next((r for r in (reports or []) if (r.get("provider") or "").lower() == "virustotal"), None)
        if not vt:
            return None
        attrs = (((vt.get("raw") or {}).get("data") or {}).get("attributes") or {})
        return ((attrs.get("popular_threat_classification") or {}).get("suggested_threat_label"))
    except Exception:
        return None


def aggregate(reports: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Hitung risk dengan MENGABAIAKAN provider:
      - OFFLINE: r.get("ok") is False
      - UNKNOWN: verdict tidak termasuk {malicious, suspicious, clean}

    Menghasilkan:
      {
        "score": float | int 0..100,
        "label": "malicious"|"suspicious"|"clean"|"unknown",
        "distribution": {
          "malware": float%, "suspicious": float%, "clean": float%,
          "considered": int, "total": int
        },
        "suggested_label": Optional[str]
      }
    """
    total_all = len(reports or [])
    usable: List[Dict[str, Any]] = []
    for r in (reports or []):
        verdict = (r.get("verdict") or "unknown").lower()
        if r.get("ok") is False:
            continue  # OFFLINE
        if verdict not in VALID_VERDICTS:
            continue  # UNKNOWN / tidak jelas
        usable.append(r)

    if not usable:
        return {
            "score": 0.0,
            "label": "unknown",
            "distribution": {"malware": 0.0, "suspicious": 0.0, "clean": 0.0, "considered": 0, "total": total_all},
            "suggested_label": _suggested_label_from_vt(reports),
        }

    # Distribusi berdasarkan verdict usable
    counts = Counter([(r.get("verdict") or "").lower() for r in usable])
    considered = len(usable)
    m = counts.get("malicious", 0)
    s = counts.get("suspicious", 0)
    c = counts.get("clean", 0)

    dist = {
        "malware": 100.0 * m / considered,
        "suspicious": 100.0 * s / considered,
        "clean": 100.0 * c / considered,
        "considered": considered,
        "total": total_all,
    }

    # Weighted average hanya atas usable yang punya skor
    weighted_sum = 0.0
    weight_total = 0.0
    max_sev = 0
    for r in usable:
        v = (r.get("verdict") or "unknown").lower()
        max_sev = max(max_sev, SEV_RANK.get(v, 0))
        s_val = r.get("score")
        if s_val is None:
            continue
        w = WEIGHTS.get((r.get("provider") or "").lower(), 0.5)
        try:
            weighted_sum += float(s_val) * w
            weight_total += w
        except Exception:
            pass

    avg = (weighted_sum / weight_total) if weight_total else 0.0

    # Normalisasi ambang minimal sesuai severity tertinggi
    if max_sev >= SEV_RANK["malicious"]:
        if avg < 60:
            avg = 60.0
        label = "malicious"
    elif max_sev == SEV_RANK["suspicious"]:
        if avg < 20:
            avg = 20.0
        label = "suspicious"
    else:
        label = "clean" if avg > 0 else "unknown"

    return {
        "score": round(min(avg, 100.0), 1),
        "label": label,
        "distribution": dist,
        "suggested_label": _suggested_label_from_vt(reports),
    }


async def hash_uploadfile(f: UploadFile, max_size: int = 100 * 1024 * 1024) -> dict:
    md5 = hashlib.md5()
    sha1 = hashlib.sha1()
    sha256 = hashlib.sha256()
    size = 0
    await f.seek(0)
    while True:
        chunk = await f.read(1024 * 1024)
        if not chunk:
            break
        size += len(chunk)
        if size > max_size:
            raise HTTPException(413, f"File too large (limit {max_size // (1024*1024)}MB)")
        md5.update(chunk)
        sha1.update(chunk)
        sha256.update(chunk)
    await f.seek(0)
    return {
        "size_bytes": size,
        "md5": md5.hexdigest(),
        "sha1": sha1.hexdigest(),
        "sha256": sha256.hexdigest(),
    }


async def scan_common_ports(ip: str, timeout=0.6) -> List[int]:
    if os.getenv("ENABLE_LOCAL_PORT_SCAN", "").lower() not in {"1", "true", "yes"}:
        return []
        
    # Security: Block scanning of private/loopback/link-local addresses
    # Use robust check from utils
    if os.getenv("ALLOW_PRIVATE_IP_SCAN", "false").lower() != "true":
        if not is_safe_ip(ip):
            return []

    ports = [21, 22, 23, 25, 53, 80, 110, 143, 443, 445, 587, 993, 995, 3306, 3389, 8080, 8443]
    open_ports: List[int] = []

    async def probe(p):
        try:
            reader, writer = await asyncio.wait_for(asyncio.open_connection(ip, p), timeout=timeout)
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass
            open_ports.append(p)
        except Exception:
            pass

    await asyncio.gather(*(probe(p) for p in ports))
    return sorted(open_ports)


async def safe_call(provider: str, fn: Callable[[], Awaitable[Dict[str, Any]]]) -> Dict[str, Any]:
    try:
        return await fn()
    except Exception as e:
        log.warning("Provider %s failed: %s", provider, repr(e))
        return {
            "provider": provider,
            "ok": False,
            "score": 0.0,
            "verdict": "unknown",
            "link": None,
            "raw": {"error": f"{type(e).__name__}: {str(e)}"},
        }


router = APIRouter(
    prefix="/api/intel",
    tags=["intel"],
    dependencies=[Depends(require_perms("intel.read"))]  # ✅ All intel endpoints require permission
)


# -------------------- DIAGNOSTICS --------------------
def _class_http_status(code: int) -> str:
    if code in (401, 403):
        return "auth_error"
    if code == 429:
        return "rate_limited"
    if 200 <= code < 300:
        return "ok"
    if 400 <= code < 500:
        return "bad_request"
    if 500 <= code:
        return "server_error"
    return "unknown"

async def _diag_http_get(client: httpx.AsyncClient, url: str, **kwargs):
    t0 = time.perf_counter()
    r = await client.get(url, **kwargs)
    return r, round((time.perf_counter() - t0) * 1000, 1)

@router.get("/diagnostics")
async def diagnostics():
    """
    Cek semua provider: konektivitas, auth, rate-limit, verdict sampel.
    Tidak menyimpan apapun ke DB; murni healthcheck.
    """
    out: List[Dict[str, Any]] = []
    # Sampel aman/umum
    eicar_md5 = "44d88612fea8a8f36de82e1278abb02f"
    test_ip = "1.1.1.1"
    test_domain = "google.com"

    async with httpx.AsyncClient(timeout=12) as client:
        # VirusTotal
        vt_key = pick_key("VT_API_KEYS")
        if not vt_key:
            out.append({"provider": "virustotal", "status": "missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client,
                    f"https://www.virustotal.com/api/v3/files/{eicar_md5}",
                    headers={"x-apikey": vt_key}
                )
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    attrs = (r.json().get("data") or {}).get("attributes") or {}
                    stats = attrs.get("last_analysis_stats") or {}
                    if stats.get("malicious"):
                        verdict = "malicious"
                    elif stats.get("suspicious"):
                        verdict = "suspicious"
                    elif (stats.get("harmless",0)+stats.get("undetected",0))>0:
                        verdict = "clean"
                    else:
                        verdict = "unknown"
                out.append({"provider":"virustotal","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"virustotal","status":"offline","reason":str(e)})

        # Kaspersky OpenTIP
        ot_key = pick_key("OPENTIP_API_KEY")
        if not ot_key:
            out.append({"provider": "kaspersky-opentip", "status": "missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client,
                    "https://opentip.kaspersky.com/api/v1/search/hash",
                    headers={"x-api-key": ot_key},
                    params={"request": eicar_md5}
                )
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    data = r.json()
                    zone = (data.get("Zone") or data.get("zone"))
                    verdict = {"Red":"malicious","Yellow":"suspicious","Green":"clean"}.get(zone, "unknown")
                out.append({"provider":"kaspersky-opentip","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"kaspersky-opentip","status":"offline","reason":str(e)})

        # filescan.io — cek DNS/TLS reachability saja
        try:
            r, ms = await _diag_http_get(client, "https://api.filescan.io")
            status = _class_http_status(r.status_code)
            out.append({"provider":"filescan.io","status": status if status!="bad_request" else "ok", "http_status": r.status_code, "latency_ms": ms})
        except httpx.RequestError as e:
            out.append({"provider":"filescan.io","status":"offline","reason":str(e)})

        # AbuseIPDB
        abuse_key = pick_key("ABUSEIPDB_API_KEY")
        if not abuse_key:
            out.append({"provider":"abuseipdb","status":"missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client,
                    "https://api.abuseipdb.com/api/v2/check",
                    headers={"Key": abuse_key, "Accept":"application/json"},
                    params={"ipAddress": test_ip, "maxAgeInDays": 30}
                )
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    d = r.json().get("data") or {}
                    score = d.get("abuseConfidenceScore", 0)
                    verdict = "malicious" if score and score >= 50 else ("suspicious" if score and score > 0 else "clean")
                out.append({"provider":"abuseipdb","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"abuseipdb","status":"offline","reason":str(e)})

        # vpnapi.io
        vpn_key = pick_key("VPNAPI_KEYS")
        if not vpn_key:
            out.append({"provider":"vpnapi","status":"missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client, f"https://vpnapi.io/api/{test_ip}", params={"key": vpn_key})
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    d = r.json().get("security") or {}
                    verdict = "malicious" if any(d.get(k) for k in ("vpn","proxy","tor")) else ("suspicious" if any(d.get(k) for k in ("relay","hosting")) else "clean")
                out.append({"provider":"vpnapi","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"vpnapi","status":"offline","reason":str(e)})

        # CriminalIP
        crim_key = pick_key("CRIMINALIP_API_KEY")
        if not crim_key:
            out.append({"provider":"criminalip","status":"missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client, "https://api.criminalip.io/v1/ip/data", headers={"x-api-key": crim_key}, params={"ip": test_ip})
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    d = r.json() or {}
                    sec = d.get("security") or {}
                    verdict = "malicious" if any(sec.get(k) for k in ("vpn","proxy","tor")) else "clean"
                out.append({"provider":"criminalip","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"criminalip","status":"offline","reason":str(e)})

        # IPQualityScore
        ipqs_key = pick_key("IPQUALITYSCORE_API_KEY")
        if not ipqs_key:
            out.append({"provider":"ipqualityscore","status":"missing_key"})
        else:
            try:
                # IPQS often returns 200 with success:false if limit reached
                r, ms = await _diag_http_get(client, f"https://ipqualityscore.com/api/json/ip/{ipqs_key}/{test_ip}", params={"strictness": 0})
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    d = r.json()
                    if not d.get("success", False):
                         # If limit reached or error
                         if "limit" in str(d.get("message", "")).lower():
                             status = "rate_limited"
                         else:
                             status = "auth_error" # generic fallback
                    else:
                        fs = d.get("fraud_score", 0)
                        verdict = "malicious" if fs >= 75 else ("suspicious" if fs >= 50 else "clean")
                out.append({"provider":"ipqualityscore","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"ipqualityscore","status":"offline","reason":str(e)})

        # IPHub
        iphub_key = pick_key("IPHUB_API_KEY")
        if not iphub_key:
             out.append({"provider":"iphub","status":"missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client, f"http://v2.api.iphub.info/ip/{test_ip}", headers={"X-Key": iphub_key})
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                    block = r.json().get("block", 0)
                    verdict = "suspicious" if block == 1 else ("unknown" if block == 2 else "clean")
                out.append({"provider":"iphub","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"iphub","status":"offline","reason":str(e)})

        # ProxyCheck.io
        pc_key = pick_key("PROXYCHECK_API_KEY")
        if not pc_key:
            out.append({"provider":"proxycheck.io","status":"missing_key"})
        else:
            try:
                r, ms = await _diag_http_get(client, f"https://proxycheck.io/v2/{test_ip}", params={"key": pc_key, "vpn": 1})
                status = _class_http_status(r.status_code)
                verdict = None
                if r.status_code == 200:
                     d = r.json().get(test_ip, {})
                     verdict = "malicious" if d.get("proxy") == "yes" else "clean"
                out.append({"provider":"proxycheck.io","status":status,"http_status":r.status_code,"latency_ms":ms,"verdict":verdict})
            except httpx.RequestError as e:
                out.append({"provider":"proxycheck.io","status":"offline","reason":str(e)})

        # urlscan.io (search publik; auth opsional)
        urlscan_key = pick_key("URLSCAN_API_KEY")
        headers = {"API-Key": urlscan_key} if urlscan_key else {}
        try:
            r, ms = await _diag_http_get(client, "https://urlscan.io/api/v1/search/", headers=headers, params={"q": f"domain:{test_domain}"})
            status = _class_http_status(r.status_code)
            out.append({"provider":"urlscan.io","status": status, "http_status": r.status_code, "latency_ms": ms})
        except httpx.RequestError as e:
            out.append({"provider":"urlscan.io","status":"offline","reason":str(e)})

        # Malprob (link only)
        out.append({"provider":"malprob","status":"ok","note":"link-only (no API verdict)"})

    # Ringkas summary
    summary = {"ok": 0, "auth_error": 0, "rate_limited": 0, "offline": 0, "missing_key": 0, "other": 0}
    for r in out:
        s = r.get("status")
        if s in summary:
            summary[s] += 1
        else:
            summary["other"] += 1

    return {"summary": summary, "providers": out}


# -------------------- LOOKUP / UPLOAD (tetap) --------------------
@router.post("/lookup", response_model=LookupResponse)
async def lookup(req: LookupRequest, session: AsyncSession = Depends(get_async_session)):
    v = req.value.strip()
    typ = req.type or detect_type(v)

    row = await session.execute(select(Observable).where(Observable.type == typ, Observable.value == v))
    obs = row.scalar_one_or_none()
    if not obs:
        obs = Observable(type=typ, value=v)
        session.add(obs)
        await session.flush()
    else:
        await session.execute(update(Observable).where(Observable.id == obs.id).values(last_seen=func.now()))

    reports: List[Dict[str, Any]] = []
    ip_profile: Optional[Dict[str, Any]] = None

    # --- CACHING LOGIC ---
    # Check if we have fresh reports (< 24h)
    cached_providers = set()
    cutoff = dt.datetime.now() - dt.timedelta(hours=24)
    
    # Check request/force param? For now assume auto-cache unless implicit
    # Fetch valid cached reports
    q_cache = select(ObservableReport).where(
        ObservableReport.observable_id == obs.id,
        ObservableReport.observed_at > cutoff
    ).order_by(desc(ObservableReport.observed_at))
    
    cache_rows = await session.execute(q_cache)
    all_cached = cache_rows.scalars().all()
    
    # Deduplicate: take newest per provider
    for r in all_cached:
        if r.provider not in cached_providers:
            cached_providers.add(r.provider)
            # Add to reports list
            reports.append({
                "provider": r.provider,
                "verdict": r.verdict,
                "score": r.score,
                "link": r.link,
                "raw": r.raw,
                "ip_profile": r.profile  # Load profile from DB
            })
            if r.profile:
                ip_profile = ip_profile or {}
                for k, v in r.profile.items():
                     if v not in (None, "", [], {}):
                        ip_profile[k] = v

    # ---------------------

    async with httpx.AsyncClient(timeout=20) as client:
        tasks: List[Awaitable[Dict[str, Any]]] = []

        vt_key = pick_key("VT_API_KEYS")
        if vt_key and "virustotal" not in cached_providers:
            tasks.append(safe_call("virustotal", lambda: vt_lookup(v, typ, vt_key, client)))

        if typ == "ip":
            abuse_key = pick_key("ABUSEIPDB_API_KEY")
            if abuse_key and "abuseipdb" not in cached_providers:
                tasks.append(safe_call("abuseipdb", lambda: abuse_lookup(v, abuse_key, client)))
            vpnapi_key = pick_key("VPNAPI_KEYS")
            if vpnapi_key and "vpnapi" not in cached_providers:
                tasks.append(safe_call("vpnapi", lambda: vpnapi_lookup(v, vpnapi_key, client)))
            crim_key = pick_key("CRIMINALIP_API_KEY")
            if crim_key and "criminalip" not in cached_providers:
                tasks.append(safe_call("criminalip", lambda: criminalip_lookup(v, crim_key, client)))
            
            ipqs_key = pick_key("IPQUALITYSCORE_API_KEY")
            if ipqs_key and "ipqualityscore" not in cached_providers:
                tasks.append(safe_call("ipqualityscore", lambda: ipqualityscore_lookup(v, ipqs_key, client)))
            
            iphub_key = pick_key("IPHUB_API_KEY")
            if iphub_key and "iphub" not in cached_providers:
                tasks.append(safe_call("iphub", lambda: iphub_lookup(v, iphub_key, client)))
            
            pc_key = pick_key("PROXYCHECK_API_KEY")
            if pc_key and "proxycheck.io" not in cached_providers:
                tasks.append(safe_call("proxycheck.io", lambda: proxycheck_lookup(v, pc_key, client)))

        if typ in {"domain", "url"}:
            urlscan_key = pick_key("URLSCAN_API_KEY")
            if "urlscan.io" not in cached_providers:
                tasks.append(safe_call("urlscan.io", lambda: urlscan_lookup(v, urlscan_key, client)))

        if typ == "hash":
            ot_key = pick_key("OPENTIP_API_KEY")
            if ot_key and "kaspersky-opentip" not in cached_providers:
                tasks.append(safe_call("kaspersky-opentip", lambda: opentip_hash(v, ot_key, client)))
            fs_key = pick_key("FILESCAN_API_KEY")
            if fs_key and "filescan.io" not in cached_providers:
                tasks.append(safe_call("filescan.io", lambda: filescan_lookup(v, fs_key, client)))
            
            # malprob is link only, always append if not already checked? Or is it safe to append duplicate strings?
            # It returns a dict now.
            if "malprob" not in cached_providers:
                reports.append(malprob_link(v))

        results = await asyncio.gather(*tasks, return_exceptions=False)

    for res_ in results:
        reports.append(res_)
        # Intelligent merge of ip_profile
        if isinstance(res_, dict) and res_.get("ip_profile"):
            new_p = res_["ip_profile"]
            # Only update keys that have meaningful values (not None/empty)
            # This allows providers to complement each other
            ip_profile = ip_profile or {}
            for k, v in new_p.items():
                if v not in (None, "", [], {}):
                    ip_profile[k] = v

        await session.execute(
            insert(ObservableReport).values(
                observable_id=obs.id,
                provider=res_.get("provider"),
                verdict=res_.get("verdict"),
                score=res_.get("score"),
                link=res_.get("link"),
                raw=res_.get("raw"),
                profile=res_.get("ip_profile"),
            )
        )

    if typ == "ip":
        ports = await scan_common_ports(v)
        if ports:
            ip_profile = ip_profile or {}
            ip_profile["open_ports"] = sorted(set((ip_profile.get("open_ports") or []) + ports))

    await session.commit()
    return {
        "observable": {"id": str(obs.id), "type": obs.type, "value": obs.value},
        "risk": aggregate(reports),   # <— sudah exclude OFFLINE/UNKNOWN + ada distribution & suggested_label
        "reports": reports,
        "ip_profile": ip_profile,
    }


@router.post("/upload", response_model=LookupResponse)
async def upload_file_for_reputation(file: UploadFile = File(...), session: AsyncSession = Depends(get_async_session)):
    meta = await hash_uploadfile(file)
    sha256 = meta["sha256"]
    filename = file.filename

    row = await session.execute(select(Observable).where(Observable.type == "hash", Observable.value == sha256))
    obs = row.scalar_one_or_none()
    if not obs:
        obs = Observable(type="hash", value=sha256)
        session.add(obs)
        await session.flush()
    else:
        await session.execute(update(Observable).where(Observable.id == obs.id).values(last_seen=func.now()))

    stmt = (
        pg_insert(ObservableFile)
        .values(
            observable_id=obs.id,
            filename=filename,
            size_bytes=meta["size_bytes"],
            md5=meta["md5"],
            sha1=meta["sha1"],
            sha256=sha256,
        )
        .on_conflict_do_update(
            index_elements=[ObservableFile.observable_id],
            set_={
                "filename": filename,
                "size_bytes": meta["size_bytes"],
                "md5": meta["md5"],
                "sha1": meta["sha1"],
                "sha256": sha256,
                "uploaded_at": func.now(),
            },
        )
    )
    await session.execute(stmt)

    reports: List[Dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=20) as client:
        tasks: List[Awaitable[Dict[str, Any]]] = []
        vt_key = pick_key("VT_API_KEYS")
        if vt_key:
            tasks.append(safe_call("virustotal", lambda: vt_lookup(sha256, "hash", vt_key, client)))
        ot_key = pick_key("OPENTIP_API_KEY")
        if ot_key:
            tasks.append(safe_call("kaspersky-opentip", lambda: opentip_hash(sha256, ot_key, client)))
        fs_key = pick_key("FILESCAN_API_KEY")
        if fs_key:
            tasks.append(safe_call("filescan.io", lambda: filescan_lookup(sha256, fs_key, client)))
        prov_results = await asyncio.gather(*tasks, return_exceptions=False)
        reports.extend(prov_results)

    reports.append(malprob_link(sha256))

    for res_ in reports:
        await session.execute(
            insert(ObservableReport).values(
                observable_id=obs.id,
                provider=res_.get("provider"),
                verdict=res_.get("verdict"),
                score=res_.get("score"),
                link=res_.get("link"),
                raw=res_.get("raw"),
            )
        )

    await session.commit()

    return {
        "observable": {"id": str(obs.id), "type": "hash", "value": sha256},
        "risk": aggregate(reports),  # <— sudah exclude OFFLINE/UNKNOWN + distribution + suggested_label
        "reports": reports,
        "filemeta": {"filename": filename, **meta},
    }


@router.get("/history")
async def history(
    q: Optional[str] = Query(None),
    typ: Optional[str] = Query(None),
    provider: Optional[str] = Query(None),
    page: int = 1,
    size: int = 20,
    session: AsyncSession = Depends(get_async_session),
):
    page = max(1, page)
    size = min(100, max(1, size))

    stmt = select(Observable).order_by(desc(Observable.last_seen))
    if q:
        stmt = stmt.where(Observable.value.ilike(f"%{q}%"))
    if typ:
        stmt = stmt.where(Observable.type == typ)
    stmt = stmt.offset((page - 1) * size).limit(size)

    obs_rows = (await session.execute(stmt)).scalars().all()
    ids = [o.id for o in obs_rows]

    rep_map: Dict[str, List[Dict[str, Any]]] = {}
    if ids:
        rep = select(ObservableReport).where(ObservableReport.observable_id.in_(ids))
        if provider:
            rep = rep.where(ObservableReport.provider == provider)
        for r in (await session.execute(rep)).scalars().all():
            rep_map.setdefault(str(r.observable_id), []).append(
                {
                    "provider": r.provider,
                    "verdict": r.verdict,
                    "score": r.score,
                    "link": r.link,
                    "observed_at": r.observed_at.isoformat(),
                    # 'ok' & 'raw' tidak tersedia di history — aggregate() akan treat default ok=True
                }
            )

    items = []
    for o in obs_rows:
        reps = rep_map.get(str(o.id), [])
        items.append(
            {
                "id": str(o.id),
                "type": o.type,
                "value": o.value,
                "last_seen": o.last_seen.isoformat(),
                "risk": aggregate(reps),  # <— konsisten exclude UNKNOWN (verdict None/unknown)
                "reports": reps[-3:],
            }
        )
    return {"page": page, "size": size, "items": items}
