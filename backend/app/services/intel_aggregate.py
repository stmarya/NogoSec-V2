# app/services/intel_aggregate.py

from collections import Counter
from typing import Any, Dict, List, Optional

VALID_VERDICTS = {"malicious", "suspicious", "clean"}

def compute_risk(reports: Optional[List[Dict[str, Any]]]) -> Dict[str, Any]:
    """
    Hitung risk dengan mengabaikan provider OFFLINE/UNKNOWN:
    - OFFLINE: r.get("ok") is False
    - UNKNOWN: verdict tidak termasuk {malicious, suspicious, clean}
    """
    usable: List[Dict[str, Any]] = []
    for r in (reports or []):
        v = str(r.get("verdict", "")).lower()
        if r.get("ok", True) is False:
            continue
        if v not in VALID_VERDICTS:
            continue
        usable.append(r)

    total_all = len(reports or [])
    if not usable:
        return {
            "label": "unknown",
            "score": 0,
            "distribution": {
                "malware": 0,
                "suspicious": 0,
                "clean": 0,
                "considered": 0,
                "total": total_all,
            },
            "suggested_label": None,
        }

    verdicts = [str(r.get("verdict", "")).lower() for r in usable]
    counts = Counter(verdicts)
    total = len(usable)

    m = counts.get("malicious", 0)
    s = counts.get("suspicious", 0)
    c = counts.get("clean", 0)

    # Skor 0..100: malicious bobot 1.0, suspicious bobot 0.5
    score = round(100 * (m + 0.5 * s) / total)

    # Label rule-of-thumb (selaras dengan frontend)
    if (m / total) >= 0.20 or score >= 60:
        label = "malicious"
    elif m > 0 or (s / total) >= 0.05:
        label = "suspicious"
    elif m == 0 and s == 0 and (c / total) >= 0.95:
        label = "clean"
    else:
        label = "unknown"

    # Suggested label (opsional) dari VT bila ada
    suggested_label = None
    try:
        vt = next((r for r in (reports or []) if r.get("provider") == "virustotal"), None)
        if vt:
            attrs = (((vt.get("raw") or {}).get("data") or {}).get("attributes") or {})
            suggested_label = ((attrs.get("popular_threat_classification") or {}).get("suggested_threat_label"))
    except Exception:
        pass

    return {
        "label": label,
        "score": int(score),
        "distribution": {
            "malware": 100 * m / total,
            "suspicious": 100 * s / total,
            "clean": 100 * c / total,
            "considered": total,
            "total": total_all,
        },
        "suggested_label": suggested_label,
    }
