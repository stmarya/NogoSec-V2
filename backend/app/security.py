# app/security.py


from datetime import datetime, timedelta, timezone
from typing import Optional, Any, Dict, Tuple
from uuid import uuid4

from jose import jwt
from passlib.context import CryptContext
from jwcrypto import jwk, jwe
from jwcrypto.common import json_encode
from fastapi.encoders import jsonable_encoder
import json
import hashlib
import base64

from app.core.config import settings


# ===================== JWT claim hardening =====================
_SENSITIVE_CLAIM_KEYS_EXACT = {
    # common secret/config names
    "secret",
    "secret_key",
    "private_key",
    "jwt_secret",
    "jwt_signing_key",
    "database_url",
    "dsn",
    "client_secret",
    "api_key",
    "apikey",
    "password",
    "passphrase",
    "telegram_bot_token",
    "google_client_secret",
}

_SENSITIVE_CLAIM_KEY_SUBSTRINGS = (
    "secret",
    "private_key",
    "password",
    "passphrase",
    "database_url",
    "client_secret",
    "bot_token",
)


def _validate_custom_claims(claims: Dict[str, Any]) -> None:
    """Prevent accidentally embedding sensitive config/secrets into JWT claims.

    JWT is signed, not encrypted; anyone holding it can base64url-decode the payload.
    This validation is defensive so future callers cannot pass secrets/config via **claims.
    """

    if not claims:
        return

    # Size cap: avoid huge claims and reduce accidental data leakage.
    # Keep this generous enough for partner tokens (scopes/tenant_ids lists) but
    # small enough to discourage embedding configs.
    try:
        raw = json.dumps(jsonable_encoder(claims), ensure_ascii=False, separators=(",", ":"))
        if len(raw.encode("utf-8")) > 8192:
            raise ValueError("JWT custom claims too large")
    except ValueError:
        raise
    except Exception:
        # If claims cannot be safely serialized, refuse to issue token.
        raise ValueError("Invalid JWT custom claims")

    for key in list(claims.keys()):
        k = str(key).strip().lower()
        if not k:
            raise ValueError("Invalid JWT claim key")
        if k in _SENSITIVE_CLAIM_KEYS_EXACT:
            raise ValueError("Sensitive configuration must not be stored in JWT claims")
        for frag in _SENSITIVE_CLAIM_KEY_SUBSTRINGS:
            if frag in k:
                raise ValueError("Sensitive configuration must not be stored in JWT claims")

# ===================== Password helpers =====================
_pwd_ctx = CryptContext(schemes=["bcrypt"], deprecated="auto")


def get_password_hash(password: str) -> str:
    return _pwd_ctx.hash(password)


def hash_password(plain: str) -> str:
    return get_password_hash(plain)


def verify_password(plain: str, hashed: str) -> bool:
    try:
        return _pwd_ctx.verify(plain, hashed)
    except Exception:
        return False


# ===================== JWT core helpers =====================
def _now_utc() -> datetime:
    return datetime.now(tz=timezone.utc)


def _signing_key() -> str:
    return getattr(settings, "JWT_SIGNING_KEY", None) or settings.SECRET_KEY


def _jwt_algorithm() -> str:
    return str(getattr(settings, "ALGORITHM", "HS256") or "HS256").upper().strip()


def _is_asymmetric_alg() -> bool:
    return _jwt_algorithm().startswith("RS")


def _encode_headers() -> Optional[Dict[str, Any]]:
    kid = getattr(settings, "JWT_KID", None)
    if kid is None:
        return None
    kid_s = str(kid).strip()
    if not kid_s:
        return None
    return {"kid": kid_s}


def _signing_key_for_encode() -> Any:
    if not _is_asymmetric_alg():
        return _signing_key()

    priv = str(getattr(settings, "JWT_PRIVATE_KEY", None) or "").strip()
    if not priv:
        raise RuntimeError("JWT_PRIVATE_KEY must be configured for RS* algorithms")
    if "BEGIN" not in priv or "PRIVATE KEY" not in priv:
        raise RuntimeError("JWT_PRIVATE_KEY is not a valid PEM private key")
    return priv


def _public_keys_for_verify() -> Dict[str, str]:
    """Return mapping kid->public_key (PEM). If no kid known, use "" key."""
    out: Dict[str, str] = {}

    raw_json = str(getattr(settings, "JWT_PUBLIC_KEYS_JSON", None) or "").strip()
    if raw_json:
        try:
            parsed = json.loads(raw_json)
            if isinstance(parsed, dict):
                for k, v in parsed.items():
                    kk = str(k or "").strip()
                    vv = str(v or "").strip()
                    if kk and vv:
                        out[kk] = vv
            elif isinstance(parsed, list):
                for item in parsed:
                    if not isinstance(item, dict):
                        continue
                    kk = str(item.get("kid") or "").strip()
                    vv = str(item.get("public_key") or item.get("public") or "").strip()
                    if kk and vv:
                        out[kk] = vv
        except Exception:
            # ignore invalid JSON; fallback to single key
            pass

    single = str(getattr(settings, "JWT_PUBLIC_KEY", None) or "").strip()
    if single:
        if "BEGIN" in single and "PUBLIC KEY" in single:
            out.setdefault("", single)
        else:
            # keep it out; callers will raise when RS* is enabled
            pass

    return out


