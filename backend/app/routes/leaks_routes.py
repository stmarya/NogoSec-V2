# backend/app/routes/leaks_routes.py


import os
import re
import hashlib
from typing import Optional, List

from fastapi import APIRouter, Depends, UploadFile, File, Query, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import require_perms, get_current_user


# ===== Optional deps with safe fallbacks =====
try:
    from app.utils.security import sha256_hex as _sha256_hex  # type: ignore
except Exception:
    _sha256_hex = None

try:
    from app.config import LEAKS_HASH_SALT  # type: ignore
except Exception:
    LEAKS_HASH_SALT = os.getenv("LEAKS_HASH_SALT", "")

# ==== Schemas (pakai kalau ada; kalau tidak, fallback ke dict agar tidak 500) ====
try:
    from app.schemas.leaks import (  # type: ignore
        LeakListOut, LeakItemOut, IdentityOut, EvidenceOut,
        SummaryOut, TrendOut, TrendPoint, BreakdownOut, BreakdownBucket
    )
    _HAS_SCHEMAS = True
except Exception:
    LeakListOut = dict  # type: ignore
    LeakItemOut = dict  # type: ignore
    IdentityOut = dict  # type: ignore
    EvidenceOut = dict  # type: ignore
    SummaryOut = dict  # type: ignore
    TrendOut = dict  # type: ignore
    TrendPoint = dict  # type: ignore
    BreakdownOut = dict  # type: ignore
    BreakdownBucket = dict  # type: ignore
    _HAS_SCHEMAS = False

# ==== Upload handler (di-import di runtime) ====
try:
    from app.services.leaks_upload import handle_upload_file  # type: ignore
except Exception:
    async def handle_upload_file(session: AsyncSession, content: bytes, filename: str):
        return {"rows": 0, "inserted": 0, "skipped": 0, "filename": filename}


router = APIRouter(prefix="/api", tags=["leaks"])


def sha256_hex(value: str) -> str:
    if _sha256_hex:
        return _sha256_hex(value)
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _add_date_filter(where: List[str], params: dict, start: Optional[str], end: Optional[str], col: str = "found_at"):
    # FIX: gunakan to_date agar param string 'YYYY-MM-DD' kompatibel dengan asyncpg
    if start:
        where.append(f"{col}::date >= to_date(:start, 'YYYY-MM-DD')")
        params["start"] = str(start)
    if end:
        where.append(f"{col}::date <= to_date(:end, 'YYYY-MM-DD')")
        params["end"] = str(end)


# ===== List & Detail =====
@router.get("/leaks", response_model=LeakListOut)
async def list_leaks(
    query: Optional[str] = Query(None),
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = 1,
    size: int = 20,
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):

    where: List[str] = ["1=1"]
    params: dict = {}

    if query:
        tokens = [t for t in re.split(r"\s+", query.strip()) if t][:6]
        for i, tok in enumerate(tokens):
            p = f"q{i}"
            params[p] = f"%{tok}%"
            where.append(
                f"""(
                    domain ILIKE :{p}
                    OR url ILIKE :{p}
                    OR app_package ILIKE :{p}
                    OR platform ILIKE :{p}
                    OR resource_kind ILIKE :{p}
                    OR source ILIKE :{p}
                    OR evidence_url ILIKE :{p}
                    OR identity_masked ILIKE :{p}
                    OR COALESCE(identity_plain,'') ILIKE :{p}
                    OR severity ILIKE :{p}
                    OR status ILIKE :{p}
                    OR attributes::text ILIKE :{p}
                )"""
            )

    _add_date_filter(where, params, start, end)

    if severity:
        where.append("severity ILIKE :sev")
        params["sev"] = severity
    if status:
        where.append("status ILIKE :stat")
        params["stat"] = status

    ws = " AND ".join(where)

    total = (
        await session.execute(
            text(f"SELECT COUNT(*) FROM public.leak_records WHERE {ws}"),
            params,
        )
    ).scalar_one()

    offset = max(0, (page - 1) * max(1, size))
    rows = (
        await session.execute(
            text(
                f"""
        SELECT
            id, resource_kind, platform, domain, url, app_package, identity_type, identity_masked,
            password_present,
            COALESCE(password_exposure, 'unknown') AS password_exposure,
            COALESCE(confidence, 0) AS confidence,
            COALESCE(severity, 'medium') AS severity,
            COALESCE(status, 'new') AS status,
            evidence_url, source, found_at, attributes,
            COALESCE(identity_plain, '') AS identity_plain
        FROM public.leak_records
        WHERE {ws}
        ORDER BY found_at DESC NULLS LAST, id DESC
        LIMIT :limit OFFSET :offset
        """
            ),
            {**params, "limit": size, "offset": offset},
        )
    ).mappings().all()

    def map_item(r):
        breach_title = r["domain"] or r["app_package"] or "(manual)"
        show_identity = r.get("identity_plain") or r.get("identity_masked") or ""
        identities = [IdentityOut(type=r.get("identity_type") or "", masked=show_identity)] if _HAS_SCHEMAS else []
        data_types = []
        if r.get("password_present"):
            data_types.append("credentials")
        if r.get("resource_kind") == "source_link":
            data_types.append("source")
        item = {
            "id": r["id"],
            "breach_title": breach_title,
            "source": r.get("domain") or r.get("source") or "",
            "found_at": (r["found_at"].isoformat() if r.get("found_at") else ""),
            "identities": identities,
            "data_types": data_types,
            "password_exposure": r.get("password_exposure"),
            "hash_type": None,
            "confidence": int(r.get("confidence") or 0),
            "severity": r.get("severity"),
            "status": r.get("status"),
            "evidence": EvidenceOut(has_preview=False) if _HAS_SCHEMAS else {"has_preview": False},
        }
        return LeakItemOut(**item) if _HAS_SCHEMAS else item

    items = [map_item(r) for r in rows]
    return LeakListOut(items=items, page=page, size=size, total=total) if _HAS_SCHEMAS else {
        "items": items, "page": page, "size": size, "total": total
    }


