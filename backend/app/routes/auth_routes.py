# backend/app/routes/auth_routes.py

import os
import uuid
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional, Dict, Any, Tuple, List, Union, Callable, TypeVar, cast
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status, Response
from fastapi.responses import JSONResponse
from fastapi.encoders import jsonable_encoder
from fastapi.security import OAuth2PasswordRequestForm
from pydantic import BaseModel
from sqlalchemy import select, update, text, func, case
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.limiter import limiter
from app.core.security import (
    decode_access_token,
    decode_refresh_token,
    verify_password,
)
import json

# ✅ IMPORTANT: change-password needs hash_password
from app.security import (
    create_mfa_temp_token,
    hash_password,
    encrypt_jwe_with_public_jwk,
    create_access_token,
    create_refresh_token,
)
from app.services.client_jwe_keys import (
    get_client_jwe_key,
    remove_client_jwe_key,
    set_client_jwe_key,
)

from app.database import get_async_session
from app.deps.rbac import get_current_user
from app.deps.tenant import get_active_tenant
from app.models.user import User
from app.schemas.user import UserOut, UserOutSafe, ChangePasswordRequest
from app.services.rbac import get_user_role_and_permissions
from app.services.sessions import (
    touch_session,
    assert_session_active,
    revoke_session,
    revoke_other_sessions,
)

logger = logging.getLogger(__name__)

from app.core.encryption import get_public_key_dict

# ✅ STRICT: only /api/auth
router = APIRouter(prefix="/api/auth", tags=["Auth"])


# ============================================================
# Rate limiting helpers (auto from settings)
# ============================================================
F = TypeVar("F", bound=Callable[..., Any])


def _rl(limit: str) -> Callable[[F], F]:
    """
    Rate-limit decorator that becomes a no-op when RATE_LIMIT_ENABLED is false.
    """
    if bool(getattr(settings, "RATE_LIMIT_ENABLED", False)):
        return cast(Callable[[F], F], limiter.limit(limit))
    return cast(Callable[[F], F], lambda fn: fn)


def _auth_limit_fallback(default: str) -> str:
    v = getattr(settings, "RATE_LIMIT_AUTH", None)
    return str(v).strip() if v else default


@router.get("/public-key")
@_rl(_auth_limit_fallback("60/minute"))
async def get_public_key(request: Request):
    """ Returns the server's RSA Public Key (JWK) for request encryption. """
    return get_public_key_dict()


# ============================================================
# Auth policy
# ============================================================
LOCK_THRESHOLD = int(os.getenv("LOCK_THRESHOLD", "5"))
LOCK_MINUTES = int(os.getenv("LOCK_MINUTES", "15"))

REFRESH_COOKIE_NAME = "rt"

ACCESS_TOKEN_TTL_MIN = int(getattr(settings, "ACCESS_TOKEN_EXPIRE_MINUTES", 30))
REFRESH_TOKEN_TTL_DAYS = int(getattr(settings, "REFRESH_TOKEN_EXPIRE_DAYS", 7))


# ============================================================
# Response schemas
# ============================================================
class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class AccessTokenOnly(BaseModel):
    access_token: str
    token_type: str = "bearer"


class MfaRequiredResponse(BaseModel):
    mfa_required: bool = True
    mfa_token: str
    methods: List[str] = ["totp", "backup_code"]


LoginResponse = Union[AccessTokenOnly, MfaRequiredResponse]



class MembershipOut(BaseModel):
    id: int
    slug: str
    uuid: str  # Added UUID
    name: Optional[str] = None
    role: Optional[str] = None


class MeTenantsOut(BaseModel):
    memberships: List[MembershipOut]
    default_tenant_id: Optional[int] = None


class GoogleLoginRequest(BaseModel):
    id_token: str


class JweClientKeyIn(BaseModel):
    jwk: Dict[str, Any]


# ============================================================
# Internal helpers
# ============================================================
def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _unauthorized(detail: str = "Unauthorized") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def _extract_bearer_token(request: Request) -> str:
    auth = request.headers.get("authorization") or request.headers.get("Authorization") or ""
    auth = auth.strip()
    if not auth:
        raise _unauthorized("Missing authorization header")

    parts = auth.split()
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise _unauthorized("Invalid authorization header")

    return parts[1].strip()