def _verify_key_for_decode(token: str) -> Any:
    if not _is_asymmetric_alg():
        return _signing_key()

    keys = _public_keys_for_verify()
    if not keys:
        raise RuntimeError("JWT_PUBLIC_KEY (or JWT_PUBLIC_KEYS_JSON) must be configured for RS* algorithms")

    try:
        hdr = jwt.get_unverified_header(token) or {}
        kid = str(hdr.get("kid") or "").strip()
        if kid and kid in keys:
            return keys[kid]
    except Exception:
        pass

    return keys.get("") or next(iter(keys.values()))


def _issuer() -> str:
    return settings.JWT_ISSUER or "cti-app"


def _audience() -> str:
    return settings.JWT_AUDIENCE or "cti-frontend"


def _clean_sid(value: Any) -> Optional[str]:
    if value is None:
        return None
    s = str(value).replace("\x00", "").strip()
    if not s:
        return None
    # keep it bounded (align with sessions.py)
    if len(s) > 128:
        s = s[:128]
    return s


def _ensure_sid(claims: Dict[str, Any]) -> str:
    """
    Ensure we always carry a stable session identifier 'sid'.
    - If caller provided sid/session_id/sessionid, normalize to sid
    - Else generate a new sid (uuid4)
    """
    for k in ("sid", "session_id", "sessionid"):
        v = _clean_sid(claims.get(k))
        if v:
            claims["sid"] = v
            return v

    # generate
    sid = str(uuid4())
    claims["sid"] = sid
    return sid


def _base_payload(*, sub: str, minutes: int, token_type: str, **claims: Any) -> Dict[str, Any]:
    now = _now_utc()
    payload: Dict[str, Any] = {
        "jti": str(uuid4()),
        "sub": sub,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=minutes)).timestamp()),
        "iss": _issuer(),
        "aud": _audience(),
        "type": token_type,
    }
    if claims:
        # allow overwrite jti if explicitly provided
        if "jti" in claims and claims["jti"]:
            payload["jti"] = claims["jti"]
        payload.update(claims)
    return payload


# ===================== Access / Refresh =====================
def create_access_token(
    *,
    sub: Optional[str] = None,
    subject: Optional[str] = None,
    expires_minutes: Optional[int] = None,
    expires_delta: Optional[timedelta] = None,
    **claims: Any,
) -> str:
    uid = sub or subject
    if not uid:
        raise ValueError("sub/subject is required")

    if expires_delta is not None:
        minutes = max(int(expires_delta.total_seconds() // 60), 1)
    else:
        minutes = int(expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)

    _validate_custom_claims(claims)

    # ensure sid for access tokens (required by session enforcement)
    _ensure_sid(claims)

    payload = _base_payload(sub=uid, minutes=minutes, token_type="access", **claims)
    return jwt.encode(
        payload,
        _signing_key_for_encode(),
        algorithm=_jwt_algorithm(),
        headers=_encode_headers(),
    )


def create_refresh_token(*, sub: str, days: Optional[int] = None, **claims: Any) -> str:
    """
    Refresh token should carry 'sid' to support server-side session revocation checks.
    """
    d = int(days or getattr(settings, "REFRESH_TOKEN_EXPIRE_DAYS", 7))
    now = _now_utc()

    _validate_custom_claims(claims)

    # ensure sid for refresh tokens too (so /refresh can validate session)
    _ensure_sid(claims)

    payload: Dict[str, Any] = {
        "jti": str(uuid4()),
        "sub": sub,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=d)).timestamp()),
        "iss": _issuer(),
        "aud": _audience(),
        "type": "refresh",
    }
    if claims:
        if "jti" in claims and claims["jti"]:
            payload["jti"] = claims["jti"]
        payload.update(claims)

    return jwt.encode(
        payload,
        _signing_key_for_encode(),
        algorithm=_jwt_algorithm(),
        headers=_encode_headers(),
    )


def issue_token_pair(*, sub: str, **claims: Any) -> Tuple[str, str]:
    """
    Issue (access, refresh) tokens.
    Ensures 'sid' exists and is shared across both tokens.
    """
    # normalize/ensure sid once so both tokens share it
    _ensure_sid(claims)

    access = create_access_token(sub=sub, **claims)
    refresh = create_refresh_token(sub=sub, **claims)
    return access, refresh


