# backend/main.py

import os
import asyncio
import importlib
import logging
import uuid
from pathlib import Path
from sqlalchemy import text

from dotenv import load_dotenv

# Load env as early as possible (avoid import-time config drift)
load_dotenv()

from fastapi import FastAPI, Request, HTTPException, status, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.httpsredirect import HTTPSRedirectMiddleware
from fastapi.exceptions import RequestValidationError
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException

from routes_health import router as routes_health_router

# Rate Limiting
considered_rate_limiting = True
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from app.core.limiter import limiter

from app.database import engine, Base, get_async_session

# Config single source of truth
from app.core.config import settings

# Import model modules so their tables register on the single Base
import app.tenant
import app.db_models
import app.models.user
import app.models_report


# -----------------------------------------------------------------------------
# Logging (safe, structured-ish)
# -----------------------------------------------------------------------------
def _env_str(name: str, default: str = "") -> str:
    v = os.getenv(name)
    return default if v is None else str(v)


LOG_LEVEL = _env_str("LOG_LEVEL", "info").strip().lower()
logging.basicConfig(
    level=getattr(logging, LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s %(levelname)s %(name)s - %(message)s",
)
log = logging.getLogger("cti.backend")


def _env_true(name: str, default: bool = False) -> bool:
    v = os.getenv(name)
    if v is None:
        return default
    return str(v).strip().lower() in {"1", "true", "yes", "y", "on"}


def _is_prod() -> bool:
    env = (os.getenv("ENV") or "development").strip().lower()
    return env in {"prod", "production"}


# Secure-by-default
ENABLE_API_DOCS = _env_true("ENABLE_API_DOCS", default=False)
DEBUG_ROUTES = _env_true("DEBUG_ROUTES", default=False)
ENABLE_HTTPS_REDIRECT = _env_true("ENABLE_HTTPS_REDIRECT", default=False)
STRICT_OPTIONAL_ROUTER_IMPORTS = _env_true("STRICT_OPTIONAL_ROUTER_IMPORTS", default=False)

IS_PROD = _is_prod()

# Docs Security (Bearer header)
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.core.security import decode_access_token
from app.services.sessions import assert_session_active
from jose import JWTError

docs_bearer = HTTPBearer(auto_error=False)


def _extract_sid_from_claims(claims: dict) -> str:
    for key in ("sid", "session_id", "sessionid"):
        value = claims.get(key)
        if value:
            return str(value)
    raise ValueError("missing sid")


async def check_docs_token(
    credentials: HTTPAuthorizationCredentials = Depends(docs_bearer),
    session=Depends(get_async_session),
):
    token = (credentials.credentials if credentials else "") or ""
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )
    try:
        claims = decode_access_token(token)
        uid = int(str(claims.get("sub") or ""))
        sid = _extract_sid_from_claims(claims)
        await assert_session_active(session, user_id=uid, session_id=sid)
        return token
    except (JWTError, ValueError, TypeError, HTTPException):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


# =========================
# Routers (core)
# =========================
# ✅ STRICT: only /api routers
from app.routes.auth_routes import router as auth_router