@router.get("/leaks/{leak_id}", response_model=LeakItemOut)
@router.get("/leaks/{leak_id}", response_model=LeakItemOut)
async def get_leak(
    leak_id: int,
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):

    r = (
        await session.execute(
            text(
                """
      SELECT
         id, resource_kind, platform, domain, url, app_package, identity_type, identity_masked,
         password_present,
         COALESCE(password_exposure,'unknown') AS password_exposure,
         COALESCE(confidence, 0) AS confidence,
         COALESCE(severity,'medium') AS severity,
         COALESCE(status,'new') AS status,
         evidence_url, source, found_at, attributes,
         COALESCE(identity_plain,'') AS identity_plain
      FROM public.leak_records
      WHERE id=:id
    """
            ),
            {"id": leak_id},
        )
    ).mappings().first()
    if not r:
        empty = {"id": leak_id, "breach_title": "(not found)", "source": "", "found_at": "", "identities": [],
                 "severity": "low", "status": "new"}
        return LeakItemOut(**empty) if _HAS_SCHEMAS else empty

    breach_title = r["domain"] or r["app_package"] or "(manual)"
    show_identity = r.get("identity_plain") or r.get("identity_masked") or ""
    identities = [IdentityOut(type=r.get("identity_type") or "", masked=show_identity)] if _HAS_SCHEMAS else []
    data_types = []
    if r.get("password_present"):
        data_types.append("credentials")
    if r.get("resource_kind") == "source_link":
        data_types.append("source")

    item = {
        "id": r["id"],
        "breach_title": breach_title,
        "source": r.get("domain") or r.get("source") or "",
        "found_at": (r["found_at"].isoformat() if r.get("found_at") else ""),
        "identities": identities,
        "data_types": data_types,
        "password_exposure": r.get("password_exposure"),
        "hash_type": None,
        "confidence": int(r.get("confidence") or 0),
        "severity": r.get("severity"),
        "status": r.get("status"),
        "evidence": EvidenceOut(has_preview=False) if _HAS_SCHEMAS else {"has_preview": False},
    }
    return LeakItemOut(**item) if _HAS_SCHEMAS else item


@router.patch("/leaks/{leak_id}")
async def patch_leak(
    leak_id: int,
    body: dict,
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.write")),
):
    status_val = body.get("status")
    if status_val:
        await session.execute(
            text("UPDATE public.leak_records SET status=:s WHERE id=:id"),
            {"s": status_val, "id": leak_id},
        )
        await session.commit()
    return {"ok": True}


@router.post("/leaks/upload")
async def upload_leaks(
    file: UploadFile = File(...),
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.write")),
):
    content = await file.read()
    result = await handle_upload_file(session, content, file.filename or "")
    # jadikan bentuk respons konsisten untuk FE
    return {"ok": True, **result}


