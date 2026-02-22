# backend/app/routes/auth_mfa.py



from datetime import datetime, timezone
import uuid
import json
import logging
from typing import Optional, Any, Callable, TypeVar, cast

from fastapi import APIRouter, Depends, HTTPException, Body, Request, Response
from fastapi.responses import JSONResponse
from fastapi.encoders import jsonable_encoder
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import update, text

from app.core.config import settings
from app.database import get_async_session
from app.models.user import User
from app.deps.rbac import get_current_user  # RBAC single source

from app.security import (
    decode_mfa_temp_token,
    issue_token_pair,
)

from app.schemas.mfa import (
    MfaEnrollResponse,
    MfaVerifyRequest,
    MfaVerifyResponse,
    MfaChallengeRequest,
    MfaChallengeResponse,
    BackupCodeChallengeRequest,
    BackupCodeChallengeResponse,
    BackupCodeStatus,
    MfaDisableRequest,
)

from app.utils.totp import (
    new_base32_secret,
    encrypt_secret,
    decrypt_secret,
    provisioning_uri,
    qr_data_url,
    verify_totp,
    generate_backup_codes,
    match_and_consume_backup_code,
)

from app.services.sessions import touch_session
from app.core.limiter import limiter

router = APIRouter(prefix="/api/auth/mfa", tags=["MFA / 2FA"])

REFRESH_COOKIE_NAME = "rt"
BACKUP_CODES_COUNT = 10

logger = logging.getLogger(__name__)

# ============================================================
# Rate limiting helpers (auto from settings)
# ============================================================
F = TypeVar("F", bound=Callable[..., Any])


def _rl(limit: str) -> Callable[[F], F]:
    """Rate-limit decorator that becomes a no-op when RATE_LIMIT_ENABLED is false."""
    if bool(getattr(settings, "RATE_LIMIT_ENABLED", False)):
        return cast(Callable[[F], F], limiter.limit(limit))
    return cast(Callable[[F], F], lambda fn: fn)


def _mfa_limit_fallback(default: str) -> str:
    """
    Optional: control MFA rate limit globally via RATE_LIMIT_MFA env
    (settings may ignore unknown; safe).
    """
    v = (getattr(settings, "RATE_LIMIT_MFA", None) or "").strip()
    return v or default


# ============================================================
# Cookie helpers (single source of truth: settings)
# ============================================================
def _cookie_samesite() -> str:
    try:
        v = str(settings.refresh_cookie_samesite or "lax").strip().lower()
    except Exception:
        v = "lax"
    return v if v in {"lax", "strict", "none"} else "lax"


def _cookie_path() -> str:
    try:
        # IMPORTANT: should be "/" so /api/auth/refresh receives rt cookie
        p = str(settings.refresh_cookie_path or "/").strip()
        return p if p else "/"
    except Exception:
        return "/"


def _cookie_secure(request: Request) -> bool:
    try:
        sec = bool(settings.refresh_cookie_secure)
        if sec and request.url.scheme != "https":
            logger.warning("refresh_cookie_secure=True but scheme!=https; cookie may be dropped by browser.")
        return sec
    except Exception:
        return request.url.scheme == "https"


def _refresh_max_age_seconds() -> int:
    days = int(getattr(settings, "REFRESH_TOKEN_EXPIRE_DAYS", 7) or 7)
    return days * 24 * 60 * 60


def _apply_refresh_cookie(response: Response, request: Request, refresh_token: str) -> None:
    """
    One place to set refresh cookie so auth_routes.py and auth_mfa.py match behavior.
    """
    samesite = _cookie_samesite()
    secure = _cookie_secure(request)

    # Browser rule-of-thumb: SameSite=None requires Secure, otherwise cookie dropped.
    if samesite == "none" and not secure:
        secure = True

    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite=samesite,
        path=_cookie_path(),
        max_age=_refresh_max_age_seconds(),
    )


# -------------------------
# helpers
# -------------------------
def _client_ip(request: Request) -> str | None:
    # ProxyHeadersMiddleware in main.py will make request.client.host reflect X-Forwarded-For when enabled
    return request.client.host if request.client else None


def _resolve_mfa_token(
    request: Request,
    payload_token: Optional[str],
) -> str:
    raw = str(payload_token or "").strip()
    if raw:
        return raw

    hdr = request.headers.get("x-mfa-token") or request.headers.get("X-MFA-Token")
    raw = str(hdr or "").strip()
    if raw:
        return raw

    raise HTTPException(status_code=401, detail="Missing MFA token")


def _ua(request: Request) -> str | None:
    return request.headers.get("user-agent") or request.headers.get("User-Agent")


def _normalize_code(v: str | None) -> str:
    return (v or "").replace(" ", "").strip()


