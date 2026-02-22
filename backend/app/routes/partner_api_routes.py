import logging
import json
import hashlib
import secrets
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Form, Header, HTTPException, Query, Request, status
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.limiter import limiter
from app.database import get_async_session
from app.db_models import Asset, CVEData
from app.deps.partner_api import (
    get_partner_clients,
    get_partner_tenant_header,
    require_partner_scopes,
    resolve_partner_tenant_id,
    validate_partner_client,
)
from app.auth import dep_current_admin
from app.core.security import decode_access_token
from app.models_report import Report
from app.models.user import User
from app.security import create_access_token
from app.services.sessions import assert_session_active

router = APIRouter(prefix="/api/partner", tags=["partner-api"])
logger = logging.getLogger(__name__)

SUPPORTED_SCOPES = {"cve:read", "asset:read", "report:read"}
oauth2_optional = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


class PartnerTokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    scope: str


class PartnerCVEOut(BaseModel):
    cve_id: str = Field(alias="id")
    published_date: Optional[datetime] = None
    last_modified: Optional[datetime] = None
    severity: Optional[str] = None
    cvss_score: Optional[float] = None
    status: Optional[str] = None


class PartnerAssetOut(BaseModel):
    id: int
    uuid: Optional[str] = None
    client: Optional[str] = None
    category: Optional[str] = None
    name: str
    vendor: Optional[str] = None
    product: Optional[str] = None
    version: Optional[str] = None
    tenant_id: int
    created_at: Optional[datetime] = None


class PartnerReportOut(BaseModel):
    id: str
    reported_at: Optional[datetime] = None
    client: Optional[str] = None
    category: Optional[str] = None
    severity: Optional[str] = None
    action_raw: Optional[str] = None
    rep_status: Optional[str] = None
    tenant_id: int


class PartnerActiveTeamOut(BaseModel):
    client_id: str
    configured_active: bool
    is_active_now: bool
    request_count_window: int
    last_seen_at: Optional[str] = None
    scopes: List[str]
    tenant_ids: List[int]


class PartnerUsageRowOut(BaseModel):
    created_at: str
    client_id: str
    endpoint: str
    tenant_id: Optional[int] = None
    request_count: int


class PartnerClientConfigOut(BaseModel):
    client_id: str
    active: bool
    scopes: List[str]
    tenant_ids: List[int]


class PartnerClientPreviewAddIn(BaseModel):
    client_id: str
    scopes: List[str]
    tenant_ids: List[int]
    active: bool = True
    overwrite: bool = False
    secret_bytes: int = 48


class PartnerClientPreviewAddOut(BaseModel):
    client_id: str
    client_secret: str
    client_secret_sha256: str
    entry: PartnerClientConfigOut
    clients_json_next: str


class PartnerClientPreviewRevokeIn(BaseModel):
    client_id: str


class PartnerClientPreviewRevokeOut(BaseModel):
    client_id: str
    clients_json_next: str


def _now_utc() -> datetime:
    return datetime.now(tz=timezone.utc)


def _allow_jti_as_session_id() -> bool:
    v = os.getenv("ALLOW_JTI_AS_SESSION_ID", "").strip().lower()
    return v in {"1", "true", "yes", "y", "on"}


def _extract_sid_from_claims(claims: Dict[str, Any]) -> Optional[str]:
    for key in ("sid", "session_id", "sessionid"):
        value = claims.get(key)
        if value:
            return str(value)
    if _allow_jti_as_session_id():
        jti = claims.get("jti")
        if jti:
            return str(jti)
    return None


async def dep_partner_admin_if_required(
    bearer_token: Optional[str] = Depends(oauth2_optional),
    session: AsyncSession = Depends(get_async_session),
) -> None:
    if not bool(getattr(settings, "PARTNER_API_ADMIN_ONLY", False)):
        return

    token = str(bearer_token or "").strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        claims = decode_access_token(token)
        if str(claims.get("type") or "").lower() != "access":
            raise ValueError("invalid_token_type")
        uid = int(str(claims.get("sub") or ""))
        sid = _extract_sid_from_claims(claims)
        if not sid:
            raise ValueError("missing_sid")
        await assert_session_active(session, user_id=uid, session_id=sid)
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = await session.get(User, uid)
    if not user or not bool(getattr(user, "is_superuser", False)):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")


