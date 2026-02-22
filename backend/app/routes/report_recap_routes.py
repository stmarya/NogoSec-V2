

from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional, Tuple
import csv
import io
import logging
import asyncio
import time
import os

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant
from app.models.user import User


logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/reports", tags=["Reports - Recap"])


_BACKFILL_LOCK = asyncio.Lock()
_BACKFILL_LAST_RUN: Dict[Tuple[int, int], float] = {}
_BACKFILL_COOLDOWN_SECONDS = 300.0
_MAX_RECAP_RANGE_DAYS = int(os.getenv("RECAP_MAX_RANGE_DAYS", "365"))
_DISABLE_QUERY_GET_REPORTS = str(os.getenv("REPORTS_DISABLE_QUERY_GET", "true")).strip().lower() in {
    "1",
    "true",
    "yes",
    "on",
}


def _guard_reports_get_query_disabled() -> None:
    if _DISABLE_QUERY_GET_REPORTS:
        raise HTTPException(
            status_code=410,
            detail="This GET endpoint is disabled. Use POST /api/reports/recap/query.",
        )


# -----------------------------
# Date helpers
# -----------------------------
def _parse_date_or_datetime(v: str) -> Tuple[datetime, bool]:
    """
    Accept:
      - YYYY-MM-DD (date only)  -> returns (datetime at 00:00:00, is_date_only=True)
      - ISO datetime            -> returns (datetime parsed, is_date_only=False)

    Handles trailing 'Z' by converting to +00:00 for fromisoformat compatibility.
    """
    s = (v or "").strip()
    if not s:
        raise HTTPException(status_code=400, detail="start/end is required")

    # date-only
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        try:
            d = datetime.strptime(s, "%Y-%m-%d").date()
            return datetime(d.year, d.month, d.day, 0, 0, 0), True
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD")

    # datetime
    try:
        ss = s.replace("Z", "+00:00")
        dt = datetime.fromisoformat(ss)
        return dt, False
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid datetime format. Use ISO 8601 or YYYY-MM-DD")


def _parse_range(start: str, end: str) -> Tuple[datetime, datetime]:
    """
    We treat end as inclusive when input is YYYY-MM-DD:
      start >= start_dt
      ts   <  (end_date + 1 day)

    For ISO datetime input, we treat end as exclusive (best practice):
      ts < end_dt
    """
    start_dt, start_is_date = _parse_date_or_datetime(start)
    end_dt, end_is_date = _parse_date_or_datetime(end)

    if end_is_date:
        end_dt = end_dt + timedelta(days=1)

    if end_dt <= start_dt:
        raise HTTPException(status_code=400, detail="end must be greater than start")

    return start_dt, end_dt


# -----------------------------
# Tenant resolve (supports int or slug/name)
# -----------------------------
async def _resolve_tenant_id(session: AsyncSession, tenant_id_raw: Any) -> int:
    if tenant_id_raw is None:
        raise HTTPException(status_code=422, detail="tenant_id is required")

    s = str(tenant_id_raw).strip()
    if s.isdigit():
        return int(s)

    # Try resolve by slug/name (best-effort)
    # NOTE: if your table name/columns differ, adjust here.
    # Common: tenants(id, slug, name)
    try:
        res = await session.execute(
            text(
                """
                SELECT id
                FROM tenants
                WHERE slug = :v OR name = :v
                LIMIT 1
                """
            ),
            {"v": s},
        )
        row = res.first()
        if row and row[0] is not None:
            return int(row[0])
    except Exception:
        # If table "tenants" doesn't exist, fallback to strict int only
        pass

    raise HTTPException(
        status_code=422,
        detail=(
            f"tenant_id must be an integer tenant id (received: {s}). "
            "Jika kamu pakai slug (mis. 'default'), pastikan tabel tenants punya kolom slug/name."
        ),
    )