# =========================
# FastAPI app
# =========================
app = FastAPI(
    title="CTI App API",
    version="0.2",
    description="Backend untuk CTI App (Auth, CVE, Assets, Leaks, Intel, Ransomware).",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

# Keep track of router import errors (for debug)
app.state.router_import_errors = {}  # type: ignore[attr-defined]


def _import_track(module_name: str, router_name: str = "router"):
    try:
        mod = importlib.import_module(module_name)
        router = getattr(mod, router_name, None)
        if router is None:
            msg = f"Attribute '{router_name}' not found"
            app.state.router_import_errors[f"{module_name}:{router_name}"] = msg  # type: ignore[attr-defined]
            log.warning("Optional router missing attr: %s:%s -> %s", module_name, router_name, msg)
        return router
    except Exception as e:
        app.state.router_import_errors[f"{module_name}:{router_name}"] = repr(e)  # type: ignore[attr-defined]
        log.warning("Optional router import failed: %s:%s -> %s", module_name, router_name, repr(e))
        if STRICT_OPTIONAL_ROUTER_IMPORTS:
            raise
        return None


# Load optional routers (tracked)
# NOTE: compat routers are intentionally NOT loaded/included here
authsec_router = _import_track("app.routes.auth_security")
emailchange_router = _import_track("app.routes.auth_email_change")
agent_router = _import_track("app.routes.agent_routes")
audit_router = _import_track("app.routes.audit_routes")
auth_extra_router = _import_track("app.routes.auth_extra")
# user_settings_router = _import_track("app.routes.user_settings_routes")
from app.routes.user_settings_routes import router as user_settings_router
user_settings_router2 = _import_track("app.routes.user_settings")
notif_test_router = _import_track("app.routes.notifications_test")
profile_settings_router = _import_track("app.routes.profile_settings")

# ✅ you already updated prefix to /api/auth in this router
auth_sessions_router = _import_track("app.routes.auth_sessions")

user_notif_extra_router = _import_track("app.routes.user_notifications_extra")
auth_account_router = _import_track("app.routes.auth_account")
notify_router = _import_track("app.routes.notify_routes")
sessions_router = _import_track("app.routes.sessions")
auth_email_router = _import_track("app.routes.auth_email")
system_features_router = _import_track("app.routes.system_features_routes")

register_router = _import_track("app.routes.auth_register")
users_router = _import_track("app.routes.users_routes")
ransomware_router = _import_track("app.routes.ransomware_routes")

# IMPORTANT: Debug routes should NEVER be included in prod (guard below)
ransomware_debug_routes = _import_track("app.routes.ransomware_debug_routes", "router")

osint_draft_routes = _import_track("app.routes.osint_draft_routes")
osint_scraper_routes = _import_track("app.routes.osint_scraper_routes")
osint_generate_routes = _import_track("app.routes.osint_generate_routes")

tenant_router = _import_track("app.routes.tenant_routes")
notifications_router = _import_track("app.routes.notifications_routes")
asset_taxonomy_router = _import_track("app.routes.asset_taxonomy_routes")

# Assets
assets_router = _import_track("app.routes.asset_routes")
# ✅ legacy alias for FE fallback: /assets/*
assets_legacy_router = _import_track("app.routes.asset_routes", "legacy_router")

# Inventory
inventory_router = _import_track("app.routes.inventory_routes")

mfa_router = _import_track("app.routes.auth_mfa")

# CVEs
cves_router = _import_track("app.routes.cve_routes")
# ✅ legacy alias for FE fallback: /cves/*
cves_legacy_router = _import_track("app.routes.cve_routes", "legacy_router")

leaks_router = _import_track("app.routes.leaks_routes")
cve_enrich_router = _import_track("app.routes.cve_enrich_routes", "enrich_router")
reports_router = _import_track("app.routes.report_routes")
report_recap_router = _import_track("app.routes.report_recap_routes")
# reports_get = _import_track("app.routes.reports_get")  # Module missing
intel_router = _import_track("app.routes.intel_routes")
# tasks_router = _import_track("app.routes.tasks")  # Module missing
suggest_router = _import_track("app.routes.suggest")
report_trend = _import_track("app.routes.report_trend")
osint_articles_router = _import_track("app.routes.osint_articles")
osint_thumbs_router = _import_track("app.routes.osint_thumbnails")
partner_api_router = _import_track("app.routes.partner_api_routes")

# ❌ removed compat router:
# compat = _import_track("app.routes.compat")


# Manually add secured docs endpoints if enabled
if ENABLE_API_DOCS:
    from fastapi.openapi.docs import get_swagger_ui_html, get_redoc_html
    from fastapi.openapi.utils import get_openapi

    @app.get("/docs", include_in_schema=False)
    async def get_documentation(_: str = Depends(check_docs_token)):
        return get_swagger_ui_html(openapi_url="/openapi.json", title="CTI App API - Docs")

    @app.get("/redoc", include_in_schema=False)
    async def get_redoc_documentation(_: str = Depends(check_docs_token)):
        return get_redoc_html(openapi_url="/openapi.json", title="CTI App API - ReDoc")

    @app.get("/openapi.json", include_in_schema=False)
    async def get_open_api_endpoint(token: str = Depends(check_docs_token)):
        return get_openapi(title="CTI App API", version="0.2", routes=app.routes)


# =============================================================================
# Proxy headers (recommended behind reverse proxy)
# Must be registered BEFORE SlowAPI so real client IP is used by limiter key_func.
# =============================================================================
ENABLE_PROXY_HEADERS = _env_true("ENABLE_PROXY_HEADERS", default=True)
if ENABLE_PROXY_HEADERS:
    try:
        from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

        trusted_hosts = (os.getenv("PROXY_TRUSTED_HOSTS") or "*").strip() or "*"
        app.add_middleware(ProxyHeadersMiddleware, trusted_hosts=trusted_hosts)
    except Exception as e:
        log.warning("ProxyHeadersMiddleware not available: %r", e)


# =============================================================================
# Rate limiter setup
# =============================================================================
if bool(getattr(settings, "RATE_LIMIT_ENABLED", False)):
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
    app.add_middleware(SlowAPIMiddleware)
else:
    log.info("Rate limiting disabled (RATE_LIMIT_ENABLED=false).")


# =============================================================================
# SAFE Error Handling (Fix for Improper Error Handling)
# =============================================================================
def _safe_message_for_status(code: int) -> str:
    if code == 400:
        return "Bad request"
    if code == 401:
        return "Unauthorized"
    if code == 403:
        return "Forbidden"
    if code == 404:
        return "Resource not found"
    if code == 409:
        return "Conflict"
    if code == 422:
        return "Invalid request"
    if 400 <= code < 500:
        return "Request failed"
    return "Internal Server Error"


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException):
    err_id = str(uuid.uuid4())
    log.warning(
        "HTTPException %s %s status=%s error_id=%s detail=%r",
        request.method,
        request.url.path,
        getattr(exc, "status_code", None),
        err_id,
        getattr(exc, "detail", None),
    )
    code = int(getattr(exc, "status_code", 500) or 500)
    return JSONResponse(
        status_code=code,
        content={"detail": _safe_message_for_status(code), "error_id": err_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    err_id = str(uuid.uuid4())
    log.info(
        "ValidationError %s %s status=422 error_id=%s errors=%r",
        request.method,
        request.url.path,
        err_id,
        exc.errors(),
    )
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": "Invalid request", "error_id": err_id},
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    err_id = str(uuid.uuid4())
    log.exception(
        "Unhandled exception %s %s status=500 error_id=%s",
        request.method,
        request.url.path,
        err_id,
    )
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal Server Error", "error_id": err_id},
    )


# =============================================================================
# Security Headers Middleware (HARDENED for XSS)
# =============================================================================
def _build_api_csp(connect_src: str) -> str:
    # API backend: biasanya tidak butuh script/style/image dari luar.
    # Kalau nanti kamu serve docs / swagger (ENABLE_API_DOCS), tetap aman karena docs hanya di /docs + token gate.
    # Jika docs perlu CDN, tambahkan domainnya via env.
    return (
        "default-src 'none'; "
        "base-uri 'none'; "
        "frame-ancestors 'none'; "
        "form-action 'none'; "
        "object-src 'none'; "
        "script-src 'none'; "
        "style-src 'none'; "
        "img-src 'none'; "
        f"connect-src {connect_src}; "
        "upgrade-insecure-requests"
    )


CSP_CONNECT_SRC = (os.getenv("CSP_CONNECT_SRC") or "'self'").strip() or "'self'"
API_CSP = _build_api_csp(CSP_CONNECT_SRC)


class SecureHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)

        # Remove server header (defense-in-depth)
        if "server" in response.headers:
            del response.headers["server"]

        # Determine HTTPS
        is_https = (request.url.scheme == "https") or bool(ENABLE_HTTPS_REDIRECT) or bool(IS_PROD)
        if is_https:
            # preload optional (jangan pakai preload kalau belum daftar di browser preload list)
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        # Clickjacking & MIME sniff
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"

        # Referrer privacy
        response.headers["Referrer-Policy"] = "no-referrer"

        # Modern cross-origin hardening (safe default)
        response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
        response.headers["Cross-Origin-Resource-Policy"] = "same-site"
        # COEP bisa bikin beberapa integrasi pecah; default off (aktifkan via env jika siap)
        if _env_true("ENABLE_COEP", default=False):
            response.headers["Cross-Origin-Embedder-Policy"] = "require-corp"

        # Permissions policy
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"

        # CSP - ketat untuk API (mencegah browser mengeksekusi apapun jika salah content-type)
        response.headers["Content-Security-Policy"] = API_CSP

        # Optional: prevent caching pada endpoint auth/session/token/self-account sensitif
        # (tidak mengganggu endpoint data publik; hanya area identitas & sesi)
        path = request.url.path or ""
        sensitive_no_store_prefixes = (
            "/api/auth",
            "/api/sessions",
            "/api/users/me",
        )
        if path.startswith(sensitive_no_store_prefixes):
            response.headers["Cache-Control"] = "no-store"
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"

        return response


