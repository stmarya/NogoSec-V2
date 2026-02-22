# app/routes/cve_enrich_routes.py

import json
import re
from typing import Any, Dict

from fastapi import APIRouter, Depends, HTTPException, Query, Path, Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_async_session

# ---------- Model (toleran import) ----------
try:
    from app.models import CVEData, CVE
except ImportError:
    CVEData = None
    CVE = None

# ❗️Tanpa prefix: biar 1 handler bisa punya 2 path (singular & plural)
enrich_router = APIRouter(prefix="/api", tags=["cve-enrich"])

# =============================================================================
# Security helpers (anti-XSS hygiene)
# =============================================================================

_CONTROL_CHARS = re.compile(r"[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]")
_MAX_STR_LEN = 8000

# ✅ Manual CVE validator (lebih konsisten dari Path(pattern=...) lintas versi)
CVE_ID_RE = re.compile(r"^CVE-\d{4}-\d+$")


def _clean_str(s: str) -> str:
    if s is None:
        return s
    if not isinstance(s, str):
        s = str(s)
    s = _CONTROL_CHARS.sub("", s)
    if len(s) > _MAX_STR_LEN:
        s = s[:_MAX_STR_LEN]
    return s


def _sanitize_json(obj: Any) -> Any:
    if obj is None:
        return None
    if isinstance(obj, str):
        return _clean_str(obj)
    if isinstance(obj, list):
        return [_sanitize_json(x) for x in obj]
    if isinstance(obj, dict):
        return {str(k): _sanitize_json(v) for k, v in obj.items()}
    return obj


# ---------- utils ----------
def _get(obj: Any, *keys, default=None):
    for k in keys:
        if hasattr(obj, k):
            v = getattr(obj, k)
        elif isinstance(obj, dict):
            v = obj.get(k)
        else:
            v = None
        if v is not None:
            return v
    return default


def _json_maybe(v):
    if isinstance(v, (dict, list)):
        return v
    if isinstance(v, str):
        try:
            return json.loads(v)
        except Exception:
            return None
    return None


def _json_field(row: Any, *names, default=None):
    for name in names:
        v = _get(row, name)
        if v is None:
            continue
        if isinstance(v, (dict, list)):
            return v
        parsed = _json_maybe(v)
        if parsed is not None:
            return parsed
    return default


def _id_column(Model):
    if Model is None:
        return None
    for name in ("id", "cve_id", "cve"):
        if hasattr(Model, name):
            return getattr(Model, name)
    return None


# ---------- cari record (prioritas cve_data) ----------
async def _find_cve_row(session: AsyncSession, cve_id: str):
    for Model in (CVEData, CVE):  # penting: cve_data dulu
        col = _id_column(Model)
        if Model is None or col is None:
            continue
        row = (await session.execute(select(Model).where(col == str(cve_id)))).scalar_one_or_none()
        if row:
            return row
    return None


# ---------- normalizer ----------
def _ensure_config_nodes(cfg: Any) -> Dict[str, Any]:
    if not cfg:
        return {}
    if isinstance(cfg, dict):
        return cfg
    if isinstance(cfg, list):
        # Check if list of nodes or list of matches
        is_node_list = False
        if len(cfg) > 0 and isinstance(cfg[0], dict):
            # Typical node keys
            if any(k in cfg[0] for k in ("operator", "children", "cpeMatch", "cpe_match", "nodes")):
                is_node_list = True
        
        if is_node_list:
            return {"nodes": cfg}
        else:
            return {"nodes": [{"cpeMatch": cfg}]}
    return {}

