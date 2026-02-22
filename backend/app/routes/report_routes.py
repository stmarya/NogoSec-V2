# backend/app/routes/report_routes.py


import uuid
import json
import os
import logging
from datetime import datetime, date, timedelta
from typing import Optional, Dict, Any, List, Tuple

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import (
    select,
    func,
    and_,
    or_,
    desc,
    asc,
    text,
    case,
    literal,
    cast,
    String,
)
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from app.database import get_db
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant, get_writable_tenant_for_report  # tetap dipakai untuk POST & tenant-scope
from app.models.user import User

# Pastikan schema tenants terdaftar pada Base.metadata
from app.tenant import Tenant, TenantMembership  # noqa

from app.models_report import (
    Report,
    ReportIndicator,
    IndicatorReputation,
    NotificationOutbox,
    ReportCategory,
    SeverityLevel,
    ActionKind,
    JobStatus,
)

# Tolerant model imports (untuk analytics aset)
Asset = None
AssetCVE = None
CVEData = None
try:
    from app.models.asset import Asset as _Asset  # type: ignore
    from app.models.asset_cve import AssetCVE as _AssetCVE  # type: ignore
    from app.models import CVEData as _CVEData  # type: ignore
    Asset, AssetCVE, CVEData = _Asset, _AssetCVE, _CVEData
except Exception:
    try:
        from app.models import Asset as _Asset, AssetCVE as _AssetCVE, CVEData as _CVEData  # type: ignore
        Asset, AssetCVE, CVEData = _Asset, _AssetCVE, _CVEData
    except Exception:
        pass

router = APIRouter(prefix="/reports", tags=["reports"])
logger = logging.getLogger(__name__)
_DISABLE_QUERY_GET_REPORTS = str(os.getenv("REPORTS_DISABLE_QUERY_GET", "true")).strip().lower() in {
    "1",
    "true",
    "yes",
    "on",
}


def _guard_reports_get_query_disabled(target_post_path: str) -> None:
    if _DISABLE_QUERY_GET_REPORTS:
        raise HTTPException(
            status_code=410,
            detail=f"This GET endpoint is disabled. Use POST {target_post_path}.",
        )

# =========================
# Helpers & Schemas
# =========================

def col(model, name: str):
    return getattr(model, name, None) if model is not None else None


class ReportCreate(BaseModel):
    reported_at: Optional[datetime] = Field(None, alias="reportDate")
    client: Optional[str] = None

    reporter_name: Optional[str] = None
    category_raw: Optional[str] = Field(None, alias="category")

    ip: Optional[str] = None
    dest_ip_raw: Optional[str] = Field(None, alias="destination_ip")
    url: Optional[str] = None
    hash_file: Optional[str] = Field(None, alias="hashFile")
    file_name: Optional[str] = Field(None, alias="fileName")
    malware_name: Optional[str] = Field(None, alias="malwareName")
    target_host: Optional[str] = Field(None, alias="targetHost")
    url_request_raw: Optional[str] = Field(None, alias="urlRequest")

    status_raw: Optional[str] = Field(None, alias="status")
    provider: Optional[str] = None
    country: Optional[str] = None

    action_raw: Optional[str] = Field(None, alias="action")
    severity_raw: Optional[str] = Field(None, alias="severity")

    total_activity: Optional[int] = Field(None, alias="total_activity")
    totalAktivitas: Optional[int] = None

    comment: Optional[str] = None
    analysis: Optional[str] = None
    evidence: Optional[str] = None
    username: Optional[str] = None
    log_details: Optional[str] = Field(None, alias="logDetails")

    model_config = ConfigDict(populate_by_name=True, extra="ignore")


class ReportRead(BaseModel):
    id: str
    reported_at: Optional[datetime]
    client: str
    category: str
    severity: Optional[str]
    action: Optional[str]
    rep_status: str


class ReportsAggregateQuery(BaseModel):
    start: Optional[date] = None
    end: Optional[date] = None
    tenant_id: Optional[str] = None
    group_by: str = Field("category", pattern="^(category|count)$")


ALLOWED_CATEGORIES = {"web attack", "malware", "malicious url", "remoting"}

def norm_category(cat_raw: Optional[str]) -> ReportCategory:
    c = (cat_raw or "").strip().lower().replace(" ", "_")
    return (
        ReportCategory(c)
        if c in {"web_attack", "malware", "malicious_url", "remoting"}
        else ReportCategory.other
    )


def is_invalid_value(value: Optional[str]) -> bool:
    if not value:
        return True
    v = str(value).strip().lower()
    return v in {"error", "unknown", "not found"}


def normalize_severity(severity_raw: Optional[str]) -> str:
    if not severity_raw:
        return "unknown"
    s = severity_raw.strip().lower()
    mapping = {"critical": "critical", "high": "high", "medium": "medium", "low": "low", "unknown": "unknown"}
    return mapping.get(s, "unknown")


def normalize_action(action_raw: Optional[str]) -> tuple[str, Optional[str]]:
    if not action_raw:
        return ("other", None)
    s = action_raw.strip().lower()
    mapping = {
        "blocked": "blocked",
        "allowed": "allowed",
        "quarantined": "quarantined",
        "notified": "notified",
        "other": "other",
    }
    primary = mapping.get(s, "other")
    return (primary, s if primary != s else None)


def server_side_validation_for_notify(payload: ReportCreate) -> bool:
    if (payload.category_raw or "").strip().lower() not in ALLOWED_CATEGORIES:
        return False
    if is_invalid_value(payload.status_raw):
        return False
    if is_invalid_value(payload.country):
        return False
    if is_invalid_value(payload.severity_raw):
        return False
    if is_invalid_value(payload.ip):
        return False
    return True