app.add_middleware(SecureHeadersMiddleware)

if ENABLE_HTTPS_REDIRECT:
    app.add_middleware(HTTPSRedirectMiddleware)

# TrustedHost (optional)
trusted_hosts_raw = (os.getenv("TRUSTED_HOSTS") or "").strip()
if trusted_hosts_raw:
    trusted_hosts = [h.strip() for h in trusted_hosts_raw.split(",") if h.strip()]
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=trusted_hosts)

from app.middleware.decryption import RequestDecryptionMiddleware
from app.core.encryption import ensure_keys_loaded

# Register Decryption Middleware (inside/before CORS)
app.add_middleware(RequestDecryptionMiddleware)

# -------------------------
# CORS (use settings/env, not hardcoded)
# -------------------------
origins = settings.cors_origins_list()
if not origins:
    origins = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

frontend_origin = (getattr(settings, "FRONTEND_ORIGIN", None) or "").strip()
if frontend_origin:
    origins.append(frontend_origin)

if not IS_PROD:
    origins.extend([
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ])

# dedupe while preserving order
seen_origins = set()
origins = [o for o in origins if not (o in seen_origins or seen_origins.add(o))]

allow_methods = (settings.CORS_METHODS or "GET,POST,PUT,DELETE,PATCH,OPTIONS,HEAD").split(",")
allow_methods = [m.strip() for m in allow_methods if m.strip()]