def _safe_scopes(values: List[str]) -> List[str]:
    out = sorted({str(v).strip() for v in (values or []) if str(v).strip()})
    if not out:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="At least one scope is required")
    invalid = [s for s in out if s not in SUPPORTED_SCOPES]
    if invalid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported scope")
    return out


def _safe_tenant_ids(values: List[int]) -> List[int]:
    out: List[int] = []
    for v in values or []:
        try:
            tid = int(v)
        except Exception:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid tenant id")
        if tid < 0:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid tenant id")
        out.append(tid)
    return sorted(set(out))


def _clients_json_from_map(clients_map: Dict[str, Dict[str, Any]]) -> str:
    payload: List[Dict[str, Any]] = []
    for client_id in sorted(clients_map.keys()):
        conf = clients_map.get(client_id) or {}
        payload.append(
            {
                "client_id": client_id,
                "client_secret_sha256": str(conf.get("secret_hash") or ""),
                "scopes": sorted(list(conf.get("scopes") or [])),
                "tenant_ids": sorted([int(x) for x in (conf.get("tenant_ids") or [])]),
                "active": bool(conf.get("active", False)),
            }
        )
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


async def _audit_partner_usage(
    session: AsyncSession,
    *,
    request: Request,
    client_id: str,
    endpoint: str,
    tenant_id: Optional[int],
    request_count: int,
) -> None:
    ip_addr = None
    user_agent = None

    try:
        ip_addr = request.client.host if request.client is not None else None
    except Exception:
        ip_addr = None

    try:
        user_agent = request.headers.get("user-agent")
    except Exception:
        user_agent = None

    try:
        await session.execute(
            text(
                """
                INSERT INTO audit_events (
                    event_type, actor_user_id, tenant_id, ip, user_agent, details
                )
                VALUES (
                    :event_type, NULL, :tenant_id, :ip, :user_agent,
                    CAST(:details AS jsonb)
                )
                """
            ),
            {
                "event_type": "partner.api.access",
                "tenant_id": tenant_id,
                "ip": ip_addr,
                "user_agent": user_agent,
                "details": json.dumps(
                    {
                        "client_id": str(client_id),
                        "endpoint": str(endpoint),
                        "request_count": int(request_count),
                    },
                    ensure_ascii=False,
                    separators=(",", ":"),
                ),
            },
        )
        await session.commit()
    except Exception:
        await session.rollback()
        logger.warning(
            "partner_audit_write_failed client_id=%s endpoint=%s tenant_id=%s",
            client_id,
            endpoint,
            tenant_id,
            exc_info=True,
        )


@router.post("/oauth/token", response_model=PartnerTokenResponse)
@limiter.limit("20/minute")
async def issue_partner_token(
    request: Request,
    _: object = Depends(dep_partner_admin_if_required),
    grant_type: str = Form(...),
    client_id: str = Form(...),
    client_secret: str = Form(...),
    scope: Optional[str] = Form(default=None),
):
    if not settings.PARTNER_API_ENABLED:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    if str(grant_type).strip() != "client_credentials":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="unsupported_grant_type")

    conf = validate_partner_client(str(client_id).strip(), str(client_secret))
    allowed_scopes = set(conf.get("scopes") or set())

    requested_scopes = {
        s.strip() for s in str(scope or "").replace(",", " ").split() if s.strip()
    }
    if not requested_scopes:
        requested_scopes = set(allowed_scopes)

    if not requested_scopes:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="invalid_scope")

    if requested_scopes - SUPPORTED_SCOPES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="invalid_scope")

    if requested_scopes - allowed_scopes:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="invalid_scope")

    expires_minutes = max(1, min(int(settings.PARTNER_API_TOKEN_EXPIRE_MINUTES), 60))
    expires_seconds = int(timedelta(minutes=expires_minutes).total_seconds())
    scope_text = " ".join(sorted(requested_scopes))

    token = create_access_token(
        sub=f"partner:{conf['client_id']}",
        expires_minutes=expires_minutes,
        type="partner_access",
        client_id=conf["client_id"],
        scope=scope_text,
        scopes=sorted(requested_scopes),
        tenant_ids=conf.get("tenant_ids") or [],
        iat=int(_now_utc().timestamp()),
    )

    logger.info(
        "partner_token_issued client_id=%s scopes=%s tenant_count=%s",
        conf["client_id"],
        scope_text,
        len(conf.get("tenant_ids") or []),
    )

    return PartnerTokenResponse(
        access_token=token,
        expires_in=expires_seconds,
        scope=scope_text,
    )


