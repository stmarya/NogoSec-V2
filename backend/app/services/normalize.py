import re
from typing import List, Tuple, Optional

SEV_RANK = {"critical": 4, "high": 3, "medium": 2, "low": 1}

def normalize_severity(sev_raw: Optional[str]) -> Optional[str]:
    if not sev_raw:
        return None
    parts = [p.strip().lower() for p in re.split(r"[,/;|\s]+", str(sev_raw)) if p.strip()]
    best = None
    best_rank = 0
    for p in parts:
        if p in SEV_RANK and SEV_RANK[p] > best_rank:
            best, best_rank = p, SEV_RANK[p]
    return best

ACTION_MAP = {
    "blocked": "block",
    "block": "block",
    "alert": "alert",
    "alerted": "alert",
    "dropped": "drop",
    "drop": "drop",
    "allow": "allow",
    "quarantined": "quarantine",
    "quarantine": "quarantine",
    "erase": "erase",
    "deleted": "erase",
}

def normalize_action(act_raw: Optional[str]) -> Tuple[Optional[str], List[str]]:
    if not act_raw:
        return None, []
    parts = [p.strip().lower() for p in re.split(r"[,/;|]+", str(act_raw)) if p.strip()]
    mapped = [ACTION_MAP.get(p, "other") for p in parts]
    primary = None
    for p in mapped:
        if p in ("block", "drop", "quarantine", "erase", "alert", "allow"):
            primary = p
            break
    return primary or (mapped[0] if mapped else None), list(dict.fromkeys(mapped))

def split_indicators(ip=None, dest_ip_raw=None, url=None, url_request_raw=None, hash_file=None):
    out = []
    if ip:
        out.append(("ip", ip, "source"))
    if dest_ip_raw:
        for v in re.split(r"[,\n;| ]+", dest_ip_raw):
            v = v.strip()
            if v:
                out.append(("dest_ip", v, "dest"))
    if url:
        out.append(("url", url, "request"))
    if url_request_raw:
        for u in re.split(r"[,\n;|]+", url_request_raw):
            u = u.strip()
            if u:
                out.append(("url", u, "request_extra"))
    if hash_file:
        out.append(("hash", hash_file, "file"))
    return out