async def _assert_user_tenant_access(session: AsyncSession, user_id: int, tenant_id: int) -> None:
    """
    Fail-closed tenant authorization guard:
    user must be a member of tenant_memberships for requested tenant.
    """
    try:
        res = await session.execute(
            text(
                """
                SELECT 1
                FROM tenant_memberships
                WHERE user_id = :uid AND tenant_id = :tid
                LIMIT 1
                """
            ),
            {"uid": int(user_id), "tid": int(tenant_id)},
        )
        if res.first() is None:
            raise HTTPException(status_code=403, detail="Forbidden")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=403, detail="Forbidden")


async def _resolve_effective_tenant_id(
    session: AsyncSession,
    current_user: User,
    request: Optional[Request] = None,
    tenant_id_raw: Optional[str] = None,
) -> int:
    is_superuser = bool(getattr(current_user, "is_superuser", False))
    user_id = int(getattr(current_user, "id", 0) or 0)

    if tenant_id_raw is not None and str(tenant_id_raw).strip():
        tenant_id_int = await _resolve_tenant_id(session, tenant_id_raw)
        if not is_superuser:
            has_any_membership = (
                await session.execute(
                    text(
                        """
                        SELECT 1
                        FROM tenant_memberships
                        WHERE user_id = :uid
                        LIMIT 1
                        """
                    ),
                    {"uid": user_id},
                )
            ).first() is not None
            if has_any_membership:
                row = (
                    await session.execute(
                        text(
                            """
                            SELECT 1
                            FROM tenant_memberships
                            WHERE user_id = :uid AND tenant_id = :tid
                            LIMIT 1
                            """
                        ),
                        {"uid": user_id, "tid": int(tenant_id_int)},
                    )
                ).first()
                if row is None:
                    tenant_id_raw = None
                else:
                    return int(tenant_id_int)
            else:
                return int(tenant_id_int)
        else:
            return int(tenant_id_int)

    # Prefer active tenant (server-side resolver) so tenant switch is respected.
    if request is not None:
        try:
            active = await get_active_tenant(request=request, session=session, user=current_user)
            active_id = int(active.get("id"))
            if not is_superuser:
                await _assert_user_tenant_access(
                    session,
                    user_id=int(current_user.id),
                    tenant_id=active_id,
                )
            return active_id
        except HTTPException:
            pass
        except Exception:
            pass

    # Fallback deterministic membership when active tenant cannot be resolved.
    res = await session.execute(
        text(
            """
            SELECT tenant_id
            FROM tenant_memberships
            WHERE user_id = :uid
            ORDER BY id ASC
            LIMIT 1
            """
        ),
        {"uid": int(current_user.id)},
    )
    row = res.first()
    if row is None or row[0] is None:
        raise HTTPException(status_code=403, detail="Forbidden")
    return int(row[0])


def _enforce_recap_range_limit(start_dt: datetime, end_dt: datetime) -> None:
    diff_days = (end_dt - start_dt).days
    if diff_days > _MAX_RECAP_RANGE_DAYS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Date range too large ({diff_days} days). Maximum allowed: {_MAX_RECAP_RANGE_DAYS} days. "
                "Please narrow your date range."
            ),
        )


# -----------------------------
# Formatting helpers
# -----------------------------
def _normalize_actions(v: Any) -> List[str]:
    if v is None:
        return []

    if isinstance(v, list):
        return [str(x).strip() for x in v if str(x).strip()]

    s = str(v).strip()
    if not s:
        return []

    # Handle Postgres array text like "{block,alert}"
    if s.startswith("{") and s.endswith("}"):
        s = s[1:-1].strip()
        if not s:
            return []
        return [p.strip() for p in s.split(",") if p.strip()]

    # Fallback: split commas
    return [p.strip() for p in s.split(",") if p.strip()]


