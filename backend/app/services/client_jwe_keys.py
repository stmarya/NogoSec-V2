import threading
import time
from typing import Any, Dict, Optional


_TTL_SECONDS = 60 * 60 * 12
_STORE: Dict[str, tuple[Dict[str, Any], float]] = {}
_LOCK = threading.Lock()


def _make_key(user_id: int, sid: str) -> str:
    return f"{int(user_id)}:{str(sid).strip()}"


def _prune_expired(now: Optional[float] = None) -> None:
    current = now or time.time()
    expired_keys = [k for k, (_, exp) in _STORE.items() if exp <= current]
    for k in expired_keys:
        _STORE.pop(k, None)


def set_client_jwe_key(user_id: int, sid: str, jwk: Dict[str, Any]) -> None:
    if not sid or not isinstance(jwk, dict):
        return
    key = _make_key(user_id, sid)
    exp = time.time() + _TTL_SECONDS
    with _LOCK:
        _prune_expired()
        _STORE[key] = (jwk, exp)


def get_client_jwe_key(user_id: int, sid: str) -> Optional[Dict[str, Any]]:
    if not sid:
        return None
    key = _make_key(user_id, sid)
    with _LOCK:
        _prune_expired()
        row = _STORE.get(key)
        if not row:
            return None
        return row[0]


def remove_client_jwe_key(user_id: int, sid: str) -> None:
    if not sid:
        return
    key = _make_key(user_id, sid)
    with _LOCK:
        _STORE.pop(key, None)