def _extract_current_sid(request: Request) -> Optional[str]:
    try:
        raw = _extract_bearer_token(request)
        claims = decode_access_token(raw)
    except Exception:
        return None

    sid = claims.get("sid") or claims.get("session_id") or claims.get("sessionid")
    if not sid:
        return None
    return str(sid)


def _normalize_client_public_jwk(data: Dict[str, Any]) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise HTTPException(status_code=400, detail="Invalid client JWE key")

    kty = str(data.get("kty", "")).upper().strip()
    n = str(data.get("n", "")).strip()
    e = str(data.get("e", "")).strip()
    if kty != "RSA" or not n or not e:
        raise HTTPException(status_code=400, detail="Invalid client JWE key")

    normalized = {"kty": "RSA", "n": n, "e": e}
    kid = data.get("kid")
    if kid:
        normalized["kid"] = str(kid)
    return normalized


def _encrypt_for_client_or_plain(payload: Any, client_jwk: Optional[Dict[str, Any]]) -> Any:
    if not client_jwk:
        return payload
    try:
        return encrypt_jwe_with_public_jwk(payload, client_jwk)
    except Exception:
        logger.exception("Client JWE encryption failed; returning plaintext fallback.")
        return payload


def _get_client_ip(request: Request) -> Optional[str]:
    x_forwarded = request.headers.get("x-forwarded-for")
    if x_forwarded:
        return x_forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


def _get_user_agent(request: Request) -> Optional[str]:
    return request.headers.get("user-agent") or request.headers.get("User-Agent")


def _get_country(request: Request) -> Optional[str]:
    return request.headers.get("cf-ipcountry") or request.headers.get("x-geoip-country")


def _normalize_email(v: str) -> str:
    return (v or "").strip().lower()


def _refresh_cookie_path(_: Request) -> str:
    """
    IMPORTANT:
    Cookie must be sent to /api/auth/refresh and /api/auth/mfa/*.
    Safest is "/" (recommended).
    """
    try:
        p = str(settings.refresh_cookie_path)
        return p if p else "/"
    except Exception:
        return "/"


def _refresh_cookie_secure(request: Request) -> bool:
    try:
        sec = bool(settings.refresh_cookie_secure)
        if sec and request.url.scheme != "https":
            logger.warning("refresh_cookie_secure=True but scheme!=https; cookie may be dropped by browser.")
        return sec
    except Exception:
        return request.url.scheme == "https"


def _refresh_cookie_samesite() -> str:
    try:
        return str(settings.refresh_cookie_samesite or "lax")
    except Exception:
        return "lax"


def _env_true(name: str, default: bool = False) -> bool:
    v = os.getenv(name)
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


async def _lock_check(user: User) -> None:
    lu = getattr(user, "locked_until", None)
    if lu and isinstance(lu, datetime):
        try:
            if lu.tzinfo is None:
                lu = lu.replace(tzinfo=timezone.utc)
        except Exception:
            pass
        if lu > _now_utc():
            remaining = int((lu - _now_utc()).total_seconds() // 60) + 1
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Account temporarily locked. Try again in {remaining} minute(s).",
            )

    attempts = int(getattr(user, "failed_login_attempts", 0) or 0)
    if attempts >= LOCK_THRESHOLD and not lu:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account locked due to too many failed attempts. Please contact administrator.",
        )


async def _on_failed_login(session: AsyncSession, user: User) -> None:
    now = _now_utc()
    try:
        await session.execute(
            update(User)
            .where(User.id == user.id)
            .values(
                failed_login_attempts=User.failed_login_attempts + 1,
                locked_until=case(
                    (
                        (User.failed_login_attempts + 1 >= LOCK_THRESHOLD)
                        & ((User.locked_until.is_(None)) | (User.locked_until <= now)),
                        now + timedelta(minutes=LOCK_MINUTES),
                    ),
                    else_=User.locked_until,
                ),
            )
        )
        await session.commit()
    except Exception:
        await session.rollback()


async def _on_success_login(session: AsyncSession, user: User) -> None:
    try:
        await session.execute(
            update(User).where(User.id == user.id).values(failed_login_attempts=0, locked_until=None)
        )
        await session.commit()
    except Exception:
        await session.rollback()


def _login_history_entry(request: Request, *, success: bool, reason: Optional[str] = None) -> Dict[str, Any]:
    ts = _now_utc().isoformat()
    ip = _get_client_ip(request)
    ua = _get_user_agent(request)
    entry: Dict[str, Any] = {
        "ts": ts,
        "ip": ip,
        "device_ua": ua,
        "status": "success" if success else "failed",
        "success": bool(success),
    }
    c = _get_country(request)
    if c:
        entry["country"] = c
    if reason and not success:
        entry["reason"] = str(reason)[:200]
    return entry