allow_headers = [h.strip() for h in (settings.CORS_HEADERS or "").split(",") if h.strip()]
if not allow_headers:
    allow_headers = ["*"]
else:
    required_headers = [
        "Authorization",
        "Content-Type",
        "X-Tenant",
        "X-Client",
        "X-Tenant-ID",
    ]
    existing = {h.lower() for h in allow_headers}
    for header in required_headers:
        if header.lower() not in existing:
            allow_headers.append(header)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=bool(settings.CORS_CREDENTIALS),
    allow_methods=allow_methods,
    allow_headers=allow_headers,
)

# -------------------------
# Static (STRICT)
# -------------------------
STATIC_DIR = Path("/app/static")
THUMB_DIR = STATIC_DIR / "thumbnails"
STATIC_DIR.mkdir(parents=True, exist_ok=True)
THUMB_DIR.mkdir(parents=True, exist_ok=True)

app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.get("/")
async def root():
    payload = {"message": "CTI App API is running"}
    if ENABLE_API_DOCS:
        payload["docs"] = "/docs"
    return payload


if DEBUG_ROUTES:

    @app.get("/__debug/router-imports", include_in_schema=False)
    async def debug_router_imports():
        return {"router_import_errors": getattr(app.state, "router_import_errors", {})}


# -------------------------
# Include routers (STRICT /api)
# -------------------------
for r in [
    authsec_router,
    emailchange_router,
    audit_router,
    auth_extra_router,
    user_settings_router,
    user_settings_router2,
    notif_test_router,
    profile_settings_router,
    auth_sessions_router,
    user_notif_extra_router,
    auth_account_router,
    sessions_router,
    auth_email_router,
    system_features_router,
    register_router,
    users_router,
    ransomware_router,
    osint_draft_routes,
    osint_scraper_routes,
    osint_generate_routes,
    agent_router,
]:
    if r:
        app.include_router(r)