class RecapQueryPayload(BaseModel):
    tenant_id: Optional[str] = None
    start: str = Field(..., description="YYYY-MM-DD or ISO datetime")
    end: str = Field(..., description="YYYY-MM-DD or ISO datetime")
    client: Optional[str] = None
    status: Optional[str] = None
    severity: Optional[str] = None
    action: Optional[str] = None
    q: Optional[str] = None
    page: int = Field(1, ge=1)
    limit: int = Field(20, ge=1, le=200)


def _build_subject(row: Dict[str, Any]) -> str:
    kategori = (row.get("category") or row.get("category_raw") or "").strip().lower()
    ip = (row.get("ip") or "").strip()
    dest = (row.get("dest_ip_raw") or "").strip()
    target_host = (row.get("target_host") or "").strip()
    total = row.get("total_activity")
    country = (row.get("country") or "").strip()
    url = (row.get("url") or "").strip()

    if row.get("subject"):
        s = str(row["subject"]).strip()
        if s:
            return s

    if kategori == "remoting":
        return f"Terdeteksi Suspicious Remote Access dari IP {ip or '-'}{f' ke {dest}' if dest else ''}."
    if kategori == "web_attack" or kategori == "web attack":
        total_str = f" dengan total serangan {total}." if total is not None else "."
        country_str = f" ({country})" if country else ""
        return f"Sistem mendeteksi serangan pada {target_host or '-'} dari IP {ip or '-'}{country_str}{total_str}"
    if kategori == "malicious_url" or kategori == "malicious url":
        url_str = f" ke {url}" if url else ""
        return f"Terdeteksi Suspicious URL Access{url_str} dari IP {ip or '-'}."
    if kategori == "malware":
        th = f" pada {target_host}" if target_host else ""
        return f"Terdeteksi Suspicious File Execution{th} dari IP {ip or '-'}."

    if url:
        return f"Insiden kategori '{row.get('category') or 'other'}' terkait URL {url}."
    if target_host:
        return f"Insiden kategori '{row.get('category') or 'other'}' pada target {target_host}."
    if ip:
        return f"Insiden kategori '{row.get('category') or 'other'}' tercatat dari IP {ip}."
    return f"Insiden kategori '{row.get('category') or 'other'}' tercatat."


# -----------------------------
# Get tenant ticket prefix
# -----------------------------
async def _get_tenant_ticket_prefix(session: AsyncSession, tenant_id: int) -> str:
    """
    Get configurable ticket prefix for tenant. Falls back to 'K_T_' if not set.
    """
    try:
        res = await session.execute(
            text("SELECT ticket_prefix FROM tenants WHERE id = :tenant_id LIMIT 1"),
            {"tenant_id": tenant_id},
        )
        row = res.first()
        if row and row[0]:
            return str(row[0]).strip()
    except Exception:
        pass
    return "K_T_"


