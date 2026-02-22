# backend/app/core/limiter.py

import os
from typing import Optional, List

from slowapi import Limiter
from slowapi.util import get_remote_address


# -----------------------------------------------------------------------------
# Helpers: read config from settings/env (tolerant)
# -----------------------------------------------------------------------------
def _try_get_settings():
    try:
        from app.core.config import settings  # type: ignore
        return settings
    except Exception:
        return None


def _get_redis_storage_uri() -> Optional[str]:
    """
    Prefer settings.RATE_LIMIT_REDIS_URL, then env fallbacks.
    If None -> SlowAPI uses in-memory storage (OK for single worker).
    """
    settings = _try_get_settings()
    if settings is not None:
        v = getattr(settings, "RATE_LIMIT_REDIS_URL", None)
        if v:
            return str(v).strip() or None

    # Common env names people use
    return (
        os.getenv("RATE_LIMIT_REDIS_URL")
        or os.getenv("REDIS_URL")
        or None
    )


def _parse_default_limits() -> List[str]:
    """
    Read global default rate limit(s).
    Supports:
      - "200/minute"
      - "100/minute;1000/hour"
      - "100/minute, 1000/hour"
    """
    settings = _try_get_settings()

    raw = None
    if settings is not None:
        raw = getattr(settings, "RATE_LIMIT_DEFAULT", None)

    if not raw:
        raw = os.getenv("RATE_LIMIT_DEFAULT")

    # Final fallback (stricter protection against resource exhaustion)
    if not raw:
        return ["20/minute"]  # ✅ Reduced to 20 for stricter DoS protection

    s = str(raw).strip()
    if not s:
        return ["20/minute"]

    # allow separators ; or ,
    parts = []
    for chunk in s.replace(",", ";").split(";"):
        c = chunk.strip()
        if c:
            parts.append(c)

    return parts or ["20/minute"]


# -----------------------------------------------------------------------------
# Key derivation (tenant/user aware)
# -----------------------------------------------------------------------------
def _best_effort_user_id_from_request(request) -> Optional[str]:
    try:
        st = getattr(request, "state", None)
        if not st:
            return None

        for k in ("user_id", "sub", "uid"):
            v = getattr(st, k, None)
            if v:
                return str(v)

        u = getattr(st, "user", None)
        if u:
            if isinstance(u, dict):
                for k in ("id", "user_id", "sub", "uid"):
                    v = u.get(k)
                    if v:
                        return str(v)
            else:
                for k in ("id", "user_id", "sub", "uid"):
                    v = getattr(u, k, None)
                    if v:
                        return str(v)

        u2 = getattr(request, "user", None)
        if u2:
            if isinstance(u2, dict):
                for k in ("id", "user_id", "sub", "uid"):
                    v = u2.get(k)
                    if v:
                        return str(v)
            else:
                for k in ("id", "user_id", "sub", "uid"):
                    v = getattr(u2, k, None)
                    if v:
                        return str(v)

    except Exception:
        return None

    return None


def _best_effort_tenant_id_from_request(request) -> Optional[str]:
    try:
        st = getattr(request, "state", None)
        if st:
            for k in ("tenant_id", "tenant_slug"):
                v = getattr(st, k, None)
                if v:
                    return str(v)

            t = getattr(st, "tenant", None)
            if t:
                if isinstance(t, dict):
                    return str(t.get("id") or t.get("slug") or "") or None
                return str(getattr(t, "id", None) or getattr(t, "slug", None) or "") or None

        h = getattr(request, "headers", None)
        if h:
            v = h.get("x-tenant") or h.get("x-client")
            if v:
                return str(v)

    except Exception:
        return None

    return None


def _rate_limit_key(request) -> str:
    ip = get_remote_address(request) or "unknown"
    tenant = _best_effort_tenant_id_from_request(request)
    user_id = _best_effort_user_id_from_request(request)

    if tenant and user_id:
        return f"t:{tenant}|u:{user_id}"
    if user_id:
        return f"u:{user_id}"
    if tenant:
        return f"t:{tenant}|ip:{ip}"
    return f"ip:{ip}"


# -----------------------------------------------------------------------------
# Limiter instance
# -----------------------------------------------------------------------------
storage_uri = _get_redis_storage_uri()
default_limits = _parse_default_limits()

limiter = Limiter(
    key_func=_rate_limit_key,
    default_limits=default_limits,
    storage_uri=storage_uri,  # None => in-memory
)