def apply_time_range(filters: list, start: Optional[date], end: Optional[date], col_, include_deleted: bool = False):
    """
    Terapkan filter waktu. Mendukung:
      - hanya start
      - hanya end
      - start & end (end eksklusif: < end+1 hari)
    
    PERBAIKAN: Otomatis exclude soft-deleted records kecuali include_deleted=True
    """
    if col_ is None:
        return
    
    # Always filter out soft-deleted records unless explicitly requested
    if not include_deleted:
        filters.append(Report.deleted_at.is_(None))

    if start and end:
        start_dt = datetime.combine(start, datetime.min.time()) if isinstance(start, date) and not isinstance(start, datetime) else start
        end_exc = (datetime.combine(end, datetime.min.time()) + timedelta(days=1)) if isinstance(end, date) and not isinstance(end, datetime) else (end + timedelta(days=1))
        filters.append(and_(col_ >= start_dt, col_ < end_exc))
        return

    if start and not end:
        start_dt = datetime.combine(start, datetime.min.time()) if isinstance(start, date) and not isinstance(start, datetime) else start
        filters.append(col_ >= start_dt)
        return

    if end and not start:
        end_exc = (datetime.combine(end, datetime.min.time()) + timedelta(days=1)) if isinstance(end, date) and not isinstance(end, datetime) else (end + timedelta(days=1))
        filters.append(col_ < end_exc)
        return


# -------- Scope resolver --------
async def is_user_any_tenant_member(db: AsyncSession, user_id: int) -> bool:
    q = select(func.count()).select_from(TenantMembership).where(TenantMembership.user_id == user_id)
    return (await db.execute(q)).scalar_one() > 0


async def resolve_report_scope(
    db: AsyncSession, current_user: User
) -> Tuple[str, Optional[int]]:
    """
    Return:
      ('global', None)  -> superuser ATAU user tanpa membership tenant (analyst internal)
      ('tenant', tenant_id?) -> user yang punya membership. Tenant_id diambil dari header saat dipakai.
    """
    user_id = getattr(current_user, "id", None)
    if not isinstance(user_id, int):
        # Gagal resolve user → jangan paksa tenant-scope
        return ("global", None)

    try:
        member = await is_user_any_tenant_member(db, user_id)
    except Exception:
        # Fallback aman: JANGAN paksa scope tenant (menghindari 404 massal)
        return ("global", None)

    # Tenant isolation first: as long as user has memberships, scope is tenant-aware.
    # This includes superuser accounts that also operate as tenant members.
    return ("tenant", None) if member else ("global", None)


async def _resolve_scope_tenant_id(
    request: Request,
    db: AsyncSession,
    current_user: User,
) -> int:
    try:
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        tenant_id_val = int(tenant.get("id"))
        if tenant_id_val > 0:
            return tenant_id_val
    except Exception:
        pass

    user_id = int(getattr(current_user, "id", 0) or 0)
    if user_id <= 0:
        raise HTTPException(status_code=403, detail="Forbidden")

    res = await db.execute(
        text(
            """
            SELECT tenant_id
            FROM tenant_memberships
            WHERE user_id = :uid
            ORDER BY id ASC
            LIMIT 1
            """
        ),
        {"uid": user_id},
    )
    row = res.first()
    if row is None or row[0] is None:
        raise HTTPException(status_code=403, detail="Forbidden")
    return int(row[0])


async def _resolve_requested_tenant_for_user(
    db: AsyncSession,
    current_user: User,
    tenant_id_raw: Optional[str],
) -> Optional[int]:
    if tenant_id_raw is None or str(tenant_id_raw).strip() == "":
        return None

    tid = await _resolve_tenant_id(db, tenant_id_raw)
    if tid is None:
        return None

    if bool(getattr(current_user, "is_superuser", False)):
        return int(tid)

    user_id = int(getattr(current_user, "id", 0) or 0)
    if user_id <= 0:
        raise HTTPException(status_code=403, detail="Forbidden")

    has_any_membership = await is_user_any_tenant_member(db, user_id)
    if not has_any_membership:
        return int(tid)

    row = (
        await db.execute(
            text(
                """
                SELECT 1
                FROM tenant_memberships
                WHERE user_id = :uid AND tenant_id = :tid
                LIMIT 1
                """
            ),
            {"uid": user_id, "tid": int(tid)},
        )
    ).first()
    if not row:
        # Stale/invalid tenant selection from client for tenant users:
        # fallback to active tenant scope instead of hard-failing the whole reports page.
        return None

    return int(tid)


# -----------------------------
# Tenant resolve helper (copied from recap routes to avoid circular imports)
# -----------------------------
async def _resolve_tenant_id(session: AsyncSession, tenant_id_raw: Any) -> Optional[int]:
    if not tenant_id_raw:
        return None

    s = str(tenant_id_raw).strip()
    if s.isdigit():
        return int(s)

    # Try resolve by slug/name
    try:
        res = await session.execute(
            text("SELECT id FROM tenants WHERE slug = :v OR name = :v LIMIT 1"),
            {"v": s},
        )
        row = res.first()
        if row and row[0] is not None:
            return int(row[0])
    except Exception:
        pass
    return None


# ---------- Audit trail logger ----------
async def log_audit(
    db: AsyncSession,
    user_id: Optional[int],
    tenant_id: Optional[int],
    action: str,
    resource_type: str,
    resource_id: Optional[uuid.UUID],
    metadata: Optional[Dict[str, Any]] = None,
):
    """
    Log write operations to audit_log table.
    Actions: create, update, delete, bulk_action, rerun, resend
    """
    try:
        meta_json = json.dumps(jsonable_encoder(metadata or {}), ensure_ascii=False)
        await db.execute(
            text(
                """
                INSERT INTO audit_log 
                    (user_id, tenant_id, action, resource_type, resource_id, metadata, created_at)
                VALUES 
                    (:user_id, :tenant_id, :action, :resource_type, :resource_id, 
                     CAST(:metadata AS jsonb), now())
                """
            ),
            {
                "user_id": user_id,
                "tenant_id": tenant_id,
                "action": action,
                "resource_type": resource_type,
                "resource_id": str(resource_id) if resource_id else None,
                "metadata": meta_json,
            },
        )
    except Exception as e:
        # Don't fail request if audit log fails, just log error
        import logging
        logging.getLogger(__name__).error(f"Failed to write audit log: {e}")