async def log_mfa_audit(
    session: AsyncSession,
    *,
    user_id: int,
    action: str,
    ip: str | None = None,
    user_agent: str | None = None,
    metadata: dict | None = None,
) -> None:
    """
    Best-effort audit logging (must not break request flow).
    No commit here; participates in outer transaction.
    """
    try:
        meta = metadata or {}
        if ip:
            meta["ip"] = ip
        if user_agent:
            meta["user_agent"] = user_agent

        meta_json = json.dumps(jsonable_encoder(meta), ensure_ascii=False)

        await session.execute(
            text(
                """
                INSERT INTO audit_log
                    (user_id, tenant_id, action, resource_type, resource_id, metadata, created_at)
                VALUES
                    (:user_id, NULL, :action, 'mfa', NULL, CAST(:metadata AS jsonb), now())
                """
            ),
            {"user_id": int(user_id), "action": action, "metadata": meta_json},
        )
    except Exception as e:
        logger.error(f"[MFA] audit log failed: {e}")


def _is_totp_ready(u: User) -> bool:
    return bool(getattr(u, "totp_secret_enc", None)) and bool(getattr(u, "totp_confirmed_at", None))


def _extract_code_from_any(obj: Any) -> Optional[str]:
    if obj is None:
        return None
    if isinstance(obj, dict):
        c = obj.get("code") or obj.get("otp")
        return _normalize_code(str(c)) if c is not None else None
    if isinstance(obj, str):
        s = obj.strip()
        if s.isdigit() and len(s) in (6, 8):
            return s
        try:
            j = json.loads(s)
            return _extract_code_from_any(j)
        except Exception:
            return None
    return None


# -------------------------
# STATUS
# -------------------------
@router.get("/status")
@_rl(_mfa_limit_fallback("20/minute"))
async def mfa_status(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    enabled = bool(getattr(user, "mfa_enabled", False)) and _is_totp_ready(user)
    enrolled = bool(getattr(user, "totp_secret_enc", None))
    confirmed_at = user.totp_confirmed_at.isoformat() if getattr(user, "totp_confirmed_at", None) else None
    remaining = len(user.totp_backup_codes_hash or [])

    return {
        "enabled": enabled,
        "enrolled": enrolled,
        "confirmed_at": confirmed_at,
        "backup_remaining": remaining,
    }


# -------------------------
# ENROLL / SETUP
# -------------------------
@router.api_route("/setup", methods=["GET", "POST"])
@router.post("/enroll")
@_rl(_mfa_limit_fallback("10/minute"))
async def enroll_mfa(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    already_enabled = bool(getattr(user, "mfa_enabled", False)) and _is_totp_ready(user)
    if already_enabled:
        raise HTTPException(status_code=400, detail="MFA already enabled")

    secret = new_base32_secret()
    secret_enc = encrypt_secret(secret)

    await session.execute(
        update(User)
        .where(User.id == user.id)
        .values(
            totp_secret_enc=secret_enc,
            totp_confirmed_at=None,
            totp_backup_codes_hash=[],
            mfa_enabled=False,
        )
    )

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.enroll.started",
        ip=_client_ip(request),
        user_agent=_ua(request),
    )
    await session.commit()

    otpauth = provisioning_uri(secret, account_name=user.email)
    qr = qr_data_url(otpauth)

    return MfaEnrollResponse(
        secret_preview=secret[-4:],
        otpauth_url=otpauth,
        qr_png_data_url=qr,
    ).model_dump()


# -------------------------
# VERIFY
# -------------------------
@router.post("/verify")
@_rl(_mfa_limit_fallback("5/minute"))
async def verify_mfa(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
    body: Optional[dict] = Body(None),
):
    if not getattr(user, "totp_secret_enc", None):
        raise HTTPException(status_code=400, detail="No MFA enrollment found")

    code: Optional[str] = None

    if body:
        try:
            parsed = MfaVerifyRequest.model_validate(body)
            code = _normalize_code(parsed.code)
        except Exception:
            code = _extract_code_from_any(body)

    if not code:
        try:
            raw = await request.json()
            code = _extract_code_from_any(raw)
        except Exception:
            pass

    if not code or len(code) < 6:
        raise HTTPException(status_code=400, detail="Invalid TOTP code format")

    secret = decrypt_secret(user.totp_secret_enc)
    if not verify_totp(secret, code):
        await log_mfa_audit(
            session,
            user_id=user.id,
            action="mfa.verify.failed",
            ip=_client_ip(request),
            user_agent=_ua(request),
        )
        await session.commit()
        raise HTTPException(status_code=400, detail="Invalid TOTP code")

    plains, hashes = generate_backup_codes(BACKUP_CODES_COUNT)

    await session.execute(
        update(User)
        .where(User.id == user.id)
        .values(
            mfa_enabled=True,
            totp_confirmed_at=datetime.now(timezone.utc),
            totp_backup_codes_hash=hashes,
        )
    )

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.enabled",
        ip=_client_ip(request),
        user_agent=_ua(request),
    )
    await session.commit()

    return MfaVerifyResponse(enabled=True, backup_codes=plains).model_dump()


