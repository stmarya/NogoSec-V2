import hashlib
import hmac
import json
from functools import lru_cache
from typing import Any, Dict, List, Optional, Set

from fastapi import Header, HTTPException, Request, Security, status
from fastapi.security import OAuth2PasswordBearer

from app.core.config import settings
from app.security import decode_token


_SCOPES: Dict[str, str] = {
    "cve:read": "Read CVE datasets",
    "asset:read": "Read asset datasets",
    "report:read": "Read report datasets",
}


partner_oauth2 = OAuth2PasswordBearer(
    tokenUrl="/api/partner/oauth/token",
    scopes=_SCOPES,
    auto_error=False,
)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Unauthorized",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _forbidden() -> HTTPException:
    return HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")


def _bad_request() -> HTTPException:
    return HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid request")


def _normalize_scopes(value: Any) -> Set[str]:
    if value is None:
        return set()
    if isinstance(value, str):
        return {item.strip() for item in value.replace(",", " ").split() if item.strip()}
    if isinstance(value, (list, tuple, set)):
        return {str(item).strip() for item in value if str(item).strip()}
    return set()


def _normalize_tenant_ids(value: Any) -> List[int]:
    if value is None:
        return []
    out: List[int] = []
    if isinstance(value, str):
        value = [v.strip() for v in value.split(",") if v.strip()]
    if not isinstance(value, (list, tuple, set)):
        return out
    for item in value:
        try:
            tenant_id = int(str(item).strip())
            if tenant_id >= 0:
                out.append(tenant_id)
        except Exception:
            continue
    return sorted(set(out))


def _sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _safe_compare_hex(secret: str, expected_hex: str) -> bool:
    actual = _sha256_hex(secret)
    return hmac.compare_digest(actual, expected_hex.strip().lower())


@lru_cache(maxsize=1)
def get_partner_clients() -> Dict[str, Dict[str, Any]]:
    raw = (settings.PARTNER_API_CLIENTS_JSON or "").strip()
    if not raw:
        return {}

    try:
        parsed = json.loads(raw)
    except Exception:
        return {}

    if not isinstance(parsed, list):
        return {}

    clients: Dict[str, Dict[str, Any]] = {}
    for item in parsed:
        if not isinstance(item, dict):
            continue

        client_id = str(item.get("client_id") or "").strip()
        if not client_id:
            continue

        secret_hash = str(item.get("client_secret_sha256") or "").strip().lower()
        plain_secret = str(item.get("client_secret") or "").strip()
        if not secret_hash and plain_secret:
            secret_hash = _sha256_hex(plain_secret)
        if not secret_hash:
            continue

        scopes = _normalize_scopes(item.get("scopes"))
        if not scopes:
            continue

        tenant_ids = _normalize_tenant_ids(item.get("tenant_ids"))
        active = bool(item.get("active", True))

        clients[client_id] = {
            "client_id": client_id,
            "secret_hash": secret_hash,
            "scopes": scopes,
            "tenant_ids": tenant_ids,
            "active": active,
        }

    return clients


def validate_partner_client(client_id: str, client_secret: str) -> Dict[str, Any]:
    clients = get_partner_clients()
    conf = clients.get(client_id)
    if not conf or not conf.get("active", False):
        raise _unauthorized()

    if not _safe_compare_hex(client_secret, str(conf.get("secret_hash") or "")):
        raise _unauthorized()

    return conf


def _claims_scopes(payload: Dict[str, Any]) -> Set[str]:
    scopes = _normalize_scopes(payload.get("scope"))
    if not scopes:
        scopes = _normalize_scopes(payload.get("scopes"))
    return scopes


def _claims_tenant_ids(payload: Dict[str, Any]) -> List[int]:
    return _normalize_tenant_ids(payload.get("tenant_ids"))


def require_partner_scopes(required_scopes: List[str]):
    needed = {s.strip() for s in required_scopes if s and s.strip()}

    async def _dep(
        request: Request,
        bearer_token: Optional[str] = Security(partner_oauth2),
    ) -> Dict[str, Any]:
        if not settings.PARTNER_API_ENABLED:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

        token = (bearer_token or "").strip()
        if not token:
            raise _unauthorized()

        try:
            claims = decode_token(token)
        except Exception:
            raise _unauthorized()

        if str(claims.get("type") or "").lower() != "partner_access":
            raise _unauthorized()

        client_id = str(claims.get("client_id") or "").strip()
        if not client_id:
            raise _unauthorized()

        clients = get_partner_clients()
        conf = clients.get(client_id)
        if not conf or not conf.get("active", False):
            raise _unauthorized()

        token_scopes = _claims_scopes(claims)
        if needed - token_scopes:
            raise _forbidden()

        conf_scopes = set(conf.get("scopes") or set())
        if token_scopes - conf_scopes:
            raise _forbidden()

        request.state.user_id = f"svc:{client_id}"
        request.state.partner_client_id = client_id
        request.state.partner_scopes = sorted(token_scopes)

        return {
            "client_id": client_id,
            "scopes": token_scopes,
            "tenant_ids": _claims_tenant_ids(claims),
            "claims": claims,
        }

    return _dep


def resolve_partner_tenant_id(
    principal: Dict[str, Any],
    x_tenant_id: Optional[str],
) -> int:
    allowed = sorted(set(int(x) for x in (principal.get("tenant_ids") or []) if int(x) >= 0))
    if not allowed:
        raise _forbidden()

    if x_tenant_id is not None and str(x_tenant_id).strip() != "":
        try:
            requested = int(str(x_tenant_id).strip())
        except Exception:
            raise _bad_request()
        if requested not in allowed:
            raise _forbidden()
        return requested

    if len(allowed) == 1:
        return allowed[0]

    raise _bad_request()


def get_partner_tenant_header(
    x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-ID"),
) -> Optional[str]:
    return x_tenant_id