# ============================================================
# Tenant helpers
# ============================================================
async def _default_tenant_for_user(session: AsyncSession, user_id: int) -> Optional[Dict[str, Any]]:
    row = (
        await session.execute(
            text(
                """
                SELECT us.default_tenant_id AS id, t.slug, t.uuid, t.name
                FROM user_settings us
                JOIN tenants t ON t.id = us.default_tenant_id
                WHERE us.user_id = :uid
                """
            ),
            {"uid": int(user_id)},
        )
    ).mappings().first()
    if not row:
        return None

    mem = (
        await session.execute(
            text(
                """
                SELECT role FROM tenant_memberships
                WHERE user_id = :uid AND tenant_id = :tid
                """
            ),
            {"uid": int(user_id), "tid": int(row["id"])},
        )
    ).first()
    if not mem:
        return None

    d = dict(row)
    d["role"] = mem[0]
    return d


async def _first_membership_with_priority(session: AsyncSession, user_id: int) -> Optional[Dict[str, Any]]:
    row = (
        await session.execute(
            text(
                """
                SELECT t.id, t.slug, t.uuid, t.name, tm.role
                FROM tenant_memberships tm
                JOIN tenants t ON t.id = tm.tenant_id
                WHERE tm.user_id = :uid
                ORDER BY CASE tm.role
                           WHEN 'owner'   THEN 1
                           WHEN 'admin'   THEN 2
                           WHEN 'manager' THEN 3
                           WHEN 'analyst' THEN 4
                           WHEN 'viewer'  THEN 5
                           ELSE 9
                         END,
                         t.slug ASC
                LIMIT 1
                """
            ),
            {"uid": int(user_id)},
        )
    ).mappings().first()
    return dict(row) if row else None


async def _list_user_memberships(session: AsyncSession, user_id: int) -> List[MembershipOut]:
    rows = (
        await session.execute(
            text(
                """
                SELECT t.id, t.slug, t.uuid, t.name, tm.role
                FROM tenant_memberships tm
                JOIN tenants t ON t.id = tm.tenant_id
                WHERE tm.user_id = :uid
                ORDER BY t.slug ASC
                """
            ),
            {"uid": int(user_id)},
        )
    ).mappings().all()
    return [
        MembershipOut(
            id=int(r["id"]),
            slug=str(r["slug"]),
            uuid=str(r["uuid"]),
            name=r["name"],
            role=r["role"],
        )
        for r in rows
    ]


async def _resolve_active_tenant_and_membership(
    request: Request, session: AsyncSession, user: User
) -> Tuple[Optional[Dict[str, Any]], Optional[bool]]:
    try:
        active = await get_active_tenant(request=request, session=session, user=user)
        if active:
            return (
                {
                    "id": int(active.get("id") or active.get("tenant_id")),
                    "slug": str(active.get("slug") or active.get("tenant_slug")),
                    "uuid": str(active.get("uuid") or ""), # UUID from helper if available
                    "name": str(active.get("name") or active.get("tenant_name")),
                    "role": str(active.get("role") or active.get("membership_role") or ""),
                },
                True,
            )
    except HTTPException as he:
        if he.status_code not in (400, 401, 403, 404):
            return (None, None)
    except Exception:
        return (None, None)

    try:
        d = await _default_tenant_for_user(session, int(user.id))
        if d:
            return (
                {"id": int(d["id"]), "slug": str(d["slug"]), "uuid": str(d.get("uuid") or ""), "name": str(d["name"]), "role": str(d.get("role") or "")},
                True,
            )
    except Exception as e:
        pass

    try:
        fm = await _first_membership_with_priority(session, int(user.id))
        if fm:
            return (
                {"id": int(fm["id"]), "slug": str(fm["slug"]), "uuid": str(fm.get("uuid") or ""), "name": str(fm["name"]), "role": str(fm.get("role") or "")},
                True,
            )
        return (None, False)
    except Exception:
        return (None, None)