def _normalize(row: Any) -> Dict[str, Any]:
    cfg = _json_field(row, "configurations", "cpe_matches", default={})
    cfg = _ensure_config_nodes(cfg)

    weaknesses = _json_field(row, "weaknesses", "cwe_ids", default=[])
    if weaknesses and isinstance(weaknesses, list) and weaknesses and isinstance(weaknesses[0], str):
        src = _get(row, "source") or "NVD"
        weaknesses = [{"source": src, "description": [{"lang": "en", "value": w}]} for w in weaknesses]

    references = _json_field(row, "references", default=[])
    metrics = _json_field(row, "metrics", default={})

    vector = _get(row, "cvss_vector", "vector_string", "vectorString", "vector")
    cvss_version = _get(row, "cvss_version")
    cvss_score = _get(row, "cvss_score", "base_score")
    severity = (_get(row, "severity") or "").upper() or None
    exploitability = _get(row, "exploitability_score", "exploitabilityScore")
    impact = _get(row, "impact_score", "impactScore")

    data = {
        "id": _get(row, "cve_id", "id"),
        "description": _get(row, "description", "summary"),
        "published_date": _get(row, "published_date", "published"),
        "lastModified": _get(row, "last_modified", "lastModified"),
        "cvss_score": cvss_score,
        "severity": severity,
        "source": _get(row, "source", "sourceIdentifier"),
        "cvss_version": cvss_version,
        "vectorString": vector,
        "exploitabilityScore": exploitability,
        "impactScore": impact,
        "metrics": metrics or {},
        "references": references or [],
        "weaknesses": weaknesses or [],
        "configurations": cfg or {},
        "known_exploited": _get(row, "known_exploited", default=False),
        "has_poc": _get(row, "has_poc", default=False),
    }

    if data.get("lastModified") and not _get(row, "last_modified"):
        data["last_modified"] = data["lastModified"]

    intel = _json_maybe(_get(row, "intel"))
    if intel:
        m = data["metrics"] or intel.get("metrics") or {}
        data["metrics"] = m

        chosen = None
        for key in ("cvssMetricV31", "cvssMetricV30", "cvssMetricV2"):
            arr = m.get(key)
            if isinstance(arr, list) and arr:
                chosen = arr[0]
                break

        if not data["cvss_version"]:
            data["cvss_version"] = (chosen or {}).get("cvssData", {}).get("version")
        if not data["vectorString"]:
            data["vectorString"] = (chosen or {}).get("cvssData", {}).get("vectorString")
        if data["cvss_score"] is None:
            data["cvss_score"] = (chosen or {}).get("cvssData", {}).get("baseScore") or (chosen or {}).get("baseScore")
        if not data["severity"]:
            sev = (chosen or {}).get("cvssData", {}).get("baseSeverity") or (chosen or {}).get("baseSeverity")
            data["severity"] = str(sev).upper() if sev else None
        if data["exploitabilityScore"] is None:
            data["exploitabilityScore"] = (chosen or {}).get("exploitabilityScore")
        if data["impactScore"] is None:
            data["impactScore"] = (chosen or {}).get("impactScore")

        if not data["references"]:
            data["references"] = intel.get("references") or []
        if not data["weaknesses"]:
            data["weaknesses"] = intel.get("weaknesses") or []
        if not data["configurations"]:
            data["configurations"] = intel.get("configurations") or {}
        if not data["source"]:
            data["source"] = intel.get("source") or intel.get("sourceIdentifier")

    if not isinstance(data["references"], list):
        data["references"] = []
    if not isinstance(data["weaknesses"], list):
        data["weaknesses"] = []
    if isinstance(data["configurations"], list):
        data["configurations"] = _ensure_config_nodes(data["configurations"])

    if not data["metrics"] and (data["cvss_score"] is not None or data["vectorString"] or data["severity"]):
        data["metrics"] = {
            "cvssMetricV31": [{
                "cvssData": {
                    "version": data["cvss_version"] or "3.1",
                    "vectorString": data["vectorString"] or "",
                    "baseScore": data["cvss_score"],
                    "baseSeverity": data["severity"],
                },
                "exploitabilityScore": data["exploitabilityScore"],
                "impactScore": data["impactScore"],
            }]
        }

    return _sanitize_json(data)


# =============================================================================
# Routes
# =============================================================================
@enrich_router.get("/cve/enrich/{cve_id}")
@enrich_router.get("/cves/enrich/{cve_id}")
async def enrich_cve(
    response: Response,
    cve_id: str = Path(
        ...,
        pattern=r"^CVE-\d{4}-\d+$",
        description="CVE ID (e.g., CVE-2023-1234)",
    ),
    full: bool = Query(False),
    session: AsyncSession = Depends(get_async_session),
):
    # normalize input: trim + uppercase
    cve_id = (cve_id or "").strip().upper()

    # ✅ HARD BLOCK invalid input (jangan sampai masuk branch "not found" dsb)
    if not CVE_ID_RE.match(cve_id):
        raise HTTPException(status_code=422, detail="Invalid CVE ID")

    # security headers (per-endpoint, minimal hardening)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-store"
    response.headers["Content-Type"] = "application/json; charset=utf-8"

    row = await _find_cve_row(session, cve_id)
    if row is None:
        # ✅ no reflection
        raise HTTPException(status_code=404, detail="CVE not found")

    data = _normalize(row)
    if not full:
        data.pop("references", None)
        data.pop("configurations", None)
        data.pop("metrics", None)
    return data