# ---------- Outbox enqueue helper ----------
async def enqueue_outbox_for_report(
    db: AsyncSession, report_id: uuid.UUID, report_payload_by_alias: Dict[str, Any]
):
    payload_enc = jsonable_encoder(report_payload_by_alias or {})
    payload_json = json.dumps(payload_enc, ensure_ascii=False)
    res = await db.execute(
        text(
            """
            INSERT INTO notification_outbox
                (report_id, channel, status, requested_at,
                 event_type, aggregate_type, aggregate_id, dedupe_key,
                 payload, attempts, created_at, updated_at)
            VALUES
                (:report_id, 'telegram', 'queued', now(),
                 'report.created', 'report', :aggregate_id, :dedupe_key,
                 CAST(:payload AS jsonb), 0, now(), now())
            ON CONFLICT (dedupe_key) DO NOTHING
            RETURNING id
            """
        ),
        {
            "report_id": str(report_id),
            "aggregate_id": str(report_id),
            "dedupe_key": f"notif:report:{report_id}",
            "payload": payload_json,
        },
    )
    
    
    # Get the inserted ID
    row = res.fetchone()
    # No Redis push needed for polling worker


# =========================
# WRITE (tenant-scoped)
# =========================

@router.post("", response_model=ReportRead)
async def create_report(
    payload: ReportCreate,
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_writable_tenant_for_report),
    current_user: User = Depends(get_current_user),
):
    # client dari tenant - PERBAIKAN: hanya inject jika belum ada
    t_slug = (tenant.get("slug") if isinstance(tenant, dict) else None) or ""
    t_name = (tenant.get("name") if isinstance(tenant, dict) else None) or ""
    client_fallback = t_slug or t_name or "default"
    
    # Hanya gunakan fallback jika payload.client kosong
    client_value = payload.client if payload.client and payload.client.strip() else client_fallback

    cat = norm_category(payload.category_raw)
    sev = normalize_severity(payload.severity_raw)
    act_primary, act_all = normalize_action(payload.action_raw)

    indicator_key = payload.ip or payload.hash_file or payload.url or ""
    rep_date = (payload.reported_at or datetime.utcnow()).date().isoformat()
    dedupe_key = f"{client_value}|{cat.value}|{indicator_key}|{rep_date}"

    r = Report(
        id=uuid.uuid4(),
        reported_at=payload.reported_at,
        reporter_name=payload.reporter_name,
        client=client_value,
        category=cat,
        category_raw=payload.category_raw,
        ip=payload.ip,
        dest_ip_raw=payload.dest_ip_raw,
        url=payload.url,
        hash_file=payload.hash_file,
        file_name=payload.file_name,
        malware_name=payload.malware_name,
        target_host=payload.target_host,
        url_request_raw=payload.url_request_raw,
        status_raw=payload.status_raw,
        provider=payload.provider,
        country=payload.country,
        action_raw=payload.action_raw,
        action_primary=ActionKind(act_primary) if act_primary in ActionKind._value2member_map_ else None,
        action_all=act_all or None,
        severity_raw=payload.severity_raw,
        severity=SeverityLevel(sev) if sev in SeverityLevel._value2member_map_ else None,
        total_activity=(payload.total_activity or payload.totalAktivitas),
        comment=payload.comment,
        analysis=payload.analysis,
        evidence=payload.evidence,
        username=payload.username,
        log_details=payload.log_details,
        rep_status=JobStatus.queued,
        dedupe_key=dedupe_key,
        tenant_id=tenant["id"],
    )
    db.add(r)
    await db.flush()

    # Insert indicators (Raw SQL to avoid asyncpg DatatypeMismatchError)
    from app.services.normalize import split_indicators  # local import
    
    indicators_to_insert = []
    for kind, value, role in split_indicators(
        ip=payload.ip,
        dest_ip_raw=payload.dest_ip_raw,
        url=payload.url,
        url_request_raw=payload.url_request_raw,
        hash_file=payload.hash_file,
    ):
        indicators_to_insert.append({
            "id": uuid.uuid4(),
            "rid": r.id,
            "kind": kind,
            "val": value,
            "role": role
        })

    if indicators_to_insert:
        await db.execute(
            text("""
                INSERT INTO report_indicator (id, report_id, kind, value, role)
                VALUES (:id, :rid, :kind, :val, :role)
            """),
            indicators_to_insert
        )

    # Build payload by alias (JSON-safe)
    try:
        payload_raw = payload.model_dump(by_alias=True, mode="json")  # pydantic v2

    except AttributeError:
        payload_raw = payload.dict(by_alias=True)
    payload_dict = jsonable_encoder(payload_raw)

    await enqueue_outbox_for_report(db, r.id, payload_dict)
    
    # Log audit trail
    user_id = getattr(current_user, "id", None)
    await log_audit(
        db=db,
        user_id=user_id,
        tenant_id=tenant["id"],
        action="create",
        resource_type="report",
        resource_id=r.id,
        metadata={
            "category": cat.value,
            "severity": sev,
            "client": client_value,
        },
    )

    try:
        await db.commit()
    except IntegrityError as e:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail={
                "error": "duplicate_report",
                "message": "Report dengan kombinasi indikator & tanggal yang sama sudah ada.",
                "dedupe_key": dedupe_key,
            },
        ) from e

    return ReportRead(
        id=str(r.id),
        reported_at=r.reported_at,
        client=r.client,
        category=r.category.value,
        severity=(r.severity.value if r.severity else None),
        action=(r.action_primary.value if r.action_primary else None),
        rep_status=r.rep_status.value,
    )


# =========================
# READ (GLOBAL / TENANT)
# =========================

def _enum_key(col_, default: str):
    """Key aggregator aman untuk ENUM → text lower + COALESCE."""
    return func.coalesce(func.lower(cast(col_, String)), literal(default))


@router.get("/kpis")
async def kpis(
    request: Request,
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    tenant_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _guard_reports_get_query_disabled("/api/reports/kpis/query")
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, start, end, Report.reported_at)

    if scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)
    elif tenant_id:
        # Global scope but filtering by specific tenant
        tid = await _resolve_tenant_id(db, tenant_id)
        if tid:
            filters.append(Report.tenant_id == tid)

    # total
    total = int((await db.execute(select(func.count()).select_from(Report).where(*filters))).scalar_one() or 0)

    # action
    q_act = select(Report.action_primary, func.count()).where(*filters).group_by(Report.action_primary)
    action = {(k.value if k else "other"): v for k, v in (await db.execute(q_act)).all()}

    # severity
    q_sev = select(Report.severity, func.count()).where(*filters).group_by(Report.severity)
    severity = {(k.value if k else "unknown"): v for k, v in (await db.execute(q_sev)).all()}

    # top reporters
    q_rep = (
        select(Report.reporter_name, func.count())
        .where(*filters)
        .group_by(Report.reporter_name)
        .order_by(func.count().desc())
        .limit(10)
    )
    reporters = [{"name": n or "Unknown", "count": c} for n, c in (await db.execute(q_rep)).all()]

    return {"total": total, "action": action, "severity": severity, "reporters": reporters}