# -----------------------------
# Ticket code backfill (NO nested transaction)
# PERBAIKAN: Moved to separate endpoint to avoid side-effects in GET
# -----------------------------
async def _ensure_ticket_codes_for_year(
    session: AsyncSession, tenant_id: int, year: int, commit: bool = False
) -> int:
    """
    Fill missing ticket_year/ticket_seq/ticket_code for given tenant and year.

    Important: DO NOT use `async with session.begin()` here to avoid:
      sqlalchemy.exc.InvalidRequestError: A transaction is already begun on this Session.
    
    PERBAIKAN: Added commit parameter to control transaction behavior.
    When used in GET endpoint, commit=False (caller should manage transaction).
    """

    # Get tenant's custom prefix
    prefix = await _get_tenant_ticket_prefix(session, tenant_id)
    base_ts = "COALESCE(reported_at, created_at)"

    # 1) Set ticket_year if null (only for rows in this year)
    rs1 = await session.execute(
        text(
            f"""
            UPDATE report
            SET ticket_year = :year
            WHERE tenant_id = :tenant_id
              AND ticket_year IS NULL
              AND EXTRACT(YEAR FROM {base_ts})::int = :year
            """
        ),
        {"tenant_id": tenant_id, "year": year},
    )

    # 2) If some rows have seq but missing code, fill code with custom prefix
    rs2 = await session.execute(
        text(
            """
            UPDATE report
            SET ticket_code = :prefix || LPAD(ticket_seq::text, 5, '0')
            WHERE tenant_id = :tenant_id
              AND ticket_year = :year
              AND ticket_seq IS NOT NULL
              AND (ticket_code IS NULL OR ticket_code = '')
            """
        ),
        {"tenant_id": tenant_id, "year": year, "prefix": prefix},
    )

    # 3) Assign seq+code for rows missing seq (and/or year/code)
    #    We continue from current MAX(ticket_seq) for that year.
    rs3 = await session.execute(
        text(
            f"""
            WITH mx AS (
              SELECT COALESCE(MAX(ticket_seq), 0) AS m
              FROM report
              WHERE tenant_id = :tenant_id
                AND ticket_year = :year
            ),
            missing AS (
              SELECT r.id,
                     ROW_NUMBER() OVER (
                       ORDER BY {base_ts} ASC, r.id ASC
                     ) AS rn
              FROM report r
              WHERE r.tenant_id = :tenant_id
                AND EXTRACT(YEAR FROM {base_ts})::int = :year
                AND r.ticket_seq IS NULL
            )
            UPDATE report r
            SET ticket_year = :year,
                ticket_seq  = mx.m + missing.rn,
                ticket_code = :prefix || LPAD((mx.m + missing.rn)::text, 5, '0')
            FROM missing, mx
            WHERE r.id = missing.id
            """
        ),
        {"tenant_id": tenant_id, "year": year, "prefix": prefix},
    )

    affected = int(rs1.rowcount or 0) + int(rs2.rowcount or 0) + int(rs3.rowcount or 0)

    # Only commit if explicitly requested (avoid side-effect in read endpoints)
    if commit:
        await session.commit()

    return affected


async def _year_needs_ticket_backfill(session: AsyncSession, tenant_id: int, year: int) -> bool:
    base_ts = "COALESCE(reported_at, created_at)"
    res = await session.execute(
        text(
            f"""
            SELECT 1
            FROM report
            WHERE tenant_id = :tenant_id
              AND EXTRACT(YEAR FROM {base_ts})::int = :year
              AND (
                ticket_year IS NULL OR
                ticket_seq IS NULL OR
                ticket_code IS NULL OR
                ticket_code = ''
              )
            LIMIT 1
            """
        ),
        {"tenant_id": tenant_id, "year": year},
    )
    return res.first() is not None


def _backfill_recently_ran(tenant_id: int, year: int) -> bool:
    key = (int(tenant_id), int(year))
    last = _BACKFILL_LAST_RUN.get(key)
    if last is None:
        return False
    return (time.monotonic() - last) < _BACKFILL_COOLDOWN_SECONDS


def _mark_backfill_run(tenant_id: int, year: int) -> None:
    _BACKFILL_LAST_RUN[(int(tenant_id), int(year))] = time.monotonic()