# -------------------------
# CHALLENGE (step-2 login)
# -------------------------
@router.post("/challenge/totp", response_model=None)
@_rl(_mfa_limit_fallback("5/minute"))
async def challenge_totp(
    request: Request,
    response: Response,
    payload: MfaChallengeRequest = Body(...),
    session: AsyncSession = Depends(get_async_session),
):
    mfa_token = _resolve_mfa_token(request, payload.mfa_token)
    try:
        p = decode_mfa_temp_token(mfa_token)
        user_id = int(p["sub"])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired MFA token")

    user: User | None = await session.get(User, user_id)
    if not user or getattr(user, "deleted_at", None):
        raise HTTPException(status_code=404, detail="User not found")
    if not getattr(user, "is_active", True):
        raise HTTPException(status_code=401, detail="User account is inactive")

    if not bool(getattr(user, "mfa_enabled", False)) or not _is_totp_ready(user):
        raise HTTPException(status_code=400, detail="MFA not enabled")

    code = _normalize_code(payload.code)
    secret = decrypt_secret(user.totp_secret_enc)
    if not verify_totp(secret, code):
        await log_mfa_audit(
            session,
            user_id=user.id,
            action="mfa.challenge.totp.failed",
            ip=_client_ip(request),
            user_agent=_ua(request),
        )
        await session.commit()
        raise HTTPException(status_code=400, detail="Invalid TOTP code")

    sid = str(uuid.uuid4())

    # ✅ IMPORTANT: prevent auto-commit inside service
    await touch_session(
        session,
        user_id=int(user.id),
        session_id=sid,
        user_agent=_ua(request),
        ip=_client_ip(request),
        commit=False,
    )

    access_token, refresh_token = issue_token_pair(
        sub=str(user.id),
        sid=sid,
        email=user.email,
        name=user.name,
    )

    _apply_refresh_cookie(response, request, refresh_token)

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.challenge.totp.success",
        ip=_client_ip(request),
        user_agent=_ua(request),
    )

    await session.commit()
    return JSONResponse(
        content=MfaChallengeResponse(access_token=access_token).model_dump()
    )


@router.post("/challenge/backup-code", response_model=None)
@_rl(_mfa_limit_fallback("5/minute"))
async def challenge_backup_code(
    request: Request,
    response: Response,
    payload: BackupCodeChallengeRequest = Body(...),
    session: AsyncSession = Depends(get_async_session),
):
    mfa_token = _resolve_mfa_token(request, payload.mfa_token)
    try:
        p = decode_mfa_temp_token(mfa_token)
        user_id = int(p["sub"])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired MFA token")

    user: User | None = await session.get(User, user_id)
    if not user or getattr(user, "deleted_at", None):
        raise HTTPException(status_code=404, detail="User not found")
    if not getattr(user, "is_active", True):
        raise HTTPException(status_code=401, detail="User account is inactive")

    if not bool(getattr(user, "mfa_enabled", False)) or not _is_totp_ready(user):
        raise HTTPException(status_code=400, detail="MFA not enabled")

    code = _normalize_code(payload.code)
    ok, new_hashes = match_and_consume_backup_code(code, user.totp_backup_codes_hash or [])
    if not ok:
        await log_mfa_audit(
            session,
            user_id=user.id,
            action="mfa.challenge.backup.failed",
            ip=_client_ip(request),
            user_agent=_ua(request),
        )
        await session.commit()
        raise HTTPException(status_code=400, detail="Invalid backup code")

    await session.execute(update(User).where(User.id == user.id).values(totp_backup_codes_hash=new_hashes))

    sid = str(uuid.uuid4())

    # ✅ IMPORTANT: prevent auto-commit inside service
    await touch_session(
        session,
        user_id=int(user.id),
        session_id=sid,
        user_agent=_ua(request),
        ip=_client_ip(request),
        commit=False,
    )

    access_token, refresh_token = issue_token_pair(
        sub=str(user.id),
        sid=sid,
        email=user.email,
        name=user.name,
    )

    _apply_refresh_cookie(response, request, refresh_token)

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.challenge.backup.success",
        ip=_client_ip(request),
        user_agent=_ua(request),
    )

    await session.commit()
    return JSONResponse(
        content=BackupCodeChallengeResponse(access_token=access_token).model_dump()
    )