# ============================================================
# CAPTCHA (Turnstile)
# ============================================================
def _captcha_enforced() -> bool:
    """
    Security-first policy:
    - CAPTCHA is always enforced by default.
    - Temporary bypass is allowed only in test env with explicit flag.
    """
    if settings.IS_TEST and _env_true("ALLOW_TEST_CAPTCHA_BYPASS", default=False):
        logger.warning("CAPTCHA bypass enabled for test environment via ALLOW_TEST_CAPTCHA_BYPASS=true")
        return False

    if _env_true("DISABLE_CAPTCHA", default=False):
        logger.warning("DISABLE_CAPTCHA is set but ignored for security hardening; CAPTCHA remains enforced")

    return True


def _expected_turnstile_hostname() -> Optional[str]:
    explicit = (os.getenv("TURNSTILE_EXPECTED_HOSTNAME") or "").strip().lower()
    if explicit:
        return explicit

    try:
        origin = (settings.FRONTEND_ORIGIN or "").strip()
        if origin:
            parsed = urlparse(origin)
            if parsed.hostname:
                return parsed.hostname.lower()
    except Exception:
        pass
    return None


async def verify_turnstile_token(token: str) -> bool:
    token_clean = str(token or "").strip()
    if not token_clean or len(token_clean) > 4096:
        return False

    secret = (os.getenv("TURNSTILE_SECRET_KEY") or "").strip()
    if not secret:
        logger.error("TURNSTILE_SECRET_KEY not set!")
        return False

    url = "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    async with httpx.AsyncClient() as client:
        try:
            payload = {
                "secret": secret,
                "response": token_clean,
            }
            resp = await client.post(url, data=payload, timeout=5.0)
            result = resp.json()
            if not result.get("success"):
                logger.warning(f"Turnstile verification failed: {result}")
                return False

            expected_host = _expected_turnstile_hostname()
            if expected_host:
                got_host = str(result.get("hostname") or "").strip().lower()
                if got_host != expected_host:
                    logger.warning("Turnstile hostname mismatch: expected=%s got=%s", expected_host, got_host)
                    return False

            expected_action = (os.getenv("TURNSTILE_EXPECTED_ACTION") or "login").strip().lower()
            if expected_action:
                got_action = str(result.get("action") or "").strip().lower()
                if got_action and got_action != expected_action:
                    logger.warning("Turnstile action mismatch: expected=%s got=%s", expected_action, got_action)
                    return False

            return True
        except Exception as e:
            logger.error(f"Turnstile connection error: {e}")
            return False


# ============================================================
# Password login
# ============================================================
@router.post("/login", response_model=None)
@_rl(_auth_limit_fallback("10/minute"))
async def login(
    request: Request,
    form_data: OAuth2PasswordRequestForm = Depends(),
    session: AsyncSession = Depends(get_async_session),
) -> Response:
    # Get form data (cached) to extract "captcha" field
    # OAuth2PasswordRequestForm consumes body, but Starlette caches it.
    form_values = await request.form()
    captcha_token = form_values.get("turnstile_response") or form_values.get("captcha")

    if _captcha_enforced():
        if not captcha_token:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing CAPTCHA in body. Please refresh and try again.")

        is_valid = await verify_turnstile_token(str(captcha_token))
        if not is_valid:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid CAPTCHA. Please try again.")

    ident = (form_data.username or "").strip()
    if not ident:
        raise _unauthorized("Incorrect username/email or password.")

    ident_l = ident.lower()

    stmt = (
        select(User)
        .where(User.deleted_at.is_(None))
        .where((User.username == ident) | (func.lower(User.email) == ident_l))
        .order_by(User.id.asc())
    )
    user: Optional[User] = (await session.execute(stmt)).scalars().first()

    if not user or not getattr(user, "is_active", True) or not getattr(user, "password_hash", None):
        raise _unauthorized("Incorrect username/email or password.")

    await _lock_check(user)

    if not verify_password(form_data.password, user.password_hash):
        try:
            await session.refresh(user)
            current_hist = list(user.login_history) if user.login_history else []
            current_hist.insert(0, _login_history_entry(request, success=False, reason="bad_password"))
            user.login_history = current_hist[:50]
            await session.commit()
        except Exception:
            await session.rollback()

        await _on_failed_login(session, user)
        raise _unauthorized("Incorrect username/email or password.")

    await _on_success_login(session, user)

    if bool(getattr(user, "mfa_enabled", False)) and getattr(user, "totp_confirmed_at", None):
        mfa_token = create_mfa_temp_token(sub=str(user.id))
        return JSONResponse(
            content=MfaRequiredResponse(mfa_token=mfa_token).model_dump(),
            status_code=200,
        )

    sid = str(uuid.uuid4())

    access = create_access_token(
        sub=str(user.id),
        expires_delta=timedelta(minutes=ACCESS_TOKEN_TTL_MIN),
        sid=sid,
    )
    refresh = create_refresh_token(sub=str(user.id), sid=sid)

    # ✅ sessions: commit boundary controlled here (commit=False)
    try:
        await touch_session(
            session,
            user_id=int(user.id),
            session_id=sid,
            user_agent=_get_user_agent(request),
            ip=_get_client_ip(request),
            commit=False,
        )

        # best-effort revoke others
        try:
            await revoke_other_sessions(session, user_id=int(user.id), current_session_id=sid, commit=False)
        except Exception:
            pass

        await session.commit()
    except Exception:
        await session.rollback()
        logger.exception("session write failed; refusing to issue tokens (fail-closed).")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Login temporarily unavailable. Please try again.")

    # login history / last login best-effort
    try:
        await session.refresh(user)
        current_hist = list(user.login_history) if user.login_history else []
        current_hist.insert(0, _login_history_entry(request, success=True))
        user.login_history = current_hist[:50]
        user.last_login_at = _now_utc()
        user.last_login_ip = _get_client_ip(request)
        c = _get_country(request)
        if c:
            user.country = c
        await session.commit()
    except Exception:
        await session.rollback()

    resp = JSONResponse(content=AccessTokenOnly(access_token=access).model_dump())
    resp.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh,
        httponly=True,
        secure=_refresh_cookie_secure(request),
        samesite=_refresh_cookie_samesite(),
        max_age=REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
        path=_refresh_cookie_path(request),
    )
    return resp