# ✅ Debug routes ONLY when DEBUG_ROUTES enabled (never in prod by default)
if DEBUG_ROUTES and ransomware_debug_routes:
    app.include_router(ransomware_debug_routes)

if tenant_router:
    app.include_router(tenant_router)

app.include_router(routes_health_router)

if notifications_router:
    app.include_router(notifications_router)

if asset_taxonomy_router:
    app.include_router(asset_taxonomy_router)

# Canonical assets: /api/assets/*
if assets_router:
    app.include_router(assets_router)

# ✅ Legacy alias assets: /assets/*
if assets_legacy_router:
    app.include_router(assets_legacy_router)

if inventory_router:
    app.include_router(inventory_router)

# ✅ only /api/auth/*
app.include_router(auth_router)

if mfa_router:
    app.include_router(mfa_router)

# Canonical CVEs: /api/cves/*
if cves_router:
    app.include_router(cves_router)

# ✅ Legacy alias CVEs: /cves/*
if cves_legacy_router:
    app.include_router(cves_legacy_router)

if leaks_router:
    app.include_router(leaks_router)
if cve_enrich_router:
    app.include_router(cve_enrich_router)
if reports_router:
    app.include_router(reports_router, prefix="/api")
    app.include_router(reports_router)

if report_recap_router:
    app.include_router(report_recap_router)
    app.include_router(report_recap_router, include_in_schema=False)

# if reports_get:
#     app.include_router(reports_get)
if intel_router:
    app.include_router(intel_router)
# if tasks_router:
#     app.include_router(tasks_router)
if suggest_router:
    app.include_router(suggest_router)
if report_trend:
    app.include_router(report_trend)

if osint_articles_router:
    app.include_router(osint_articles_router)
if osint_thumbs_router:
    app.include_router(osint_thumbs_router)
if partner_api_router:
    app.include_router(partner_api_router)

# =========================
# Workers / schedulers
# =========================
WORKER_EMBEDDED_IN_API = _env_true("WORKER_EMBEDDED_IN_API", default=False)
ENABLE_OUTBOX_WORKER = _env_true("WORKER_ENABLE_OUTBOX", default=False)
ENABLE_RANSOMWARE_SYNC = _env_true("WORKER_ENABLE_RANSOMWARE_SYNC", default=False)
ENABLE_CVE_ENRICHMENT = _env_true("WORKER_ENABLE_CVE_ENRICHMENT", default=False)
ENABLE_OSINT_SCRAPER = _env_true("WORKER_ENABLE_OSINT_SCRAPER", default=False)
STARTUP_DB_REQUIRED = _env_true("STARTUP_DB_REQUIRED", default=IS_PROD)

try:
    from app.workers.outbox_worker import run_outbox_worker
except Exception as e:
    run_outbox_worker = None
    log.warning("outbox_worker not loaded: %r", e)

try:
    from app.workers.ransomware_live import schedule_ransomware_sync
except Exception as e:
    schedule_ransomware_sync = None
    log.warning("ransomware scheduler not loaded: %r", e)

try:
    from app.workers.nvd_refresh import schedule_cve_enrichment
except Exception as e:
    schedule_cve_enrichment = None
    log.warning("cve enrichment scheduler not loaded: %r", e)