@router.get("/severity-dist")
async def severity_dist(
    request: Request,
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    tenant_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _guard_reports_get_query_disabled("/api/reports/severity-dist/query")
    """
    FIX: gunakan kolom ternormalisasi 'severity' (ENUM) bukan severity_raw.
    """
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, start, end, Report.reported_at)

    if scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)
    elif tenant_id:
        tid = await _resolve_tenant_id(db, tenant_id)
        if tid:
            filters.append(Report.tenant_id == tid)

    key = _enum_key(Report.severity, "unknown")
    rows = (
        await db.execute(
            select(key, func.count())
            .select_from(Report)
            .where(*filters)
            .group_by(key)
        )
    ).all()
    data = [{"name": (k or "unknown").upper(), "value": int(c or 0)} for (k, c) in rows]
    return {"data": data}


@router.get("/actions-dist")
async def actions_dist(
    request: Request,
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    tenant_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _guard_reports_get_query_disabled("/api/reports/actions-dist/query")
    """
    FIX: gunakan kolom ternormalisasi 'action_primary' (ENUM) bukan action_raw.
    """
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, start, end, Report.reported_at)

    if scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)
    elif tenant_id:
        tid = await _resolve_tenant_id(db, tenant_id)
        if tid:
            filters.append(Report.tenant_id == tid)

    key = _enum_key(Report.action_primary, "other")
    rows = (
        await db.execute(
            select(key, func.count())
            .select_from(Report)
            .where(*filters)
            .group_by(key)
        )
    ).all()
    data = [{"name": (k or "other").upper(), "value": int(c or 0)} for (k, c) in rows]
    return {"data": data}


@router.get("/trend")
async def trend(
    request: Request,
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    group_by: str = Query("category", pattern="^(category|count)$"),
    tenant_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    _guard_reports_get_query_disabled("/api/reports/trend/query")
    """
    Kalau group_by=category → kembalikan pivot harian: [{ date, malware, web_attack, ... }]
    Kalau group_by=count    → [{ date, count }]
    """
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, start, end, Report.reported_at)

    if scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)
    elif tenant_id:
        tid = await _resolve_tenant_id(db, tenant_id)
        if tid:
            filters.append(Report.tenant_id == tid)

    day = func.date_trunc("day", Report.reported_at).label("d")

    if group_by == "count":
        rows = (await db.execute(select(day, func.count()).where(*filters).group_by(day).order_by(day))).all()
        return {"data": [{"date": d.date().isoformat(), "count": int(c or 0)} for (d, c) in rows]}

    # category → gunakan enum category (normalized) agar konsisten
    key_cat = _enum_key(Report.category, "other")
    rows = (
        await db.execute(
            select(day, key_cat, func.count())
            .where(*filters)
            .group_by(day, key_cat)
            .order_by(day.asc())
        )
    ).all()

    # pivot by day
    by_day: Dict[str, Dict[str, Any]] = {}
    for (d, c, n) in rows:
        key = d.date().isoformat()
        obj = by_day.setdefault(key, {"date": key})
        obj[str(c).lower()] = int(n or 0)

    data = [by_day[k] for k in sorted(by_day.keys())]
    return {"data": data}


@router.post("/kpis/query")
async def kpis_query(
    payload: ReportsAggregateQuery,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, payload.start, payload.end, Report.reported_at)

    requested_tid = await _resolve_requested_tenant_for_user(db, current_user, payload.tenant_id)
    if requested_tid is not None:
        filters.append(Report.tenant_id == requested_tid)
    elif scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)

    total = int((await db.execute(select(func.count()).select_from(Report).where(*filters))).scalar_one() or 0)

    q_act = select(Report.action_primary, func.count()).where(*filters).group_by(Report.action_primary)
    action = {(k.value if k else "other"): v for k, v in (await db.execute(q_act)).all()}

    q_sev = select(Report.severity, func.count()).where(*filters).group_by(Report.severity)
    severity = {(k.value if k else "unknown"): v for k, v in (await db.execute(q_sev)).all()}

    q_rep = (
        select(Report.reporter_name, func.count())
        .where(*filters)
        .group_by(Report.reporter_name)
        .order_by(func.count().desc())
        .limit(10)
    )
    reporters = [{"name": n or "Unknown", "count": c} for n, c in (await db.execute(q_rep)).all()]

    return {"total": total, "action": action, "severity": severity, "reporters": reporters}


@router.post("/severity-dist/query")
async def severity_dist_query(
    payload: ReportsAggregateQuery,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, payload.start, payload.end, Report.reported_at)

    requested_tid = await _resolve_requested_tenant_for_user(db, current_user, payload.tenant_id)
    if requested_tid is not None:
        filters.append(Report.tenant_id == requested_tid)
    elif scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)

    key = _enum_key(Report.severity, "unknown")
    rows = (
        await db.execute(
            select(key, func.count())
            .select_from(Report)
            .where(*filters)
            .group_by(key)
        )
    ).all()
    data = [{"name": (k or "unknown").upper(), "value": int(c or 0)} for (k, c) in rows]
    return {"data": data}


@router.post("/actions-dist/query")
async def actions_dist_query(
    payload: ReportsAggregateQuery,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, payload.start, payload.end, Report.reported_at)

    requested_tid = await _resolve_requested_tenant_for_user(db, current_user, payload.tenant_id)
    if requested_tid is not None:
        filters.append(Report.tenant_id == requested_tid)
    elif scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)

    key = _enum_key(Report.action_primary, "other")
    rows = (
        await db.execute(
            select(key, func.count())
            .select_from(Report)
            .where(*filters)
            .group_by(key)
        )
    ).all()
    data = [{"name": (k or "other").upper(), "value": int(c or 0)} for (k, c) in rows]
    return {"data": data}


