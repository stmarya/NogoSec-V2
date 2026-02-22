# app/providers/utils.py
import os
import random
from typing import List, Optional

def _split_keys(raw: Optional[str]) -> List[str]:
    if not raw:
        return []
    # dukung pemisah koma atau titik-koma
    parts = [p.strip() for p in raw.replace(";", ",").split(",")]
    return [p for p in parts if p]

def pick_key(env_name: str) -> Optional[str]:
    """
    Ambil satu key acak dari ENV, mendukung banyak key dipisah koma.
    """
    keys = _split_keys(os.getenv(env_name))
    return random.choice(keys) if keys else None

def pick_keys(env_name: str) -> List[str]:
    """
    Ambil semua key dalam bentuk list (urut), untuk rotasi manual (failover).
    """
    return _split_keys(os.getenv(env_name))

import ipaddress

def is_safe_ip(ip: str) -> bool:
    """
    Return True jika IP public/global aman untuk di-scan.
    Block: Private, Loopback, LinkLocal, Multicast, Reserved.
    """
    try:
        obj = ipaddress.ip_address(ip)
        if not obj.is_global:
            return False
        if obj.is_private:
            return False
        if obj.is_loopback:
            return False
        if obj.is_link_local:
            return False
        if obj.is_multicast:
            return False
        if obj.is_reserved:
            return False
        return True
    except ValueError:
        return False
