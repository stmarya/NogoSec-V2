

import csv
import io
import os
import json
import hashlib
from datetime import datetime
from typing import Any, Dict, List, Tuple, Optional
from urllib.parse import urlparse

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

# ===== Safe imports & fallbacks =====
try:
    from app.utils.security import sha256_hex as _sha256_hex  # type: ignore
except Exception:
    def _sha256_hex(s: str) -> str:
        return hashlib.sha256((s or "").encode("utf-8")).hexdigest()

try:
    from app.config import LEAKS_HASH_SALT as _LEAKS_HASH_SALT  # type: ignore
except Exception:
    _LEAKS_HASH_SALT = os.getenv("LEAKS_HASH_SALT", "")

sha256_hex = _sha256_hex
LEAKS_HASH_SALT = _LEAKS_HASH_SALT


# ========= Parsing helpers =========

def _read_text(content: bytes) -> str:
    try:
        return content.decode("utf-8")
    except Exception:
        return content.decode("latin-1", errors="ignore")


def _guess_file_kind(filename: str, first_kb: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".json"):
        return "json"
    if name.endswith(".csv"):
        return "csv"
    if name.endswith(".txt"):
        return "txt"
    s = first_kb.decode("utf-8", "ignore").lstrip()
    if s.startswith("{") or s.startswith("["):
        return "json"
    if "\n" in s and "," in (s.splitlines()[0] if s.splitlines() else ""):
        return "csv"
    return "txt"


def _rows_from_json(blob: str) -> List[Dict[str, Any]]:
    try:
        data = json.loads(blob)
        if isinstance(data, dict) and isinstance(data.get("leak_records"), list):
            return list(data["leak_records"])
        if isinstance(data, list):
            return list(data)
        if isinstance(data, dict):
            return [data]
    except Exception:
        pass

    # NDJSON fallback
    rows: List[Dict[str, Any]] = []
    for line in (l for l in blob.splitlines() if l.strip()):
        try:
            rows.append(json.loads(line))
        except Exception:
            rows = []
            break
    return rows


def _rows_from_csv(blob: str) -> List[Dict[str, Any]]:
    reader = csv.DictReader(io.StringIO(blob))
    out: List[Dict[str, Any]] = []
    for r in reader:
        nr = {(k or "").strip().lower(): (v if v is not None else "").strip() for k, v in r.items()}
        out.append(nr)
    return out


def _parse_line_freeform(line: str) -> Tuple[str, str, str, Optional[str], Optional[str]]:
    s = line.strip()
    if not s:
        return "", "", "", None, None
    if "," in s:
        parts = [p.strip() for p in s.split(",")]
        url = parts[0] if parts else ""
        identity = parts[1] if len(parts) > 1 else ""
        password = parts[2] if len(parts) > 2 else ""
        source = parts[3] if len(parts) > 3 else None
        found_at = parts[4] if len(parts) > 4 else None
        return url, identity, password, source, found_at
    return s, "", "", None, None


def _rows_from_text(blob: str) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    for raw in blob.splitlines():
        raw = raw.strip()
        if not raw:
            continue
        url, identity, password, source, found_at = _parse_line_freeform(raw)
        rows.append(
            {"url": url, "identity": identity, "password": password, "source": source, "found_at": found_at}
        )
    return rows


# ========= Normalization helpers =========

def _domain_from_url(u: str) -> Optional[str]:
    try:
        return urlparse(u).hostname
    except Exception:
        return None


def _detect_identity_type(val: str) -> str:
    s = (val or "").strip()
    if not s:
        return "unknown"
    if "@" in s:
        return "email"
    if s.startswith("+") or s.isdigit():
        return "phone"
    return "username"


def _mask_identity(identity: str, identity_type: str) -> str:
    s = (identity or "").strip()
    if not s:
        return ""
    if identity_type == "email" or "@" in s:
        user, _, dom = s.partition("@")
        if not dom:
            return (s[:1] + "***") if s else "***"
        return (user[:1] + "***@" + dom) if user else "***@" + dom
    if len(s) <= 2:
        return s[:1] + "*"
    return s[0] + "***" + s[-1]