# -----------------------------
# Shared WHERE builder
# -----------------------------
def _build_recap_where(
    tenant_id_int: int,
    start_dt: datetime,
    end_dt: datetime,
    base_ts: str,
    client: Optional[str],
    status: Optional[str],
    severity: Optional[str],
    q: Optional[str],
    action: Optional[str],
) -> Tuple[str, Dict[str, Any]]:
    # NOTE: We assume the main table is aliased as "r"
    where: List[str] = [
        "r.tenant_id = :tenant_id",
        f"{base_ts} >= :start_dt",
        f"{base_ts} < :end_dt",
    ]
    params: Dict[str, Any] = {
        "tenant_id": tenant_id_int,
        "start_dt": start_dt,
        "end_dt": end_dt,
    }

    if client and client.strip():
        # Masih filter ke r.client (legacy) atau mau filter ke t.name?
        # Sementara tetap ke r.client
        where.append("LOWER(r.client) = LOWER(:client)")
        params["client"] = client.strip()

    if status and status.strip():
        s = status.strip().lower()
        if s == "closed":
            where.append("(r.time_sent IS NOT NULL OR r.telegram_status = 'SENT')")
        elif s == "open":
            where.append("(r.time_sent IS NULL AND (r.telegram_status IS NULL OR r.telegram_status <> 'SENT'))")
        elif "progress" in s:
            where.append("(r.telegram_status = 'PENDING' OR r.rep_status::text = 'queued')")

    if severity and severity.strip():
        sev = severity.strip().lower()
        where.append("r.severity::text = :severity")
        params["severity"] = sev

    if action and action.strip():
        aa = f"%{action.strip()}%"
        params["action"] = aa
        where.append(
            "("
            "r.action_raw ILIKE :action OR "
            "r.action_primary::text ILIKE :action OR "
            "r.action_all::text ILIKE :action"
            ")"
        )

    if q and q.strip():
        qq = f"%{q.strip()}%"
        params["q"] = qq
        where.append(
            "("
            "r.ticket_code ILIKE :q OR "
            "r.id::text ILIKE :q OR "
            "r.ip ILIKE :q OR "
            "r.dest_ip_raw ILIKE :q OR "
            "r.target_host ILIKE :q OR "
            "r.url ILIKE :q OR "
            "r.country ILIKE :q OR "
            "r.category::text ILIKE :q OR "
            "r.action_raw ILIKE :q OR "
            "r.analysis ILIKE :q "
            ")"
        )

    where_sql = " AND ".join(where)
    return where_sql, params