@router.post("/trend/query")
async def trend_query(
    payload: ReportsAggregateQuery,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, payload.start, payload.end, Report.reported_at)

    requested_tid = await _resolve_requested_tenant_for_user(db, current_user, payload.tenant_id)
    if requested_tid is not None:
        filters.append(Report.tenant_id == requested_tid)
    elif scope == "tenant":
        tenant_id_val = await _resolve_scope_tenant_id(request, db, current_user)
        filters.append(Report.tenant_id == tenant_id_val)

    day = func.date_trunc("day", Report.reported_at).label("d")

    if payload.group_by == "count":
        rows = (await db.execute(select(day, func.count()).where(*filters).group_by(day).order_by(day))).all()
        return {"data": [{"date": d.date().isoformat(), "count": int(c or 0)} for (d, c) in rows]}

    key_cat = _enum_key(Report.category, "other")
    rows = (
        await db.execute(
            select(day, key_cat, func.count())
            .where(*filters)
            .group_by(day, key_cat)
            .order_by(day.asc())
        )
    ).all()

    by_day: Dict[str, Dict[str, Any]] = {}
    for (d, c, n) in rows:
        key = d.date().isoformat()
        obj = by_day.setdefault(key, {"date": key})
        obj[str(c).lower()] = int(n or 0)

    data = [by_day[k] for k in sorted(by_day.keys())]
    return {"data": data}


def _parse_sort(sort: str):
    if not sort:
        return desc(Report.reported_at)
    s = str(sort).strip()
    direction = desc if s.startswith("-") else asc
    key = s[1:] if s.startswith("-") else s
    mapping = {
        "reportDate": Report.reported_at,
        "reported_at": Report.reported_at,
        "severity": Report.severity,           # gunakan enum normalized
        "action": Report.action_primary,       # gunakan enum normalized
        "client": Report.client,
        "category": Report.category,           # gunakan enum normalized
    }
    col_ = mapping.get(key, Report.reported_at)
    return direction(col_)