def decode_token(token: str) -> Dict[str, Any]:
    return jwt.decode(
        token,
        _verify_key_for_decode(token),
        algorithms=[_jwt_algorithm()],
        audience=_audience(),
        issuer=_issuer(),
        options={
            "verify_signature": True,
            "verify_aud": True,
            "verify_exp": True,
            "verify_iss": True,
        },
    )


def decode_access_token(token: str) -> Dict[str, Any]:
    payload = decode_token(token)
    if payload.get("type") != "access":
        raise ValueError("Invalid token type (expected 'access')")
    return payload


def decode_refresh_token(token: str) -> Dict[str, Any]:
    payload = decode_token(token)
    if payload.get("type") != "refresh":
        raise ValueError("Invalid token type (expected 'refresh')")
    return payload


# ===================== MFA temporary token =====================
def create_mfa_temp_token(*, sub: str, ttl_seconds: Optional[int] = None, **claims: Any) -> str:
    ttl = int(ttl_seconds or getattr(settings, "MFA_TOKEN_TTL_SECONDS", 300))
    now = _now_utc()
    _validate_custom_claims(claims)

    payload: Dict[str, Any] = {
        "jti": str(uuid4()),
        "sub": sub,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl)).timestamp()),
        "iss": _issuer(),
        "aud": _audience(),
        "type": "mfa",
    }
    if claims:
        if "jti" in claims and claims["jti"]:
            payload["jti"] = claims["jti"]
        payload.update(claims)

    return jwt.encode(
        payload,
        _signing_key_for_encode(),
        algorithm=_jwt_algorithm(),
        headers=_encode_headers(),
    )


def decode_mfa_temp_token(token: str) -> Dict[str, Any]:
    payload = decode_token(token)
    if payload.get("type") != "mfa":
        raise ValueError("Invalid token type (expected 'mfa')")
    return payload


# ===================== Password reset token =====================
def create_password_reset_token(*, sub: str, expires_minutes: Optional[int] = None, **claims: Any) -> str:
    exp_min = int(expires_minutes or getattr(settings, "RESET_TOKEN_TTL_MINUTES", 30))
    _validate_custom_claims(claims)
    payload = _base_payload(sub=sub, minutes=exp_min, token_type="reset", **claims)
    return jwt.encode(
        payload,
        _signing_key_for_encode(),
        algorithm=_jwt_algorithm(),
        headers=_encode_headers(),
    )



def decode_password_reset_token(token: str) -> Dict[str, Any]:
    payload = decode_token(token)
    if payload.get("type") != "reset":
        raise ValueError("Invalid token type (expected 'reset')")
    return payload


# ===================== JWE Encryption Helper =====================
def encrypt_jwe(payload: Any) -> Dict[str, str]:
    """
    Encrypts any payload using JWE (AES-256-GCM) with key derived from SECRET_KEY.
    Returns: {"enc": "eyJ..."}
    """
    # 1. Serialize/Normalize payload (handle datetime, UUID, etc)
    # jsonable_encoder converts to basic python types (str, int, dict, list)
    normalized = jsonable_encoder(payload)
    
    # 2. Dump to JSON string
    json_str = json.dumps(normalized)
    
    # 3. Derive Key
    # Use FRONTEND_CRYPTO_KEY if available, else fallback to SECRET_KEY
    import os
    key_material = os.getenv("FRONTEND_CRYPTO_KEY") or settings.SECRET_KEY
    raw_key = hashlib.sha256(key_material.encode()).digest()
    k_b64 = base64.urlsafe_b64encode(raw_key).decode('utf-8').rstrip('=')

    key = jwk.JWK(kty='oct', k=k_b64)
    
    # 4. Encrypt (Direct Encryption with A256GCM)
    jwetoken = jwe.JWE(
        json_str.encode('utf-8'),
        json_encode({"alg": "dir", "enc": "A256GCM"})
    )
    jwetoken.add_recipient(key)
    encrypted_token = jwetoken.serialize(compact=True)
    
    return {"enc": encrypted_token}


def encrypt_jwe_with_public_jwk(payload: Any, public_jwk: Dict[str, Any]) -> Dict[str, str]:
    """
    Encrypt payload using client RSA public JWK (asymmetric JWE).
    Returns: {"enc": "<compact-jwe>"}
    """
    normalized = jsonable_encoder(payload)
    json_str = json.dumps(normalized)

    key = jwk.JWK(**public_jwk)
    jwetoken = jwe.JWE(
        json_str.encode("utf-8"),
        json_encode({"alg": "RSA-OAEP-256", "enc": "A256GCM"}),
    )
    jwetoken.add_recipient(key)
    encrypted_token = jwetoken.serialize(compact=True)

    return {"enc": encrypted_token}