# -----------------------------
# Main JSON recap endpoint
# -----------------------------
async def _recap_query_impl(
    *,
    tenant_id: Optional[str],
    start: str,
    end: str,
    client: Optional[str],
    status: Optional[str],
    severity: Optional[str],
    action: Optional[str],
    q: Optional[str],
    page: int,
    limit: int,
    session: AsyncSession,
    current_user: User,
    request: Optional[Request] = None,
):
    """
    Return:
    {
      rows: [...],
      summary: { total, critical, high, avg_response_seconds },
      page, limit, total_pages
    }
    """
    tenant_id_int = await _resolve_effective_tenant_id(
        session,
        current_user,
        request,
        tenant_id,
    )
    start_dt, end_dt = _parse_range(start, end)
    _enforce_recap_range_limit(start_dt, end_dt)
    offset = (page - 1) * limit

    # Backfill hanya saat memang dibutuhkan + cooldown agar tidak membebani tiap request.
    year_start = start_dt.year
    year_end_inclusive = (end_dt - timedelta(microseconds=1)).year
    years = list(range(year_start, year_end_inclusive + 1))
    touched_years: List[int] = []
    total_backfilled = 0

    async with _BACKFILL_LOCK:
        for y in years:
            if _backfill_recently_ran(tenant_id_int, y):
                continue
            if not await _year_needs_ticket_backfill(session, tenant_id_int, y):
                _mark_backfill_run(tenant_id_int, y)
                continue

            changed = await _ensure_ticket_codes_for_year(session, tenant_id_int, y, commit=False)
            if changed > 0:
                touched_years.append(y)
                total_backfilled += int(changed)
            _mark_backfill_run(tenant_id_int, y)

        if total_backfilled > 0:
            await session.commit()

    if total_backfilled > 0:
        logger.warning(
            "Ticket code backfill executed in GET recap endpoint for tenant %s years=%s rows=%s",
            tenant_id_int,
            ",".join(str(y) for y in touched_years),
            total_backfilled,
        )

    base_ts = "COALESCE(r.reported_at, r.created_at)"
    where_sql, params = _build_recap_where(
        tenant_id_int=tenant_id_int,
        start_dt=start_dt,
        end_dt=end_dt,
        base_ts=base_ts,
        client=client,
        status=status,
        severity=severity,
        q=q,
        action=action,
    )
    params.update({"limit": limit, "offset": offset})

    rows_sql = f"""
      SELECT
        r.id,
        r.ticket_code,
        r.created_at AS ticket_time,
        COALESCE(r.reported_at, r.created_at) AS start_alert_time,
        r.time_sent AS response_time,
        CASE
          WHEN r.time_sent IS NOT NULL THEN EXTRACT(EPOCH FROM (r.time_sent - COALESCE(r.reported_at, r.created_at)))::bigint
          ELSE NULL
        END AS response_duration_seconds,
        r.severity::text AS severity,
        r.action_all,
        r.action_primary::text AS action_primary,
        r.action_raw,
        r.category::text AS category,
        r.category_raw,
        r.ip,
        r.dest_ip_raw,
        r.target_host,
        r.total_activity,
        r.country,
        t.name AS client,
        r.url,
        r.username,
        r.telegram_status,
        r.rep_status::text AS rep_status,
        CASE
          WHEN (r.time_sent IS NOT NULL OR r.telegram_status = 'SENT') THEN 'Closed'
          ELSE 'Open'
        END AS status
      FROM report r
      LEFT JOIN tenants t ON r.tenant_id = t.id
      WHERE {where_sql}
      ORDER BY COALESCE(r.reported_at, r.created_at) DESC, r.id DESC
      LIMIT :limit OFFSET :offset
    """

    summary_sql = f"""
      SELECT
        COUNT(*)::int AS total,
        SUM(CASE WHEN r.severity::text = 'critical' THEN 1 ELSE 0 END)::int AS critical,
        SUM(CASE WHEN r.severity::text = 'high' THEN 1 ELSE 0 END)::int AS high,
        AVG(
          EXTRACT(EPOCH FROM (r.time_sent - COALESCE(r.reported_at, r.created_at)))
        ) FILTER (WHERE r.time_sent IS NOT NULL) AS avg_response_seconds
      FROM report r
      LEFT JOIN tenants t ON r.tenant_id = t.id
      WHERE {where_sql}
    """

    total_res = await session.execute(text(summary_sql), params)
    summ = dict(total_res.mappings().first() or {})
    total = int(summ.get("total") or 0)
    total_pages = max(1, (total + limit - 1) // limit)

    res = await session.execute(text(rows_sql), params)
    raw_rows = [dict(r) for r in res.mappings().all()]

    out_rows: List[Dict[str, Any]] = []
    for r in raw_rows:
        r["actions"] = _normalize_actions(
            r.get("action_all") or r.get("action_raw") or r.get("action_primary")
        )
        r["subject"] = _build_subject(r)
        out_rows.append(r)

    avg_val = summ.get("avg_response_seconds")
    if avg_val is None:
        avg_seconds: Optional[float] = None
    else:
        try:
            avg_seconds = float(avg_val)
        except Exception:  # pragma: no cover - extremely unlikely
            logger.exception("Failed to parse avg_response_seconds=%r", avg_val)
            avg_seconds = None

    return {
        "rows": out_rows,
        "summary": {
            "total": total,
            "critical": int(summ.get("critical") or 0),
            "high": int(summ.get("high") or 0),
            "avg_response_seconds": avg_seconds,
        },
        "page": page,
        "limit": limit,
        "total_pages": total_pages,
    }


@router.get("/recap")
async def get_recap_tickets(
    request: Request,
    tenant_id: Optional[str] = Query(None),
    start: str = Query(..., description="YYYY-MM-DD or ISO datetime"),
    end: str = Query(..., description="YYYY-MM-DD or ISO datetime"),
    client: Optional[str] = Query(None),
    status: Optional[str] = Query(None, description="Closed|Open|In Progress (optional)"),
    severity: Optional[str] = Query(None),
    action: Optional[str] = Query(None, description="Filter by action text (ILIKE)"),
    q: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=200),
    session: AsyncSession = Depends(get_async_session),
    current_user: User = Depends(get_current_user),
):
    _guard_reports_get_query_disabled()
    return await _recap_query_impl(
        tenant_id=tenant_id,
        start=start,
        end=end,
        client=client,
        status=status,
        severity=severity,
        action=action,
        q=q,
        page=page,
        limit=limit,
        session=session,
        current_user=current_user,
        request=request,
    )