def _get_int_env(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except Exception:
        return default


async def _ensure_assets_uuid_column(conn) -> None:
    # Keep internal int PK/FK, but ensure public UUID exists and auto-generated.
    await conn.execute(text("CREATE EXTENSION IF NOT EXISTS pgcrypto"))
    await conn.execute(text("ALTER TABLE public.assets ADD COLUMN IF NOT EXISTS uuid varchar(36)"))
    await conn.execute(
        text(
            """
            UPDATE public.assets
            SET uuid = gen_random_uuid()::text
            WHERE uuid IS NULL OR btrim(uuid) = ''
            """
        )
    )
    await conn.execute(
        text("ALTER TABLE public.assets ALTER COLUMN uuid SET DEFAULT gen_random_uuid()::text")
    )
    await conn.execute(text("ALTER TABLE public.assets ALTER COLUMN uuid SET NOT NULL"))
    await conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_assets_uuid ON public.assets(uuid)"))


async def _ensure_user_settings_integrity(conn) -> None:
    # user_settings should be one-row-per-user; dedupe first, then enforce uniqueness.
    await conn.execute(
        text(
            """
            DELETE FROM public.user_settings us
            USING (
                SELECT ctid
                FROM (
                    SELECT
                        ctid,
                        row_number() OVER (
                            PARTITION BY user_id
                            ORDER BY
                                updated_at DESC NULLS LAST,
                                created_at DESC NULLS LAST,
                                ctid DESC
                        ) AS rn
                    FROM public.user_settings
                ) ranked
                WHERE ranked.rn > 1
            ) dup
            WHERE us.ctid = dup.ctid
            """
        )
    )
    await conn.execute(
        text(
            "CREATE UNIQUE INDEX IF NOT EXISTS ux_user_settings_user_id ON public.user_settings(user_id)"
        )
    )


@app.on_event("startup")
async def on_startup():
    import string
    
    # Initialize Notification Tables (DDL)
    try:
        from app.notifications import create_notification_tables_if_needed
        await create_notification_tables_if_needed()
    except Exception as e:
        log.warning("Notification table init warning: %r", e)

    
    # Initialize RSA Keys
    try:
        ensure_keys_loaded()
        log.info("RSA Keys loaded/generated successfully.")
    except Exception as e:
        log.error(f"Failed to load keys: {e}")

    # JWT algorithm hardening: if using RS* algorithms, require keypair.
    try:
        alg = str(getattr(settings, "ALGORITHM", "HS256") or "HS256").upper().strip()
        if alg.startswith("RS"):
            priv = str(getattr(settings, "JWT_PRIVATE_KEY", None) or "").strip()
            pub = str(getattr(settings, "JWT_PUBLIC_KEY", None) or "").strip()
            if not priv or not pub:
                raise RuntimeError(
                    "FATAL: ALGORITHM is RS* but JWT_PRIVATE_KEY/JWT_PUBLIC_KEY not configured. "
                    "Run: python backend/scripts/generate_jwt_rs256_keys.py"
                )

            # Validate PEM format early (avoid jose JWSError at runtime)
            if "BEGIN" not in priv or "PRIVATE KEY" not in priv:
                raise RuntimeError("FATAL: JWT_PRIVATE_KEY is not a valid PEM private key")
            if "BEGIN" not in pub or "PUBLIC KEY" not in pub:
                raise RuntimeError("FATAL: JWT_PUBLIC_KEY is not a valid PEM public key")

            try:
                from cryptography.hazmat.primitives import serialization

                serialization.load_pem_private_key(priv.encode("utf-8"), password=None)
                serialization.load_pem_public_key(pub.encode("utf-8"))
            except Exception as e:
                raise RuntimeError(
                    "FATAL: Unable to parse JWT RS* PEM keys. "
                    "Ensure JWT_PRIVATE_KEY/JWT_PUBLIC_KEY are PEM strings (\n normalized)."
                ) from e
    except Exception:
        raise

    if IS_PROD:
        secret = str(settings.SECRET_KEY or "")
        weak_secrets = {"change-me", "secret", "password"}
        if secret in weak_secrets or len(secret) < 32:
            raise RuntimeError("FATAL: SECRET_KEY too weak for production.")

        has_lower = any(c in string.ascii_lowercase for c in secret)
        has_upper = any(c in string.ascii_uppercase for c in secret)
        has_digit = any(c in string.digits for c in secret)
        has_special = any(c in string.punctuation for c in secret)
        diversity_score = sum([has_lower, has_upper, has_digit, has_special])
        if diversity_score < 2:
            raise RuntimeError("FATAL: SECRET_KEY lacks character diversity for production.")

    try:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
            await _ensure_user_settings_integrity(conn)
            await _ensure_assets_uuid_column(conn)
        log.info("Database startup initialization completed.")
    except Exception as e:
        if STARTUP_DB_REQUIRED:
            raise RuntimeError(
                "FATAL: database not reachable during startup. "
                "Set STARTUP_DB_REQUIRED=false for local/dev graceful startup."
            ) from e
        log.warning(
            "Database init skipped (non-fatal): %r. "
            "App started in degraded mode; DB-backed endpoints may return errors until DB is reachable.",
            e,
        )

    if DEBUG_ROUTES:
        for r in app.router.routes:
            path = getattr(r, "path", getattr(r, "prefix", str(r)))
            methods = getattr(r, "methods", None)
            if methods:
                log.info("ROUTE: %-15s %s", ",".join(sorted(methods)), path)
            else:
                log.info("MOUNT: %s", path)

        errs = getattr(app.state, "router_import_errors", {})
        if errs:
            log.info("[DEBUG] Router import errors:")
            for k, v in errs.items():
                log.info("  - %s => %s", k, v)

    if not WORKER_EMBEDDED_IN_API:
        log.info(
            "Embedded workers disabled in API process (WORKER_EMBEDDED_IN_API=false). "
            "Run background jobs in dedicated worker container."
        )
        return

    log.info("Embedded workers enabled in API process (WORKER_EMBEDDED_IN_API=true).")

    if run_outbox_worker and ENABLE_OUTBOX_WORKER:
        app.state.outbox_task = asyncio.create_task(run_outbox_worker(poll_seconds=2.0))

    minutes = _get_int_env("OSINT_SCRAPER_EVERY_MINUTES", 0)
    if (
        ENABLE_OSINT_SCRAPER
        and minutes > 0
        and osint_scraper_routes
        and hasattr(osint_scraper_routes, "periodic_scrape_task")
    ):
        try:
            app.state.scrape_task = asyncio.create_task(
                osint_scraper_routes.periodic_scrape_task(app, every_minutes=minutes)  # type: ignore[attr-defined]
            )
        except Exception as e:
            log.warning("[SCRAPER] failed to schedule periodic task: %r", e)

    if schedule_ransomware_sync and ENABLE_RANSOMWARE_SYNC:
        try:
            schedule_ransomware_sync(app)
        except Exception as e:
            log.warning("[RANSOM] failed to schedule: %r", e)

    if schedule_cve_enrichment and ENABLE_CVE_ENRICHMENT:
        try:
            schedule_cve_enrichment(app)
        except Exception as e:
            log.warning("[CVE] failed to schedule: %r", e)


@app.on_event("shutdown")
async def on_shutdown():
    for key in ("outbox_task", "scrape_task", "cve_enrich_task"):
        t = getattr(app.state, key, None)
        if t:
            try:
                t.cancel()
            except Exception:
                pass

    sch = getattr(app.state, "scheduler", None)
    if sch:
        try:
            sch.shutdown(wait=False)
        except Exception:
            pass


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=os.getenv("HOST", "0.0.0.0"),
        port=int(os.getenv("PORT", "8000")),
        reload=os.getenv("RELOAD", "false").lower() in {"1", "true", "yes"},
        server_header=False,
    )