# ============================================================
# Change Password
# ============================================================
@router.post("/change-password")
@_rl(_auth_limit_fallback("20/minute"))
async def change_password(
    request: Request,
    payload: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    cur = (payload.current_password or "").strip()
    new = (payload.new_password or "").strip()

    if not cur or not new:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing current_password or new_password")

    if len(new) < 12:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must be at least 12 characters")

    if cur == new:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must be different from current password")

    if not getattr(current_user, "password_hash", None):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Password not set for this account")

    if not verify_password(cur, current_user.password_hash):
        raise _unauthorized("Current password is incorrect")

    try:
        current_user.password_hash = hash_password(new)
        await session.commit()
    except Exception:
        await session.rollback()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to update password")

    # best-effort: revoke other sessions
    try:
        raw = None
        try:
            raw = _extract_bearer_token(request)
        except Exception:
            raw = None

        if raw:
            claims = decode_access_token(raw)
            sid = claims.get("sid") or claims.get("session_id") or claims.get("sessionid")
            if sid:
                await revoke_other_sessions(session, user_id=int(current_user.id), current_session_id=str(sid), commit=False)
                await session.commit()
    except Exception:
        await session.rollback()

    return {"status": "ok"}


# ============================================================
# Google Sign-In
# ============================================================
try:
    from google.oauth2 import id_token as google_id_token  # type: ignore
    from google.auth.transport import requests as google_requests  # type: ignore
except Exception:  # pragma: no cover
    google_id_token = None
    google_requests = None


@router.post("/google", response_model=None)
@_rl(_auth_limit_fallback("10/minute"))
async def login_google(
    payload: GoogleLoginRequest,
    request: Request,
    session: AsyncSession = Depends(get_async_session),
) -> Response:
    if not google_id_token or not google_requests:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Google auth library is not available on server")

    id_token_raw = (payload.id_token or "").strip()
    if not id_token_raw:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Missing id_token")

    try:
        idinfo = google_id_token.verify_oauth2_token(
            id_token_raw,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
        )
    except Exception:
        raise _unauthorized("Invalid Google ID token")

    sub = str(idinfo.get("sub") or "").strip()
    email = _normalize_email(str(idinfo.get("email") or ""))
    email_verified = bool(idinfo.get("email_verified", False))
    name = idinfo.get("name") or None
    picture = idinfo.get("picture") or None
    aud = str(idinfo.get("aud") or "")

    expected_aud = str(getattr(settings, "GOOGLE_CLIENT_ID", "")).strip()
    if expected_aud and aud != expected_aud:
        raise _unauthorized("audience_mismatch")

    if not sub:
        raise _unauthorized("Invalid Google ID token")

    user: Optional[User] = (
        await session.execute(select(User).where(User.google_sub == sub, User.deleted_at.is_(None)))
    ).scalar_one_or_none()

    if not user and email:
        if not email_verified:
            raise _unauthorized("Email not verified")

        user = (
            await session.execute(select(User).where(func.lower(User.email) == email, User.deleted_at.is_(None)))
        ).scalar_one_or_none()
        if user:
            try:
                await session.execute(
                    update(User)
                    .where(User.id == user.id)
                    .values(
                        {
                            User.google_sub: sub,
                            User.provider: "google",
                            User.avatar_url: picture if picture else User.avatar_url,
                            User.name: name if name else User.name,
                            User.email: email,
                        }
                    )
                )
                await session.commit()
            except Exception:
                await session.rollback()

    if not user:
        raise _unauthorized("Account is not registered")

    if getattr(user, "deleted_at", None) or (hasattr(user, "is_active") and not user.is_active):
        raise _unauthorized("Unauthorized")

    await _lock_check(user)

    if bool(getattr(user, "mfa_enabled", False)) and getattr(user, "totp_confirmed_at", None):
        mfa_token = create_mfa_temp_token(sub=str(user.id))
        return JSONResponse(
            content=MfaRequiredResponse(mfa_token=mfa_token).model_dump(),
            status_code=200,
        )

    sid = str(uuid.uuid4())

    access = create_access_token(
        sub=str(user.id),
        expires_delta=timedelta(minutes=ACCESS_TOKEN_TTL_MIN),
        sid=sid,
    )
    refresh = create_refresh_token(sub=str(user.id), sid=sid)

    try:
        await touch_session(
            session,
            user_id=int(user.id),
            session_id=sid,
            user_agent=_get_user_agent(request),
            ip=_get_client_ip(request),
            commit=False,
        )
        await session.commit()
    except Exception:
        await session.rollback()
        logger.exception("touch_session failed (google); refusing to issue tokens (fail-closed).")
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Login temporarily unavailable. Please try again.")

    # best-effort history update
    try:
        await session.refresh(user)
        current_hist = list(user.login_history) if user.login_history else []
        current_hist.insert(0, _login_history_entry(request, success=True))
        user.login_history = current_hist[:50]
        user.last_login_at = _now_utc()
        user.last_login_ip = _get_client_ip(request)
        c = _get_country(request)
        if c:
            user.country = c
        await session.commit()
    except Exception:
        await session.rollback()

    resp = JSONResponse(content=AccessTokenOnly(access_token=access).model_dump())
    resp.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh,
        httponly=True,
        secure=_refresh_cookie_secure(request),
        samesite=_refresh_cookie_samesite(),
        max_age=REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60,
        path=_refresh_cookie_path(request),
    )
    return resp