@router.post("/recap/query")
async def post_recap_tickets_query(
    payload: RecapQueryPayload,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    current_user: User = Depends(get_current_user),
):
    return await _recap_query_impl(
        tenant_id=payload.tenant_id,
        start=payload.start,
        end=payload.end,
        client=payload.client,
        status=payload.status,
        severity=payload.severity,
        action=payload.action,
        q=payload.q,
        page=payload.page,
        limit=payload.limit,
        session=session,
        current_user=current_user,
        request=request,
    )


# -----------------------------
# Export endpoint (CSV / XLSX)
# -----------------------------
@router.get("/recap/export")
async def export_recap_tickets(
    request: Request,
    tenant_id: Optional[str] = Query(None),
    start: str = Query(..., description="YYYY-MM-DD or ISO datetime"),
    end: str = Query(..., description="YYYY-MM-DD or ISO datetime"),
    client: Optional[str] = Query(None),
    status: Optional[str] = Query(None, description="Closed|Open|In Progress (optional)"),
    severity: Optional[str] = Query(None),
    action: Optional[str] = Query(None, description="Filter by action text (ILIKE)"),
    q: Optional[str] = Query(None),
    format: str = Query("csv", alias="format"),
    session: AsyncSession = Depends(get_async_session),
    current_user: User = Depends(get_current_user),
):
    """
    Export recap tickets as CSV (default) or XLSX (requires openpyxl).

    NOTE: we don't paginate export; all rows within the range will be exported.
    Be careful when exporting very large ranges.
    """
    tenant_id_int = await _resolve_effective_tenant_id(
        session,
        current_user,
        request,
        tenant_id,
    )
    start_dt, end_dt = _parse_range(start, end)

    _enforce_recap_range_limit(start_dt, end_dt)

    # Ensure ticket codes are backfilled
    year_start = start_dt.year
    year_end_inclusive = (end_dt - timedelta(microseconds=1)).year
    for y in range(year_start, year_end_inclusive + 1):
        await _ensure_ticket_codes_for_year(session, tenant_id_int, y, commit=True)

    base_ts = "COALESCE(r.reported_at, r.created_at)"
    where_sql, params = _build_recap_where(
        tenant_id_int=tenant_id_int,
        start_dt=start_dt,
        end_dt=end_dt,
        base_ts=base_ts,
        client=client,
        status=status,
        severity=severity,
        q=q,
        action=action,
    )

    rows_sql = f"""
      SELECT
        r.id,
        r.ticket_code,
        r.created_at AS ticket_time,
        COALESCE(r.reported_at, r.created_at) AS start_alert_time,
        r.time_sent AS response_time,
        CASE
          WHEN r.time_sent IS NOT NULL THEN EXTRACT(EPOCH FROM (r.time_sent - COALESCE(r.reported_at, r.created_at)))::bigint
          ELSE NULL
        END AS response_duration_seconds,
        r.severity::text AS severity,
        r.action_all,
        r.action_primary::text AS action_primary,
        r.action_raw,
        r.category::text AS category,
        r.category_raw,
        r.ip,
        r.dest_ip_raw,
        r.target_host,
        r.total_activity,
        r.country,
        t.name AS client,
        r.url,
        r.username,
        r.telegram_status,
        r.rep_status::text AS rep_status,
        CASE
          WHEN (r.time_sent IS NOT NULL OR r.telegram_status = 'SENT') THEN 'Closed'
          ELSE 'Open'
        END AS status
      FROM report r
      LEFT JOIN tenants t ON r.tenant_id = t.id
      WHERE {where_sql}
      ORDER BY COALESCE(r.reported_at, r.created_at) DESC, r.id DESC
    """

    res = await session.execute(text(rows_sql), params)
    raw_rows = [dict(r) for r in res.mappings().all()]

    # Prepare rows for exporting (same fields as table)
    header = [
        "Ticket ID",
        "Ticket Time",
        "Subject",
        "Severity",
        "Actions",
        "Start Alert Time",
        "Response Time",
        "Status",
        "Source IP",
        "Country / Username",
        "Response Duration (seconds)",
    ]

    export_rows: List[List[str]] = []

    for r in raw_rows:
        ticket_id = r.get("ticket_code") or str(r.get("id") or "")
        ticket_time = (
            r.get("ticket_time").isoformat(sep=" ", timespec="seconds")
            if isinstance(r.get("ticket_time"), datetime)
            else str(r.get("ticket_time") or "")
        )
        start_alert_time = (
            r.get("start_alert_time").isoformat(sep=" ", timespec="seconds")
            if isinstance(r.get("start_alert_time"), datetime)
            else str(r.get("start_alert_time") or "")
        )
        response_time = (
            r.get("response_time").isoformat(sep=" ", timespec="seconds")
            if isinstance(r.get("response_time"), datetime)
            else str(r.get("response_time") or "")
        )

        # Derived fields like JSON endpoint
        subject = _build_subject(r)
        actions = _normalize_actions(
            r.get("action_all") or r.get("action_raw") or r.get("action_primary")
        )
        severity_txt = (r.get("severity") or "unknown").lower()
        status_txt = r.get("status") or (
            "Closed" if r.get("response_time") is not None else "Open"
        )

        ip = (r.get("ip") or "").strip()
        country = (r.get("country") or "").strip()
        username = (r.get("username") or "").strip()
        source_label = ip
        if username:
            source_label = f"{ip} ({username})" if ip else username
        elif country:
            source_label = f"{ip} ({country})" if ip else country

        duration_seconds_val = r.get("response_duration_seconds")
        duration_seconds = (
            str(int(duration_seconds_val))
            if duration_seconds_val is not None
            else ""
        )

        export_rows.append(
            [
                ticket_id,
                ticket_time,
                subject,
                severity_txt,
                ", ".join(actions),
                start_alert_time,
                response_time,
                status_txt,
                source_label,
                f"{country} / {username}".strip(" /"),
                duration_seconds,
            ]
        )

    fmt = (format or "csv").lower()
    filename_base = f"recap_{tenant_id_int}_{start}_{end}"

    if fmt == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(header)
        writer.writerows(export_rows)
        buf.seek(0)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="{filename_base}.csv"'
            },
        )

    if fmt in {"xlsx", "xls"}:
        try:
            from openpyxl import Workbook  # type: ignore
        except Exception:
            raise HTTPException(
                status_code=500,
                detail="Format XLSX membutuhkan library 'openpyxl'. Install dengan: pip install openpyxl",
            )

        from io import BytesIO

        wb = Workbook()
        ws = wb.active
        ws.title = "Recap Tickets"
        ws.append(header)
        for row in export_rows:
            ws.append(row)

        stream = BytesIO()
        wb.save(stream)
        stream.seek(0)

        return StreamingResponse(
            stream,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f'attachment; filename="{filename_base}.xlsx"'
            },
        )

    raise HTTPException(status_code=400, detail=f"Unsupported export format: {format!r}")


# -----------------------------
# Send recap placeholder
# -----------------------------
@router.post("/recap/send")
async def send_recap_placeholder():
    # Masih placeholder supaya jelas di API bahwa fitur ini belum ada,
    # tapi endpoint tetap terdokumentasi.
    raise HTTPException(status_code=501, detail="Send recap belum diimplementasikan.")
