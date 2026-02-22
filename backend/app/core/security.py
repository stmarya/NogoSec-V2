# backend/app/core/security.py


import json
import base64
import hashlib
from datetime import timedelta
from typing import Optional, Dict, Any

from jose import jwt, JWTError
from cryptography.fernet import Fernet  # type: ignore

from app.core.config import settings

# Single source of truth (new)
from app.security import (
    verify_password,         # noqa: F401
    get_password_hash,       # noqa: F401
    create_access_token as _create_access_token_new,
    create_refresh_token as _create_refresh_token_new,
    decode_access_token as _decode_access_token_new,
    decode_refresh_token as _decode_refresh_token_new,
)

__all__ = [
    "verify_password",
    "get_password_hash",
    "create_access_token",
    "create_refresh_token",
    "decode_access_token",
    "decode_refresh_token",
]

# -------------------------------------------------------------------
# Legacy (fallback) decoder support
# -------------------------------------------------------------------
def _issuer() -> str:
    return str(getattr(settings, "JWT_ISSUER", None) or "cti-app")


def _audience() -> str:
    return str(getattr(settings, "JWT_AUDIENCE", None) or "cti-frontend")


def _algorithm() -> str:
    alg = str(getattr(settings, "ALGORITHM", None) or "HS256").strip()
    if alg not in {"HS256", "HS384", "HS512", "RS256"}:
        raise RuntimeError("Unsupported JWT algorithm")
    return alg


def _signing_key_any() -> Any:
    """
    IMPORTANT:
    - settings.JWT_SIGNING_KEY dapat berupa bytes atau str.
    - Jangan cast ke str() kalau bytes, karena akan jadi "b'...'" dan merusak key.
    """
    key = getattr(settings, "JWT_SIGNING_KEY", None)
    if key is None:
        key = getattr(settings, "SECRET_KEY", None)

    if isinstance(key, (bytes, bytearray)):
        k = bytes(key)
        if not k:
            raise RuntimeError("JWT signing key is not configured")
        return k

    k = str(key or "").strip()
    if not k:
        raise RuntimeError("JWT signing key is not configured")
    if k.lower() in {"change-me", "changeme", "secret", "password"}:
        raise RuntimeError("JWT signing key is weak/placeholder; please configure a strong secret")
    return k


def _fernet_key() -> bytes:
    """
    Legacy encrypted payload uses Fernet key derived from signing key.
    Must match older behavior to decode existing tokens if any.
    """
    key = _signing_key_any()
    if isinstance(key, (bytes, bytearray)):
        secret_bytes = bytes(key)
    else:
        secret_bytes = str(key).encode("utf-8")
    digest = hashlib.sha256(secret_bytes).digest()
    return base64.urlsafe_b64encode(digest)


def _legacy_decode_encrypted(token: str, expected_type: str) -> Dict[str, Any]:
    """
    Decode old-format tokens that stored encrypted inner payload in claim 'data'.
    This is a fallback path only.
    """
    payload = jwt.decode(
        token,
        _signing_key_any(),
        algorithms=[_algorithm()],
        audience=_audience(),
        issuer=_issuer(),
        options={"verify_aud": True, "verify_iss": True},
    )

    # legacy outer payload includes 'data'
    data = payload.get("data")
    if not data:
        raise JWTError("legacy_missing_data")

    try:
        f = Fernet(_fernet_key())
        decrypted_bytes = f.decrypt(str(data).encode("utf-8"))
        inner = json.loads(decrypted_bytes)
        payload = inner
    except Exception:
        raise JWTError("legacy_decryption_failed")

    t = str(payload.get("type") or "").lower()
    if t != str(expected_type).lower():
        raise JWTError("wrong_token_type")

    return payload


# -------------------------------------------------------------------
# Public API (compat)
# -------------------------------------------------------------------
def create_access_token(
    *,
    subject: Optional[str] = None,
    sub: Optional[str] = None,
    expires_delta: Optional[timedelta] = None,
    expires_minutes: Optional[int] = None,
    extra_claims: Optional[Dict[str, Any]] = None,
    **claims: Any,
) -> str:
    """
    Compat wrapper:
    - old callers: create_access_token(subject="1", expires_delta=..., extra_claims={...})
    - new callers: create_access_token(sub="1", expires_minutes=30, sid=..., email=...)
    """
    uid = sub or subject
    if not uid:
        raise ValueError("subject/sub is required")

    merged: Dict[str, Any] = {}
    if extra_claims:
        merged.update(extra_claims)
    if claims:
        merged.update(claims)

    # expires handling
    if expires_delta is not None:
        return _create_access_token_new(sub=str(uid), expires_delta=expires_delta, **merged)

    if expires_minutes is not None:
        return _create_access_token_new(sub=str(uid), expires_minutes=int(expires_minutes), **merged)

    return _create_access_token_new(sub=str(uid), **merged)


def create_refresh_token(
    *,
    subject: Optional[str] = None,
    sub: Optional[str] = None,
    expires_delta: Optional[timedelta] = None,
    days: Optional[int] = None,
    extra_claims: Optional[Dict[str, Any]] = None,
    **claims: Any,
) -> str:
    """
    Compat wrapper:
    - Prefer days (matches app/security.py)
    - Keep expires_delta if some code still uses it (converted to days-ish).
    """
    uid = sub or subject
    if not uid:
        raise ValueError("subject/sub is required")

    merged: Dict[str, Any] = {}
    if extra_claims:
        merged.update(extra_claims)
    if claims:
        merged.update(claims)

    if days is not None:
        return _create_refresh_token_new(sub=str(uid), days=int(days), **merged)

    if expires_delta is not None:
        # convert timedelta seconds -> days (min 1 day)
        d = max(int(expires_delta.total_seconds() // 86400), 1)
        return _create_refresh_token_new(sub=str(uid), days=d, **merged)

    return _create_refresh_token_new(sub=str(uid), **merged)


def decode_access_token(token: str, verify_aud: bool = True, verify_iss: bool = True) -> Dict[str, Any]:
    """
    Primary: decode using app/security.py (plain JWT, strict iss/aud/exp/type)
    Fallback: try legacy encrypted token decode for older tokens.
    """
    try:
        # app/security.py already verifies aud/iss strictly (always), so params are informational.
        return _decode_access_token_new(token)
    except Exception:
        # legacy fallback (only if old tokens still exist)
        return _legacy_decode_encrypted(token, expected_type="access")


def decode_refresh_token(token: str, verify_aud: bool = True, verify_iss: bool = True) -> Dict[str, Any]:
    try:
        return _decode_refresh_token_new(token)
    except Exception:
        return _legacy_decode_encrypted(token, expected_type="refresh")
