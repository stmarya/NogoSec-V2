# app/workers/job_line.py


import time
from datetime import datetime, timezone
from typing import Any, Mapping


def utc_iso() -> str:
    # 2025-12-16T13:50:09.679007Z
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


class Timer:
    def __init__(self) -> None:
        self._t0 = time.monotonic()

    def ms(self) -> int:
        return int((time.monotonic() - self._t0) * 1000)


def _stringify(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    s = str(v)
    if " " in s or "\t" in s:
        # keep one-line, but still readable
        return '"' + s.replace('"', '\\"') + '"'
    return s


def format_kv(kv: Mapping[str, Any]) -> str:
    preferred = [
        "status",
        "run_id",
        "lookback_days",
        "batch",
        "days",
        "fetched",
        "scraped",
        "inserted",
        "updated",
        "skipped",
        "errors",
        "duration_ms",
    ]
    keys: list[str] = []
    for k in preferred:
        if k in kv and kv[k] is not None:
            keys.append(k)

    for k in sorted([k for k in kv.keys() if k not in keys and kv[k] is not None]):
        keys.append(k)

    parts: list[str] = []
    for k in keys:
        parts.append(f"{k}={_stringify(kv[k])}")
    return " ".join(parts)


def job_line(tag: str, **kv: Any) -> None:
    # Print (not logging) so output matches your [SCRAPER] style.
    print(f"[{tag}] {utc_iso()} {format_kv(kv)}")