# ============================================================
# Refresh
# ============================================================
@router.post("/refresh", response_model=None)
@_rl(_auth_limit_fallback("30/minute"))
async def refresh_token(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
) -> Response:
    raw = request.cookies.get(REFRESH_COOKIE_NAME)

    if not raw:
        try:
            raw = _extract_bearer_token(request)
        except Exception:
            raw = None

    if not raw:
        raise _unauthorized("Missing refresh token")

    try:
        claims = decode_refresh_token(raw)
    except Exception:
        raise _unauthorized("Invalid refresh token")

    sub = claims.get("sub")
    try:
        uid = int(str(sub))
    except Exception:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid subject")

    sid = claims.get("sid") or claims.get("session_id") or claims.get("sessionid")
    if not sid:
        raise _unauthorized("Invalid session")

    try:
        await assert_session_active(session, user_id=int(uid), session_id=str(sid))
    except Exception:
        raise _unauthorized("Unauthorized")

    user = await session.get(User, uid)
    if not user or getattr(user, "deleted_at", None) or (hasattr(user, "is_active") and not user.is_active):
        raise _unauthorized("Unauthorized")

    try:
        await touch_session(
            session,
            user_id=int(uid),
            session_id=str(sid),
            user_agent=_get_user_agent(request),
            ip=_get_client_ip(request),
            commit=False,
        )
        await session.commit()
    except Exception:
        await session.rollback()

    access = create_access_token(
        sub=str(uid),
        expires_delta=timedelta(minutes=ACCESS_TOKEN_TTL_MIN),
        sid=str(sid),
    )
    return JSONResponse(content=AccessTokenOnly(access_token=access).model_dump())