def _parse_ts(ts: str) -> Optional[str]:
    if not ts:
        return None
    t = ts.strip()
    for fmt in ("%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%dT%H:%M:%S.%f%z", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            if t.endswith("Z"):
                t = t.replace("Z", "+00:00")
            return datetime.strptime(t, fmt).isoformat()
        except Exception:
            continue
    return None


def _identity_hash(identity_type: str, identity_plain: str) -> str:
    base = f"{identity_type}:{(identity_plain or '').lower()}"
    return sha256_hex(base + (LEAKS_HASH_SALT or ""))


def _synthetic_hash(url: str, domain: str, rec: Dict[str, Any]) -> str:
    seed = json.dumps(
        {"u": (url or "").lower(), "d": (domain or "").lower(),
         "src": (rec.get("source") or "").lower(),
         "ev": (rec.get("evidence_url") or "").lower(),
         "attrs": rec.get("attributes") or {}},
        sort_keys=True, default=str
    )
    return sha256_hex(f"anon|{seed}|{LEAKS_HASH_SALT or ''}")


def _normalize_record(rec: Dict[str, Any]) -> Dict[str, Any]:
    url = (rec.get("url") or rec.get("link") or "").strip()
    domain = (rec.get("domain") or _domain_from_url(url) or "").strip()

    identity_plain = (
        rec.get("identity_plain") or rec.get("identity") or rec.get("email") or
        rec.get("username") or rec.get("login") or rec.get("user") or rec.get("account") or ""
    ).strip()

    itype = _detect_identity_type(identity_plain)
    identity_masked = _mask_identity(identity_plain, itype)
    id_hash = _identity_hash(itype, identity_plain) if identity_plain else _synthetic_hash(url, domain, rec)

    pwd_plain = (
        rec.get("password_plain") or rec.get("password") or rec.get("pass") or
        rec.get("pwd") or rec.get("credential") or ""
    ).strip() or None

    ts = rec.get("found_at") or rec.get("insertion_timestamp") or rec.get("timestamp") or rec.get("date") or ""
    found_at = _parse_ts(ts)

    attrs = rec.get("attributes")
    if not isinstance(attrs, dict):
        attrs = {}
    for k in ("ip", "country", "asn", "log_name", "log_info", "ds"):
        v = rec.get(k)
        if v is not None and k not in attrs:
            attrs[k] = v
    try:
        path = urlparse(url).path
        if path and "path" not in attrs:
            attrs["path"] = path
    except Exception:
        pass

    return {
        "resource_kind": (rec.get("resource_kind") or "web").strip() or "web",
        "platform": (rec.get("platform") or "web").strip() or "web",
        "domain": domain,
        "url": url or "",
        "app_package": (rec.get("app_package") or "").strip() or "",
        "identity_type": itype or "unknown",
        "identity_masked": identity_masked or "",
        "identity_plain": identity_plain,
        "identity_hash": id_hash,
        "password_plain": pwd_plain,
        "password_hash": sha256_hex(pwd_plain) if pwd_plain else (rec.get("password_hash") or None),
        "password_present": bool(pwd_plain),
        "password_exposure": "plaintext" if pwd_plain else (rec.get("password_exposure") or "unknown"),
        "confidence": int(rec.get("confidence")) if str(rec.get("confidence") or "").isdigit() else None,
        "severity": (rec.get("severity") or "medium").lower(),
        "status": (rec.get("status") or "new").lower(),
        "evidence_url": (rec.get("evidence_url") or "").strip() or "",
        "source": (rec.get("source") or domain or "manual") or "manual",
        "found_at": found_at,
        "attributes": attrs or {},
    }


# ========= Public API =========

async def handle_upload_file(session: AsyncSession, content: bytes, filename: str) -> Dict[str, Any]:
    try:
        text_blob = _read_text(content)
        kind = _guess_file_kind(filename, content[:4096])

        if kind == "json":
            rows = _rows_from_json(text_blob) or _rows_from_json(
                "\n".join([l for l in text_blob.splitlines() if l.strip()])
            )
        elif kind == "csv":
            rows = _rows_from_csv(text_blob)
        else:
            rows = _rows_from_text(text_blob)

        total = len(rows)

        normalized: List[Dict[str, Any]] = []
        for r in rows:
            try:
                normalized.append(_normalize_record(r or {}))
            except Exception:
                continue

        if not normalized:
            return {
                "ok": True, "rows": total, "normalized": 0, "deduped": 0, "inserted": 0,
                "skipped": total, "kind": kind, "filename": filename, "debug_size": len(content),
                "errors": ["no valid rows after normalization"],
            }

        # Dedup key
        seen = set()
        deduped: List[Dict[str, Any]] = []
        for r in normalized:
            key = ((r.get("url") or r.get("domain") or ""), r["identity_hash"], r.get("evidence_url") or "")
            if key in seen:
                continue
            seen.add(key)
            deduped.append(r)

        # Build SQL
        cols = [
            "resource_kind","platform","domain","url","app_package",
            "identity_type","identity_masked","identity_plain","identity_hash",
            "password_plain","password_hash","password_present","password_exposure",
            "confidence","severity","status",
            "evidence_url","source","found_at","attributes",
        ]
        cols_sql = ", ".join(cols)
        vals_sql = ", ".join([
            ":resource_kind", ":platform", ":domain", ":url", ":app_package",
            ":identity_type", ":identity_masked", ":identity_plain", ":identity_hash",
            ":password_plain", ":password_hash", ":password_present", ":password_exposure",
            ":confidence", ":severity", ":status",
            ":evidence_url", ":source",
            "COALESCE(CAST(:found_at AS timestamptz), NOW())",
            "CAST(:attributes AS jsonb)"
        ])
        insert_sql = text(
            f"INSERT INTO public.leak_records ({cols_sql}) VALUES ({vals_sql}) ON CONFLICT DO NOTHING"
        )

        payload: List[Dict[str, Any]] = []
        for r in deduped:
            p = {k: r.get(k) for k in cols}
            # jangan kirim None untuk text wajib
            for k in ("resource_kind","platform","domain","url","app_package",
                      "identity_type","identity_masked","password_exposure",
                      "severity","status","evidence_url","source"):
                if k in p and p[k] is None:
                    p[k] = ""
            p["attributes"] = json.dumps(r.get("attributes") or {})
            payload.append(p)

        inserted = 0
        errors: List[str] = []
        rowcount_raw: Optional[int] = None

        try:
            if payload:
                result = await session.execute(insert_sql, payload)  # executemany
                await session.commit()
                rowcount_raw = getattr(result, "rowcount", None)
                inserted = rowcount_raw if isinstance(rowcount_raw, int) and rowcount_raw > 0 else 0
        except Exception as e:
            await session.rollback()
            errors.append(str(e))
            # fallback per-row
            for p in payload:
                try:
                    await session.execute(insert_sql, p)
                    inserted += 1
                except Exception as ee:
                    if len(errors) < 8:
                        errors.append(str(ee))
            await session.commit()

        return {
            "ok": True, "rows": total, "normalized": len(normalized), "deduped": len(deduped),
            "inserted": inserted, "skipped": max(0, total - len(normalized)),
            "kind": kind, "filename": filename, "debug_size": len(content),
            "rowcount_raw": rowcount_raw, "conflict_hint": "ON CONFLICT DO NOTHING",
            "errors": errors[:8],
        }

    except Exception as e:
        try:
            await session.rollback()
        except Exception:
            pass
        return {
            "ok": False, "error": str(e), "rows": 0, "normalized": 0, "deduped": 0,
            "inserted": 0, "skipped": 0, "kind": "unknown",
            "filename": filename, "debug_size": len(content) if content else 0,
        }