@router.get("/cves", response_model=List[PartnerCVEOut])
@limiter.limit("120/minute")
async def list_partner_cves(
    request: Request,
    _: object = Depends(dep_partner_admin_if_required),
    limit: int = Query(default=100, ge=1, le=500),
    principal: Dict[str, Any] = Depends(require_partner_scopes(["cve:read"])),
    session: AsyncSession = Depends(get_async_session),
):
    rows = (
        await session.execute(
            select(
                CVEData.id,
                CVEData.published_date,
                CVEData.last_modified,
                CVEData.severity,
                CVEData.cvss_score,
                CVEData.status,
            )
            .order_by(CVEData.published_date.desc())
            .limit(limit)
        )
    ).all()

    logger.info("partner_api_access endpoint=cves client_id=%s count=%s", principal["client_id"], len(rows))
    await _audit_partner_usage(
        session,
        request=request,
        client_id=principal["client_id"],
        endpoint="cves",
        tenant_id=None,
        request_count=len(rows),
    )
    return [
        PartnerCVEOut(
            id=r.id,
            published_date=r.published_date,
            last_modified=r.last_modified,
            severity=r.severity,
            cvss_score=r.cvss_score,
            status=r.status,
        )
        for r in rows
    ]


@router.get("/assets", response_model=List[PartnerAssetOut])
@limiter.limit("120/minute")
async def list_partner_assets(
    request: Request,
    _: object = Depends(dep_partner_admin_if_required),
    limit: int = Query(default=100, ge=1, le=500),
    x_tenant_id: Optional[str] = Depends(get_partner_tenant_header),
    principal: Dict[str, Any] = Depends(require_partner_scopes(["asset:read"])),
    session: AsyncSession = Depends(get_async_session),
):
    tenant_id = resolve_partner_tenant_id(principal, x_tenant_id)
    request.state.tenant_id = tenant_id

    rows = (
        await session.execute(
            select(
                Asset.id,
                Asset.uuid,
                Asset.client,
                Asset.category,
                Asset.name,
                Asset.vendor,
                Asset.product,
                Asset.version,
                Asset.tenant_id,
                Asset.created_at,
            )
            .where(Asset.tenant_id == tenant_id)
            .order_by(Asset.created_at.desc())
            .limit(limit)
        )
    ).all()

    logger.info(
        "partner_api_access endpoint=assets client_id=%s tenant_id=%s count=%s",
        principal["client_id"],
        tenant_id,
        len(rows),
    )
    await _audit_partner_usage(
        session,
        request=request,
        client_id=principal["client_id"],
        endpoint="assets",
        tenant_id=tenant_id,
        request_count=len(rows),
    )

    return [
        PartnerAssetOut(
            id=r.id,
            uuid=r.uuid,
            client=r.client,
            category=r.category,
            name=r.name,
            vendor=r.vendor,
            product=r.product,
            version=r.version,
            tenant_id=r.tenant_id,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.get("/reports", response_model=List[PartnerReportOut])
@limiter.limit("120/minute")
async def list_partner_reports(
    request: Request,
    _: object = Depends(dep_partner_admin_if_required),
    limit: int = Query(default=100, ge=1, le=500),
    x_tenant_id: Optional[str] = Depends(get_partner_tenant_header),
    principal: Dict[str, Any] = Depends(require_partner_scopes(["report:read"])),
    session: AsyncSession = Depends(get_async_session),
):
    tenant_id = resolve_partner_tenant_id(principal, x_tenant_id)
    request.state.tenant_id = tenant_id

    rows = (
        await session.execute(
            select(
                Report.id,
                Report.reported_at,
                Report.client,
                Report.category,
                Report.severity,
                Report.action_raw,
                Report.rep_status,
                Report.tenant_id,
            )
            .where(Report.tenant_id == tenant_id, Report.deleted_at.is_(None))
            .order_by(Report.reported_at.desc().nullslast(), Report.created_at.desc())
            .limit(limit)
        )
    ).all()

    logger.info(
        "partner_api_access endpoint=reports client_id=%s tenant_id=%s count=%s",
        principal["client_id"],
        tenant_id,
        len(rows),
    )
    await _audit_partner_usage(
        session,
        request=request,
        client_id=principal["client_id"],
        endpoint="reports",
        tenant_id=tenant_id,
        request_count=len(rows),
    )

    return [
        PartnerReportOut(
            id=str(r.id),
            reported_at=r.reported_at,
            client=r.client,
            category=(r.category.value if getattr(r.category, "value", None) else str(r.category) if r.category is not None else None),
            severity=(r.severity.value if getattr(r.severity, "value", None) else str(r.severity) if r.severity is not None else None),
            action_raw=r.action_raw,
            rep_status=(r.rep_status.value if getattr(r.rep_status, "value", None) else str(r.rep_status) if r.rep_status is not None else None),
            tenant_id=r.tenant_id,
        )
        for r in rows
    ]


@router.get("/admin/active-teams", response_model=List[PartnerActiveTeamOut])
async def partner_active_teams(
    active_within_minutes: int = Query(default=60, ge=1, le=10080),
    session: AsyncSession = Depends(get_async_session),
    _: object = Depends(dep_current_admin),
):
    clients = get_partner_clients()

    rows = (
        await session.execute(
            text(
                """
                SELECT
                    details->>'client_id' AS client_id,
                    COUNT(*)::int AS request_count_window,
                    MAX(created_at) AS last_seen_at
                FROM audit_events
                WHERE event_type = 'partner.api.access'
                                    AND created_at >= (NOW() - make_interval(mins => :mins))
                GROUP BY details->>'client_id'
                """
            ),
            {"mins": int(active_within_minutes)},
        )
    ).mappings().all()

    usage_map: Dict[str, Dict[str, Any]] = {
        str(r.get("client_id") or ""): {
            "request_count_window": int(r.get("request_count_window") or 0),
            "last_seen_at": r.get("last_seen_at"),
        }
        for r in rows
        if str(r.get("client_id") or "")
    }

    out: List[PartnerActiveTeamOut] = []
    for client_id, conf in sorted(clients.items()):
        usage = usage_map.get(client_id)
        is_active_now = usage is not None and int(usage.get("request_count_window") or 0) > 0
        last_seen = usage.get("last_seen_at") if usage else None
        try:
            last_seen_iso = last_seen.isoformat() if last_seen is not None else None
        except Exception:
            last_seen_iso = None

        out.append(
            PartnerActiveTeamOut(
                client_id=client_id,
                configured_active=bool(conf.get("active", False)),
                is_active_now=is_active_now,
                request_count_window=int((usage or {}).get("request_count_window") or 0),
                last_seen_at=last_seen_iso,
                scopes=sorted(list(conf.get("scopes") or [])),
                tenant_ids=sorted([int(x) for x in (conf.get("tenant_ids") or [])]),
            )
        )

    return out


@router.get("/admin/usage", response_model=List[PartnerUsageRowOut])
async def partner_usage_history(
    client_id: Optional[str] = Query(default=None),
    since_hours: int = Query(default=24, ge=1, le=720),
    limit: int = Query(default=200, ge=1, le=1000),
    session: AsyncSession = Depends(get_async_session),
    _: object = Depends(dep_current_admin),
):
    client_filter = str(client_id).strip() if client_id else ""

    rows = (
        await session.execute(
            text(
                """
                SELECT
                    created_at,
                    details->>'client_id' AS client_id,
                    details->>'endpoint' AS endpoint,
                    tenant_id,
                    COALESCE((details->>'request_count')::int, 0) AS request_count
                FROM audit_events
                WHERE event_type = 'partner.api.access'
                                    AND created_at >= (NOW() - make_interval(hours => :hours))
                                    AND (:client_id = '' OR details->>'client_id' = :client_id)
                ORDER BY created_at DESC
                LIMIT :lim
                """
            ),
            {
                "hours": int(since_hours),
                                "client_id": client_filter,
                "lim": int(limit),
            },
        )
    ).mappings().all()

    out: List[PartnerUsageRowOut] = []
    for r in rows:
        created_at = r.get("created_at")
        try:
            created_at_iso = created_at.isoformat() if created_at is not None else ""
        except Exception:
            created_at_iso = ""
        out.append(
            PartnerUsageRowOut(
                created_at=created_at_iso,
                client_id=str(r.get("client_id") or ""),
                endpoint=str(r.get("endpoint") or ""),
                tenant_id=(int(r["tenant_id"]) if r.get("tenant_id") is not None else None),
                request_count=int(r.get("request_count") or 0),
            )
        )
    return out


@router.get("/admin/clients", response_model=List[PartnerClientConfigOut])
async def partner_configured_clients(
    _: object = Depends(dep_current_admin),
):
    clients = get_partner_clients()
    out: List[PartnerClientConfigOut] = []
    for client_id, conf in sorted(clients.items()):
        out.append(
            PartnerClientConfigOut(
                client_id=client_id,
                active=bool(conf.get("active", False)),
                scopes=sorted(list(conf.get("scopes") or [])),
                tenant_ids=sorted([int(x) for x in (conf.get("tenant_ids") or [])]),
            )
        )
    return out


@router.post("/admin/clients/preview-add", response_model=PartnerClientPreviewAddOut)
async def partner_preview_add_client(
    payload: PartnerClientPreviewAddIn,
    _: object = Depends(dep_current_admin),
):
    client_id = str(payload.client_id or "").strip()
    if not client_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="client_id is required")

    scopes = _safe_scopes(payload.scopes)
    tenant_ids = _safe_tenant_ids(payload.tenant_ids)
    secret_bytes = max(16, min(int(payload.secret_bytes or 48), 96))
    client_secret = secrets.token_urlsafe(secret_bytes)
    secret_hash = hashlib.sha256(client_secret.encode("utf-8")).hexdigest()

    existing = get_partner_clients()
    if (client_id in existing) and (not bool(payload.overwrite)):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="client_id already exists")

    merged: Dict[str, Dict[str, Any]] = {
        cid: {
            "secret_hash": str(conf.get("secret_hash") or ""),
            "scopes": set(conf.get("scopes") or []),
            "tenant_ids": sorted([int(x) for x in (conf.get("tenant_ids") or [])]),
            "active": bool(conf.get("active", False)),
        }
        for cid, conf in existing.items()
    }

    merged[client_id] = {
        "secret_hash": secret_hash,
        "scopes": set(scopes),
        "tenant_ids": tenant_ids,
        "active": bool(payload.active),
    }

    return PartnerClientPreviewAddOut(
        client_id=client_id,
        client_secret=client_secret,
        client_secret_sha256=secret_hash,
        entry=PartnerClientConfigOut(
            client_id=client_id,
            active=bool(payload.active),
            scopes=scopes,
            tenant_ids=tenant_ids,
        ),
        clients_json_next=_clients_json_from_map(merged),
    )


@router.post("/admin/clients/preview-revoke", response_model=PartnerClientPreviewRevokeOut)
async def partner_preview_revoke_client(
    payload: PartnerClientPreviewRevokeIn,
    _: object = Depends(dep_current_admin),
):
    client_id = str(payload.client_id or "").strip()
    if not client_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="client_id is required")

    existing = get_partner_clients()
    if client_id not in existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="client_id not found")

    merged: Dict[str, Dict[str, Any]] = {
        cid: {
            "secret_hash": str(conf.get("secret_hash") or ""),
            "scopes": set(conf.get("scopes") or []),
            "tenant_ids": sorted([int(x) for x in (conf.get("tenant_ids") or [])]),
            "active": bool(conf.get("active", False)),
        }
        for cid, conf in existing.items()
    }
    merged[client_id]["active"] = False

    return PartnerClientPreviewRevokeOut(
        client_id=client_id,
        clients_json_next=_clients_json_from_map(merged),
    )