@router.post("/session/bootstrap-key", include_in_schema=False)
@_rl(_auth_limit_fallback("20/minute"))
async def register_client_jwe_key(
    request: Request,
    payload: JweClientKeyIn,
    current_user: User = Depends(get_current_user),
):
    sid = _extract_current_sid(request)
    if not sid:
        raise _unauthorized("Invalid session")

    jwk = _normalize_client_public_jwk(payload.jwk or {})

    set_client_jwe_key(int(current_user.id), sid, jwk)
    return {"status": "ok"}


# ============================================================
# Logout
# ============================================================
@router.post("/logout")
@_rl(_auth_limit_fallback("60/minute"))
async def logout(
    request: Request,
    session: AsyncSession = Depends(get_async_session),
    all_sessions: bool = False,
):
    uid: Optional[int] = None
    sid: Optional[str] = None

    # Prefer access token identity when available.
    try:
        raw_access = _extract_bearer_token(request)
    except Exception:
        raw_access = None

    if raw_access:
        try:
            claims = decode_access_token(raw_access)
            if str(claims.get("type", "")).lower() == "access":
                sub = claims.get("sub")
                access_sid = claims.get("sid") or claims.get("session_id") or claims.get("sessionid")
                if sub is not None:
                    uid = int(str(sub))
                if access_sid:
                    sid = str(access_sid)
        except Exception:
            # keep logout idempotent; we'll fallback to refresh cookie claims below
            pass

    # Fallback to refresh cookie identity so logout still works when access token expired.
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if raw_refresh:
        try:
            rclaims = decode_refresh_token(raw_refresh)
            rsub = rclaims.get("sub")
            rsid = rclaims.get("sid") or rclaims.get("session_id") or rclaims.get("sessionid")
            if uid is None and rsub is not None:
                uid = int(str(rsub))
            if not sid and rsid:
                sid = str(rsid)
        except Exception:
            # invalid refresh token still gets cleared client-side via delete_cookie
            pass

    if uid is not None and sid:
        try:
            await revoke_session(session, user_id=int(uid), session_id=str(sid), commit=False)
            if all_sessions:
                await revoke_other_sessions(session, user_id=int(uid), current_session_id=str(sid), commit=False)
            await session.commit()
            remove_client_jwe_key(int(uid), str(sid))
        except Exception:
            await session.rollback()
            raise HTTPException(status_code=500, detail="Failed to revoke session(s)")

    resp = JSONResponse(content={"status": "ok"})
    resp.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=_refresh_cookie_path(request),
        httponly=True,
        secure=_refresh_cookie_secure(request),
        samesite=_refresh_cookie_samesite(),
    )
    return resp


# ============================================================
# Me & RBAC
# ============================================================
@router.get("/me", response_model=UserOut)
async def read_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/rbac-me")
async def rbac_me(
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    rbac = await get_user_role_and_permissions(
        session,
        user_id=current_user.id,
        is_superuser=getattr(current_user, "is_superuser", False),
    )

    active_tenant, is_member = await _resolve_active_tenant_and_membership(request, session, current_user)

    user_payload = {
        "id": int(current_user.id),
        "username": getattr(current_user, "username", None),
        "name": getattr(current_user, "name", None),
        "is_active": bool(getattr(current_user, "is_active", True)),
        "is_totp_enabled": bool(getattr(current_user, "mfa_enabled", False)),
    }

    payload = {
        "user": user_payload,
        "role": rbac.role or "viewer",
        "permissions": rbac.permissions or [],
        "active_tenant": active_tenant,
        "is_tenant_member": is_member,
    }

    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(current_user.id), sid) if sid else None
    return _encrypt_for_client_or_plain(payload, client_jwk)


@router.get("/me-tenants")
async def me_tenants(
    request: Request,
    current_user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
):
    memberships = await _list_user_memberships(session, int(current_user.id))
    default_row = await _default_tenant_for_user(session, int(current_user.id))
    default_tid = int(default_row["id"]) if default_row else None
    
    payload = MeTenantsOut(memberships=memberships, default_tenant_id=default_tid)
    
    # -- ENCRYPTION LOGIC --
    sid = _extract_current_sid(request)
    client_jwk = get_client_jwe_key(int(current_user.id), sid) if sid else None
    encrypted_or_plain = _encrypt_for_client_or_plain(payload, client_jwk)
    if isinstance(encrypted_or_plain, dict) and "enc" in encrypted_or_plain:
        return encrypted_or_plain
    return payload.model_dump()