# ===== Stats =====
@router.get("/stats/leaks/summary", response_model=SummaryOut)
async def stats_summary(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):

    where: List[str] = ["1=1"]
    params: dict = {}
    _add_date_filter(where, params, start, end)
    ws = " AND ".join(where)

    total = (
        await session.execute(text(f"SELECT COUNT(*) FROM public.leak_records WHERE {ws}"), params)
    ).scalar_one()

    new_week = (
        await session.execute(
            text(
                f"""
                SELECT COUNT(*)
                FROM public.leak_records
                WHERE {ws} AND found_at >= now() - interval '7 days'
                """
            ),
            params,
        )
    ).scalar_one()

    exposed = (
        await session.execute(
            text(
                f"""
                SELECT COUNT(*)
                FROM public.leak_records
                WHERE {ws} AND COALESCE(identity_plain,'') <> ''
                """
            ),
            params,
        )
    ).scalar_one()

    high = (
        await session.execute(
            text(
                f"""
                SELECT COUNT(*)
                FROM public.leak_records
                WHERE {ws} AND severity IN ('high','critical')
                """
            ),
            params,
        )
    ).scalar_one()

    sources = (
        await session.execute(
            text(
                f"""
                SELECT COUNT(DISTINCT domain)
                FROM public.leak_records
                WHERE {ws} AND COALESCE(domain,'') <> ''
                """
            ),
            params,
        )
    ).scalar_one()

    payload = {
        "total": total,
        "newThisWeek": new_week,
        "exposedAccounts": exposed,
        "highSeverity": high,
        "sources": sources,
        "trend": None,
    }
    return SummaryOut(**payload) if _HAS_SCHEMAS else payload


@router.get("/stats/leaks/trend", response_model=TrendOut)
async def stats_trend(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):

    where: List[str] = ["1=1"]
    params: dict = {}
    _add_date_filter(where, params, start, end)
    ws = " AND ".join(where)

    rows = (
        await session.execute(
            text(
                f"""
      SELECT to_char(date_trunc('day', found_at), 'YYYY-MM-DD') AS d, COUNT(*) c
      FROM public.leak_records
      WHERE {ws}
      GROUP BY 1 ORDER BY 1
    """
            ),
            params,
        )
    ).mappings().all()

    items = [TrendPoint(date=r["d"], count=r["c"]) if _HAS_SCHEMAS else {"date": r["d"], "count": r["c"]} for r in rows]
    return TrendOut(items=items) if _HAS_SCHEMAS else {"items": items}


@router.get("/stats/leaks/breakdown", response_model=BreakdownOut)
async def stats_breakdown(
    start: Optional[str] = Query(None),
    end: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):

    where: List[str] = ["1=1"]
    params: dict = {}
    _add_date_filter(where, params, start, end)
    ws = " AND ".join(where)

    by_type = (
        await session.execute(
            text(
                f"""
      SELECT CASE WHEN password_present THEN 'credentials'
                  WHEN resource_kind='source_link' THEN 'source'
                  ELSE 'other' END AS t, COUNT(*) c
      FROM public.leak_records
      WHERE {ws}
      GROUP BY 1 ORDER BY 2 DESC
    """
            ),
            params,
        )
    ).mappings().all()

    by_source = (
        await session.execute(
            text(
                f"""
      SELECT COALESCE(NULLIF(domain,''),'(unknown)') AS src, COUNT(*) c
      FROM public.leak_records
      WHERE {ws}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 12
    """
            ),
            params,
        )
    ).mappings().all()

    by_sev = (
        await session.execute(
            text(
                f"""
      SELECT COALESCE(severity,'unknown') AS severity, COUNT(*) c
      FROM public.leak_records
      WHERE {ws}
      GROUP BY 1 ORDER BY 2 DESC
    """
            ),
            params,
        )
    ).mappings().all()

    payload = {
        "byType": [BreakdownBucket(type=r["t"], count=r["c"]) if _HAS_SCHEMAS else {"type": r["t"], "count": r["c"]} for r in by_type],
        "bySource": [BreakdownBucket(source=r["src"], count=r["c"]) if _HAS_SCHEMAS else {"source": r["src"], "count": r["c"]} for r in by_source],
        "bySeverity": [BreakdownBucket(severity=r["severity"], count=r["c"]) if _HAS_SCHEMAS else {"severity": r["severity"], "count": r["c"]} for r in by_sev],
    }
    return BreakdownOut(**payload) if _HAS_SCHEMAS else payload


@router.get("/health-leaks")
async def health_leaks():
    return {"ok": True, "scope": "leaks"}


@router.get("/leaks/{leak_id}/secret")
async def get_secret(
    leak_id: int,
    include_sensitive: int = 0,
    session: AsyncSession = Depends(get_async_session),
    _: None = Depends(require_perms("leak.read")),
):
    if not include_sensitive:
        raise HTTPException(status_code=403, detail="include_sensitive=1 required")
    row = (
        await session.execute(
            text(
                "SELECT identity_plain, password_plain FROM public.leak_records WHERE id=:id"
            ),
            {"id": leak_id},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Leak not found")
    return {"identity": row["identity_plain"], "password": row["password_plain"]}