@router.get("/list")
async def list_reports_new(
    request: Request,
    page: int = Query(1, ge=1),
    size: int = Query(20, ge=1, le=200),
    sort: str = Query("-reportDate"),
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    tenant_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Versi yang dipakai FE baru (global-aware).
    """
    scope, _ = await resolve_report_scope(db, current_user)
    filters: List[Any] = []
    apply_time_range(filters, start, end, Report.reported_at)

    if scope == "tenant":
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        filters.append(Report.tenant_id == tenant["id"])
    elif tenant_id:
        tid = await _resolve_tenant_id(db, tenant_id)
        if tid:
            filters.append(Report.tenant_id == tid)

    order_by = _parse_sort(sort)

    q_base = select(Report).where(*filters)
    total = int((await db.execute(select(func.count()).select_from(q_base.subquery()))).scalar_one() or 0)

    rows = (await db.execute(q_base.order_by(order_by).offset((page - 1) * size).limit(size))).scalars().all()
    items = [
        {
            "id": str(r.id),
            "client": r.client,
            "category": r.category.value if r.category else (r.category_raw or "other"),
            "reported_at": r.reported_at,
            "severity": (r.severity.value if r.severity else (r.severity_raw or None)),
            "action": (r.action_primary.value if r.action_primary else (r.action_raw or None)),
            "rep_status": r.rep_status.value if r.rep_status else "queued",
        }
        for r in rows
    ]
    return {"items": items, "total": total, "page": page, "size": size}


# ---------- COMPAT: endpoint lama yang tetap tenant-scoped ----------

@router.get("/summary")
async def summary_compat(
    start: Optional[date] = Query(None),
    end: Optional[date] = Query(None),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    qf = [Report.tenant_id == tenant["id"]]
    apply_time_range(qf, start, end, Report.reported_at)

    q_total = select(func.count(Report.id)).where(*qf)
    total = (await db.execute(q_total)).scalar_one()

    q_act = select(Report.action_primary, func.count()).where(*qf).group_by(Report.action_primary)
    action = {(k.value if k else "other"): v for k, v in (await db.execute(q_act)).all()}

    q_sev = select(Report.severity, func.count()).where(*qf).group_by(Report.severity)
    severity = {(k.value if k else "unknown"): v for k, v in (await db.execute(q_sev)).all()}

    q_rep = (
        select(Report.reporter_name, func.count())
        .where(*qf)
        .group_by(Report.reporter_name)
        .order_by(func.count().desc())
        .limit(10)
    )
    reporters = [{"name": n or "Unknown", "count": c} for n, c in (await db.execute(q_rep)).all()]

    return {"total": total, "action": action, "severity": severity, "reporters": reporters}


@router.get("/")
async def list_reports_compat(
    page: int = 1,
    size: int = 20,
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    q = (
        select(Report)
        .where(Report.tenant_id == tenant["id"])
        .order_by(desc(Report.reported_at).nullslast())
        .offset((page - 1) * size)
        .limit(size)
    )
    rows = (await db.execute(q)).scalars().all()
    return [
        {
            "id": str(r.id),
            "client": r.client,
            "category": r.category.value if r.category else "other",
            "reported_at": r.reported_at,
            "severity": r.severity.value if r.severity else None,
            "action": r.action_primary.value if r.action_primary else None,
            "rep_status": r.rep_status.value if r.rep_status else "queued",
        }
        for r in rows
    ]


# ===== GET detail (GLOBAL/TENANT aware) =====
@router.get("/{report_id:uuid}")
async def get_report_detail(
    report_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    r = await db.get(Report, report_id)
    if not r:
        raise HTTPException(404, "Not found")

    scope, _ = await resolve_report_scope(db, current_user)
    if scope == "tenant":
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        if r.tenant_id != tenant["id"]:
            raise HTTPException(404, "Not found")

    rows = (
        await db.execute(
            select(ReportIndicator.kind, ReportIndicator.value, ReportIndicator.role).where(
                ReportIndicator.report_id == report_id
            )
        )
    ).all()

    return {
        "id": str(r.id),
        "reported_at": r.reported_at,
        "reporter_name": r.reporter_name,
        "client": r.client,
        "category": r.category.value if r.category else "other",
        "category_raw": r.category_raw,
        "status": r.status_raw,
        "action": (r.action_primary.value if r.action_primary else None),
        "action_raw": r.action_raw,
        "severity": (r.severity.value if r.severity else None),
        "severity_raw": r.severity_raw,
        "provider": r.provider,
        "country": r.country,
        "ip": r.ip,
        "dest_ip_raw": r.dest_ip_raw,
        "url": r.url,
        "hash_file": r.hash_file,
        "file_name": r.file_name,
        "malware_name": r.malware_name,
        "target_host": r.target_host,
        "url_request_raw": r.url_request_raw,
        "total_activity": r.total_activity,
        "comment": r.comment,
        "analysis": r.analysis,
        "evidence": r.evidence,
        "username": r.username,
        "log_details": r.log_details,
        "rep_status": r.rep_status.value if r.rep_status else None,
        "rep_updated_at": r.rep_updated_at,
        "indicators": [{"kind": k, "value": v, "role": role} for (k, v, role) in rows],
    }


# ===== GET reputations (GLOBAL/TENANT aware, read-only) =====
@router.get("/{report_id:uuid}/reputation")
async def get_report_reputation(
    report_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    r = await db.get(Report, report_id)
    if not r:
        raise HTTPException(404, "Not found")

    scope, _ = await resolve_report_scope(db, current_user)
    if scope == "tenant":
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        if r.tenant_id != tenant["id"]:
            raise HTTPException(404, "Not found")

    rows = (
        await db.execute(
            select(
                IndicatorReputation.id,
                ReportIndicator.kind,
                ReportIndicator.value,
                IndicatorReputation.source,
                IndicatorReputation.label,
                IndicatorReputation.score,
                IndicatorReputation.data,
                IndicatorReputation.checked_at,
            )
            .join(ReportIndicator, IndicatorReputation.indicator_id == ReportIndicator.id)
            .where(ReportIndicator.report_id == report_id)
            .order_by(IndicatorReputation.checked_at.desc().nullslast())
        )
    ).all()

    items: List[Dict[str, Any]] = []
    for (rep_id, kind, value, source, label, score, data, checked_at) in rows:
        items.append(
            {
                "id": str(rep_id),
                "indicator_kind": kind,
                "indicator_value": value,
                "source": source,
                "label": label,
                "score": score,
                "data": data,
                "checked_at": checked_at,
            }
        )
    return {"items": items}


# ===== GET notifications outbox (GLOBAL/TENANT aware, read-only) =====
@router.get("/{report_id:uuid}/notifications")
async def get_report_notifications(
    report_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    r = await db.get(Report, report_id)
    if not r:
        raise HTTPException(404, "Not found")

    scope, _ = await resolve_report_scope(db, current_user)
    if scope == "tenant":
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        if r.tenant_id != tenant["id"]:
            raise HTTPException(404, "Not found")

    rows = (
        await db.execute(
            select(
                NotificationOutbox.id,
                NotificationOutbox.channel,
                NotificationOutbox.status,
                NotificationOutbox.requested_at,
                NotificationOutbox.sent_at,
                NotificationOutbox.response,
            )
            .where(NotificationOutbox.report_id == report_id)
            .order_by(NotificationOutbox.requested_at.desc().nullslast())
        )
    ).all()

    return {
        "items": [
            {
                "id": str(i),
                "channel": (ch.value if ch else None),
                "status": (st.value if st else None),
                "requested_at": ra,
                "sent_at": sa,
                "response": resp,
            }
            for (i, ch, st, ra, sa, resp) in rows
        ]
    }


# ===== POST re-check (tenant member only; global viewer tidak boleh trigger aksi) =====
@router.post("/{report_id:uuid}/reputation/recheck")
async def recheck_reputation(
    report_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    r = await db.get(Report, report_id)
    if not r:
        raise HTTPException(404, "Not found")

    scope, _ = await resolve_report_scope(db, current_user)
    if scope != "tenant":
        raise HTTPException(status_code=403, detail="Only tenant members can requeue reputation")

    tenant = await get_active_tenant(request=request, session=db, user=current_user)
    if r.tenant_id != tenant["id"]:
        raise HTTPException(404, "Not found")

    r.rep_status = JobStatus.queued
    r.rep_updated_at = None
    await db.flush()

    payload = {
        "reportDate": r.reported_at.isoformat() if r.reported_at else None,
        "client": r.client,
        "category": r.category_raw or (r.category.value if r.category else None),
        "ip": r.ip,
        "destination_ip": r.dest_ip_raw,
        "url": r.url,
        "hashFile": r.hash_file,
        "fileName": r.file_name,
        "malwareName": r.malware_name,
        "targetHost": r.target_host,
        "urlRequest": r.url_request_raw,
        "status": r.status_raw,
        "provider": r.provider,
        "country": r.country,
        "action": r.action_raw or (r.action_primary.value if r.action_primary else None),
        "severity": r.severity_raw or (r.severity.value if r.severity else None),
        "total_activity": r.total_activity,
        "comment": r.comment,
        "analysis": r.analysis,
        "evidence": r.evidence,
        "username": r.username,
        "logDetails": r.log_details,
    }

    await enqueue_outbox_for_report(db, r.id, payload)
    await db.commit()
    return {"ok": True, "rep_status": "queued"}


# =============================================================================
# (Tetap) /reports/asset-health → memang tenant-scoped untuk halaman Assets
# =============================================================================
@router.get("/asset-health")
async def asset_health_dashboard(
    start: Optional[date] = Query(None, description="YYYY-MM-DD"),
    end: Optional[date] = Query(None, description="YYYY-MM-DD"),
    top_limit: int = Query(10, ge=1, le=100),
    risky_limit: int = Query(50, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
    tenant=Depends(get_active_tenant),
):
    if Asset is None:
        return {
            "kpis": {
                "total_assets": 0,
                "at_risk": 0,
                "internet_at_risk": 0,
                "update_available": 0,
                "patch_available": 0,
                "kev_assets": 0,
                "eol": 0,
            },
            "trend_at_risk": [],
            "top_vendor_product": [],
            "at_risk_assets": [],
        }

    # Default jendela 90 hari terakhir bila tidak dikirim
    if not start or not end:
        end = end or date.today()
        start = start or (end - timedelta(days=90))
    start_dt = datetime.combine(start, datetime.min.time())
    end_dt = datetime.combine(end, datetime.min.time()) + timedelta(days=1)

    internet_col = col(Asset, "internet_facing")
    vendor_col = col(Asset, "vendor")
    product_col = col(Asset, "product")
    tenant_col = col(Asset, "tenant_id")
    is_eol_col = col(Asset, "is_eol") or col(Asset, "is_eos")
    eol_date_col = col(Asset, "eol_date")

    total_q = select(func.count()).select_from(Asset).where(tenant_col == tenant["id"])
    total_assets = int((await db.execute(total_q)).scalar_one() or 0)

    at_risk_q = await db.execute(
        text(
            """
            SELECT COUNT(*) FROM asset_health ah
            JOIN assets a ON a.id = ah.asset_id
            WHERE a.tenant_id = :tid AND (ah.sev_critical > 0 OR ah.sev_high > 0 OR ah.has_kev = true)
            """
        ),
        {"tid": tenant["id"]},
    )
    at_risk = int(at_risk_q.scalar_one() or 0)

    internet_at_risk = 0
    if internet_col is not None:
        internet_at_risk_q = await db.execute(
            text(
                """
                SELECT COUNT(*) FROM asset_health ah
                JOIN assets a ON a.id = ah.asset_id
                WHERE a.tenant_id = :tid
                  AND (ah.sev_critical > 0 OR ah.sev_high > 0 OR ah.has_kev = true)
                  AND COALESCE(a.internet_facing, false) = true
                """
            ),
            {"tid": tenant["id"]},
        )
        internet_at_risk = int(internet_at_risk_q.scalar_one() or 0)

    update_available = int(
        (
            await db.execute(
                text(
                    "SELECT COUNT(*) FROM asset_health ah JOIN assets a ON a.id=ah.asset_id "
                    "WHERE a.tenant_id=:tid AND ah.update_available = true"
                ),
                {"tid": tenant["id"]},
            )
        ).scalar_one()
        or 0
    )

    patch_available = int(
        (
            await db.execute(
                text(
                    "SELECT COUNT(*) FROM asset_health ah JOIN assets a ON a.id=ah.asset_id "
                    "WHERE a.tenant_id=:tid AND ah.patch_available = true"
                ),
                {"tid": tenant["id"]},
            )
        ).scalar_one()
        or 0
    )

    kev_assets = int(
        (
            await db.execute(
                text(
                    "SELECT COUNT(*) FROM asset_health ah JOIN assets a ON a.id=ah.asset_id "
                    "WHERE a.tenant_id=:tid AND ah.has_kev = true"
                ),
                {"tid": tenant["id"]},
            )
        ).scalar_one()
        or 0
    )

    eol_count = 0
    if is_eol_col is not None or eol_date_col is not None:
        conds = []
        if is_eol_col is not None:
            conds.append("COALESCE(a.is_eol, a.is_eos) = true")
        if eol_date_col is not None:
            conds.append("a.eol_date < now()")
        if conds:
            eol_sql = f"""
                SELECT COUNT(*) FROM assets a
                WHERE a.tenant_id = :tid AND ({' OR '.join(conds)})
            """
            eol_count = int((await db.execute(text(eol_sql), {"tid": tenant["id"]})).scalar_one() or 0)

    kpis = {
        "total_assets": total_assets,
        "at_risk": at_risk,
        "internet_at_risk": internet_at_risk,
        "update_available": update_available,
        "patch_available": patch_available,
        "kev_assets": kev_assets,
        "eol": eol_count,
    }

    # Tren & Top vendor-product & At-risk list — dipertahankan
    trend_rows: List[Dict[str, Any]] = []
    if AssetCVE is not None and CVEData is not None:
        date_col = func.coalesce(col(CVEData, "published_date"), col(CVEData, "last_modified"))
        sev_up = func.upper(func.coalesce(col(CVEData, "severity"), literal("UNKNOWN")))
        day = func.date_trunc("day", date_col).label("d")

        trend_stmt = (
            select(day, func.count(func.distinct(col(AssetCVE, "asset_id"))))
            .select_from(AssetCVE)
            .join(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
            .join(Asset, col(AssetCVE, "asset_id") == col(Asset, "id"))
            .where(
                tenant_col == tenant["id"],
                or_(sev_up.in_(("HIGH", "CRITICAL")), col(CVEData, "known_exploited") == True),  # noqa: E712
                date_col >= start_dt,
                date_col < end_dt,
            )
            .group_by(day)
            .order_by(day.asc())
        )
        tr = (await db.execute(trend_stmt)).all()
        trend_rows = [{"date": d.date().isoformat(), "count": int(n or 0)} for (d, n) in tr]

    top_rows: List[Dict[str, Any]] = []
    if AssetCVE is not None and CVEData is not None and col(Asset, "vendor") is not None and col(Asset, "product") is not None:
        sev_up = func.upper(func.coalesce(col(CVEData, "severity"), literal("UNKNOWN")))
        grp = [col(Asset, "vendor"), col(Asset, "product")]
        top_stmt = (
            select(
                col(Asset, "vendor").label("vendor"),
                col(Asset, "product").label("product"),
                func.sum(case((sev_up == "CRITICAL", 1), else_=0)).label("critical"),
                func.sum(case((sev_up == "HIGH", 1), else_=0)).label("high"),
                func.sum(case((sev_up == "MEDIUM", 1), else_=0)).label("medium"),
                func.sum(case((sev_up == "LOW", 1), else_=0)).label("low"),
                func.sum(case((sev_up == "UNKNOWN", 1), else_=0)).label("unknown"),
            )
            .select_from(Asset)
            .join(AssetCVE, col(Asset, "id") == col(AssetCVE, "asset_id"))
            .join(CVEData, col(AssetCVE, "cve_id") == col(CVEData, "id"))
            .where(tenant_col == tenant["id"])
            .group_by(*grp)
            .order_by(
                desc(func.sum(case((sev_up == "CRITICAL", 1), else_=0))),
                desc(func.sum(case((sev_up == "HIGH", 1), else_=0))),
                desc(func.sum(case((sev_up == "MEDIUM", 1), else_=0))),
            )
            .limit(top_limit)
        )
        trs = (await db.execute(top_stmt)).all()
        for (v, p, c, h, m, l, u) in trs:
            top_rows.append(
                {
                    "vendor": v,
                    "product": p,
                    "critical": int(c or 0),
                    "high": int(h or 0),
                    "medium": int(m or 0),
                    "low": int(l or 0),
                    "unknown": int(u or 0),
                }
            )

    risky_rows: List[Dict[str, Any]] = []
    risky_sql = """
        SELECT
          a.id,
          a.name,
          a.vendor,
          a.product,
          a.version,
          COALESCE(a.environment, '') AS environment,
          COALESCE(a.internet_facing, false) AS internet_facing,
          ah.latest_version,
          ah.update_available,
          ah.patch_available,
          ah.has_kev,
          ah.cve_total,
          ah.sev_critical,
          ah.sev_high,
          ah.sev_medium,
          ah.sev_low,
          ah.priority
        FROM asset_health ah
        JOIN assets a ON a.id = ah.asset_id
        WHERE a.tenant_id = :tid
          AND (ah.sev_critical > 0 OR ah.sev_high > 0 OR ah.has_kev = true)
        ORDER BY ah.priority DESC NULLS LAST, ah.sev_high DESC, ah.cve_total DESC
        LIMIT :lim
    """
    risky_res = await db.execute(text(risky_sql), {"tid": tenant["id"], "lim": risky_limit})
    for r in risky_res.mappings().all():
        risky_rows.append(
            {
                "asset_id": r["id"],
                "name": r["name"],
                "vendor": r["vendor"],
                "product": r["product"],
                "version": r["version"],
                "latest_version": r["latest_version"],
                "update_available": bool(r["update_available"]),
                "patch_available": bool(r["patch_available"]),
                "has_kev": bool(r["has_kev"]),
                "sev": {
                    "critical": int(r["sev_critical"] or 0),
                    "high": int(r["sev_high"] or 0),
                    "medium": int(r["sev_medium"] or 0),
                    "low": int(r["sev_low"] or 0),
                },
                "cve_total": int(r["cve_total"] or 0),
                "priority": int(r["priority"] or 0),
                "internet_facing": bool(r["internet_facing"]),
                "environment": r["environment"] or None,
            }
        )

    return {
        "kpis": kpis,
        "trend_at_risk": trend_rows,
        "top_vendor_product": top_rows,
        "at_risk_assets": risky_rows,
        "window": {"start": start.isoformat(), "end": end.isoformat()},
    }
# =============================================================================
# BULK ACTIONS ENDPOINT
# =============================================================================

class BulkActionRequest(BaseModel):
    ids: List[str] = Field(..., min_items=1, max_items=100)
    action: str = Field(..., pattern="^(rerun|resend|delete)$")
    
    class Config:
        extra = "ignore"


class BulkActionResponse(BaseModel):
    action: str
    total: int
    success: int
    failed: int
    errors: List[Dict[str, str]] = []


@router.post("/bulk-action", response_model=BulkActionResponse)
async def bulk_action_reports(
    request: Request,
    body: BulkActionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Perform bulk actions on multiple reports.
    Actions: rerun (reputation check), resend (notifications), delete (soft-delete)
    
    Tenant-aware: Global users can act on any reports, tenant users only their scope.
    """
    scope, _ = await resolve_report_scope(db, current_user)
    
    # Parse UUIDs
    report_ids = []
    errors = []
    for id_str in body.ids:
        try:
            report_ids.append(uuid.UUID(id_str))
        except (ValueError, AttributeError):
            errors.append({"id": id_str, "error": "Invalid UUID format"})
    
    if not report_ids:
        return BulkActionResponse(
            action=body.action,
            total=len(body.ids),
            success=0,
            failed=len(body.ids),
            errors=errors,
        )
    
    # Fetch reports with tenant check
    stmt = select(Report).where(Report.id.in_(report_ids))
    if scope == "tenant":
        tenant = await get_active_tenant(request=request, session=db, user=current_user)
        stmt = stmt.where(Report.tenant_id == tenant["id"])
    
    reports = (await db.execute(stmt)).scalars().all()
    found_ids = {r.id for r in reports}
    
    # Track not found
    for rid in report_ids:
        if rid not in found_ids:
            errors.append({"id": str(rid), "error": "Not found or no access"})
    
    success_count = 0
    user_id = getattr(current_user, "id", None)
    
    # Perform action
    if body.action == "rerun":
        for r in reports:
            try:
                r.rep_status = JobStatus.queued
                r.rep_updated_at = None
                
                # Re-enqueue notification
                payload = {
                    "reportDate": r.reported_at.isoformat() if r.reported_at else None,
                    "client": r.client,
                    "category": r.category_raw or (r.category.value if r.category else None),
                    "ip": r.ip,
                    "destination_ip": r.dest_ip_raw,
                    "url": r.url,
                    "hashFile": r.hash_file,
                    "severity": r.severity_raw or (r.severity.value if r.severity else None),
                }
                await enqueue_outbox_for_report(db, r.id, payload)
                success_count += 1
            except Exception as e:
                errors.append({"id": str(r.id), "error": str(e)})
        
        # Audit log
        await log_audit(
            db=db,
            user_id=user_id,
            tenant_id=reports[0].tenant_id if reports else None,
            action="bulk_rerun",
            resource_type="report",
            resource_id=None,
            metadata={"count": success_count, "ids": [str(r.id) for r in reports]},
        )
    
    elif body.action == "resend":
        for r in reports:
            try:
                payload = {
                    "reportDate": r.reported_at.isoformat() if r.reported_at else None,
                    "client": r.client,
                    "category": r.category_raw or (r.category.value if r.category else None),
                    "ip": r.ip,
                    "severity": r.severity_raw or (r.severity.value if r.severity else None),
                }
                await enqueue_outbox_for_report(db, r.id, payload)
                success_count += 1
            except Exception as e:
                errors.append({"id": str(r.id), "error": str(e)})
        
        # Audit log
        await log_audit(
            db=db,
            user_id=user_id,
            tenant_id=reports[0].tenant_id if reports else None,
            action="bulk_resend",
            resource_type="report",
            resource_id=None,
            metadata={"count": success_count, "ids": [str(r.id) for r in reports]},
        )
    
    elif body.action == "delete":
        # Soft-delete
        now = datetime.utcnow()
        for r in reports:
            try:
                r.deleted_at = now
                success_count += 1
            except Exception as e:
                errors.append({"id": str(r.id), "error": str(e)})
        
        # Audit log
        await log_audit(
            db=db,
            user_id=user_id,
            tenant_id=reports[0].tenant_id if reports else None,
            action="bulk_delete",
            resource_type="report",
            resource_id=None,
            metadata={"count": success_count, "ids": [str(r.id) for r in reports]},
        )
    
    await db.commit()
    
    return BulkActionResponse(
        action=body.action,
        total=len(body.ids),
        success=success_count,
        failed=len(errors),
        errors=errors,
    )