# -------------------------
# MANAGEMENT (Settings)
# -------------------------
@router.post("/disable")
@_rl(_mfa_limit_fallback("5/minute"))
async def disable_mfa(
    request: Request,
    payload: MfaDisableRequest,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    if not bool(getattr(user, "mfa_enabled", False)):
        raise HTTPException(status_code=400, detail="MFA is not enabled")

    if not getattr(user, "totp_secret_enc", None):
        raise HTTPException(status_code=400, detail="MFA secret missing; contact administrator")

    code = _normalize_code(payload.code)
    if not code:
        raise HTTPException(status_code=400, detail="Code is required")

    secret = decrypt_secret(user.totp_secret_enc)

    is_totp = verify_totp(secret, code)
    method = "totp"
    if not is_totp:
        ok, _new_hashes = match_and_consume_backup_code(code, user.totp_backup_codes_hash or [])
        if not ok:
            await log_mfa_audit(
                session,
                user_id=user.id,
                action="mfa.disable.failed",
                ip=_client_ip(request),
                user_agent=_ua(request),
            )
            await session.commit()
            raise HTTPException(status_code=400, detail="Invalid TOTP or backup code")
        method = "backup_code"

    await session.execute(
        update(User)
        .where(User.id == user.id)
        .values(
            mfa_enabled=False,
            totp_secret_enc=None,
            totp_confirmed_at=None,
            totp_backup_codes_hash=[],
        )
    )

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.disabled",
        ip=_client_ip(request),
        user_agent=_ua(request),
        metadata={"method": method},
    )
    await session.commit()

    return {"status": "ok", "detail": "MFA disabled"}


@router.get("/backup-codes", response_model=BackupCodeStatus)
@_rl(_mfa_limit_fallback("10/minute"))
async def get_backup_codes_status(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    if not (bool(getattr(user, "mfa_enabled", False)) and _is_totp_ready(user)):
        raise HTTPException(status_code=400, detail="MFA not enabled")

    hashes = user.totp_backup_codes_hash or []
    return BackupCodeStatus(
        total=BACKUP_CODES_COUNT,
        remaining=len(hashes),
        last_generated_at=user.totp_confirmed_at.isoformat() if user.totp_confirmed_at else None,
    )


@router.post("/backup-codes")
@_rl(_mfa_limit_fallback("3/minute"))
async def generate_backup_codes_ep(
    request: Request,
    payload: MfaDisableRequest,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    if not (bool(getattr(user, "mfa_enabled", False)) and _is_totp_ready(user)):
        raise HTTPException(status_code=400, detail="MFA not enabled")

    existing = user.totp_backup_codes_hash or []
    if len(existing) > 0:
        raise HTTPException(status_code=400, detail="Backup codes already exist. Use /regen to replace.")

    code = _normalize_code(payload.code)
    if not code:
        raise HTTPException(status_code=400, detail="Code is required")

    secret = decrypt_secret(user.totp_secret_enc)

    ok_totp = verify_totp(secret, code)
    ok_backup, _ = match_and_consume_backup_code(code, existing)
    if not ok_totp and not ok_backup:
        raise HTTPException(status_code=400, detail="Invalid TOTP or backup code")

    plains, hashes = generate_backup_codes(BACKUP_CODES_COUNT)
    await session.execute(update(User).where(User.id == user.id).values(totp_backup_codes_hash=hashes))

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.backup.generated",
        ip=_client_ip(request),
        user_agent=_ua(request),
    )
    await session.commit()

    return MfaVerifyResponse(enabled=True, backup_codes=plains).model_dump()


@router.post("/backup-codes/regen")
@_rl(_mfa_limit_fallback("3/minute"))
async def regenerate_backup_codes_ep(
    request: Request,
    payload: MfaDisableRequest,
    session: AsyncSession = Depends(get_async_session),
    user: User = Depends(get_current_user),
):
    if not (bool(getattr(user, "mfa_enabled", False)) and _is_totp_ready(user)):
        raise HTTPException(status_code=400, detail="MFA not enabled")

    code = _normalize_code(payload.code)
    if not code:
        raise HTTPException(status_code=400, detail="Code is required")

    secret = decrypt_secret(user.totp_secret_enc)

    ok_totp = verify_totp(secret, code)
    ok_backup, _new_hashes_after_consume = match_and_consume_backup_code(code, user.totp_backup_codes_hash or [])
    if not ok_totp and not ok_backup:
        raise HTTPException(status_code=400, detail="Invalid TOTP or backup code")

    plains, hashes = generate_backup_codes(BACKUP_CODES_COUNT)
    await session.execute(update(User).where(User.id == user.id).values(totp_backup_codes_hash=hashes))

    await log_mfa_audit(
        session,
        user_id=user.id,
        action="mfa.backup.regenerated",
        ip=_client_ip(request),
        user_agent=_ua(request),
        metadata={"proof": "totp" if ok_totp else "backup_code"},
    )
    await session.commit()

    return MfaVerifyResponse(enabled=True, backup_codes=plains).model_dump()
