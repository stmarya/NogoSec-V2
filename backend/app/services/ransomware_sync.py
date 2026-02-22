# app/services/ransomware_sync.py


import json
from datetime import datetime, date, timezone, timedelta
from typing import Any, Dict, List, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.integrations.ransomware_live_client import RansomwareLiveClient


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _parse_dt(value: Optional[str]) -> Optional[datetime]:
    if not value:
        return None
    s = str(value).strip()
    if not s:
        return None

    try:
        dt = datetime.fromisoformat(s)
    except Exception:
        try:
            dt = datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
        except Exception:
            return None

    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _normalize_infostealer(info: Any) -> Optional[str]:
    if info is None or info == "":
        return None
    if isinstance(info, (dict, list)):
        return json.dumps(info, ensure_ascii=False)
    return str(info)


async def sync_recent_victims(
    session: AsyncSession,
    client: RansomwareLiveClient,
    order: str = "discovered",
    lookback_days: int = 7,
    limit: int = 500,
) -> Dict[str, Any]:
    raw_data: Any = await client.get_recent_victims(order=order)

    if isinstance(raw_data, dict) and isinstance(raw_data.get("victims"), list):
        victims: List[Dict[str, Any]] = raw_data["victims"]
        meta: Dict[str, Any] = {k: v for k, v in raw_data.items() if k != "victims"}
    elif isinstance(raw_data, list):
        victims = raw_data
        meta = {}
    else:
        victims = []
        meta = {"raw_type": str(type(raw_data))}

    fetched_total = len(victims)

    if limit and limit > 0:
        victims = victims[: max(1, int(limit))]

    cutoff: Optional[datetime] = None
    try:
        lb = int(lookback_days)
        if lb > 0:
            cutoff = _now_utc() - timedelta(days=lb)
    except Exception:
        cutoff = None

    snapshot_dt = _now_utc()
    snapshot_date = snapshot_dt.date()

    inserted = 0
    updated = 0
    skipped = 0
    errors: List[Dict[str, Any]] = []

    stmt = text(
        """
        INSERT INTO ransomware_victims (
            victim_id,
            group_name,
            victim_name,
            website,
            activity,
            country,
            discovered_at,
            attacked_at,
            source_url,
            snapshot_date,
            raw,
            post_title,
            description,
            infostealer,
            screenshot_url,
            post_url,
            created_at,
            updated_at
        )
        VALUES (
            :victim_id,
            :group_name,
            :victim_name,
            :website,
            :activity,
            :country,
            :discovered_at,
            :attacked_at,
            :source_url,
            :snapshot_date,
            :raw,
            :post_title,
            :description,
            :infostealer,
            :screenshot_url,
            :post_url,
            :created_at,
            :updated_at
        )
        ON CONFLICT (victim_id)
        DO UPDATE SET
            group_name      = EXCLUDED.group_name,
            victim_name     = EXCLUDED.victim_name,
            website         = EXCLUDED.website,
            activity        = EXCLUDED.activity,
            country         = EXCLUDED.country,
            discovered_at   = EXCLUDED.discovered_at,
            attacked_at     = EXCLUDED.attacked_at,
            source_url      = EXCLUDED.source_url,
            snapshot_date   = EXCLUDED.snapshot_date,
            raw             = EXCLUDED.raw,
            post_title      = EXCLUDED.post_title,
            description     = EXCLUDED.description,
            infostealer     = EXCLUDED.infostealer,
            screenshot_url  = EXCLUDED.screenshot_url,
            post_url        = EXCLUDED.post_url,
            updated_at      = EXCLUDED.updated_at
        RETURNING (xmax = 0) AS inserted
        ;
        """
    )

    for v in victims:
        victim_id = v.get("id") or v.get("victim_id")
        if not victim_id:
            skipped += 1
            errors.append({"reason": "missing_id"})
            continue

        discovered_at = _parse_dt(v.get("discovered"))
        if cutoff and discovered_at and discovered_at < cutoff:
            skipped += 1
            continue

        attacked_at = _parse_dt(v.get("attackdate"))

        group_name = v.get("group")
        victim_name = v.get("victim")
        website = v.get("website") or None
        activity = v.get("activity") or None
        country = v.get("country") or None

        post_url = v.get("post_url") or None
        screenshot_url = v.get("screenshot") or None
        description = v.get("description") or None
        post_title = v.get("post_title") or None

        infostealer = _normalize_infostealer(v.get("infostealer"))
        source_url = post_url

        params = {
            "victim_id": str(victim_id),
            "group_name": group_name,
            "victim_name": victim_name,
            "website": website,
            "activity": activity,
            "country": country,
            "discovered_at": discovered_at,
            "attacked_at": attacked_at,
            "source_url": source_url,
            "snapshot_date": snapshot_date,
            "raw": json.dumps(v, ensure_ascii=False),
            "post_title": post_title,
            "description": description,
            "infostealer": infostealer,
            "screenshot_url": screenshot_url,
            "post_url": post_url,
            "created_at": snapshot_dt,
            "updated_at": snapshot_dt,
        }

        try:
            async with session.begin_nested():
                res = await session.execute(stmt, params)
                was_inserted = bool(res.scalar_one())
                if was_inserted:
                    inserted += 1
                else:
                    updated += 1
        except Exception as exc:
            skipped += 1
            errors.append(
                {"reason": "exception", "error": str(exc), "victim_id": str(victim_id)}
            )

    await session.commit()

    return {
        "meta": meta,
        "snapshot_date": snapshot_date.isoformat(),
        "fetched": fetched_total,
        "processed": inserted + updated,
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "errors_count": len(errors),
        "errors": errors[:50],
    }


async def sync_stats_daily(
    session: AsyncSession,
    client: RansomwareLiveClient,
) -> Dict[str, Any]:
    raw: Any = await client.get_stats()

    stats = raw.get("stats") if isinstance(raw, dict) else {}
    victims_total = stats.get("victims")
    groups_total = stats.get("groups")
    press_total = stats.get("press")

    last_update_str = raw.get("last_update") if isinstance(raw, dict) else None
    last_update = _parse_dt(last_update_str)

    as_of_date = last_update.date() if last_update else date.today()

    stmt = text(
        """
        INSERT INTO ransomware_stats_daily (
            as_of_date,
            victims_total,
            groups_total,
            press_total,
            last_update,
            raw,
            created_at
        )
        VALUES (
            :as_of_date,
            :victims_total,
            :groups_total,
            :press_total,
            :last_update,
            :raw,
            now()
        )
        ON CONFLICT (as_of_date)
        DO UPDATE SET
            victims_total = EXCLUDED.victims_total,
            groups_total  = EXCLUDED.groups_total,
            press_total   = EXCLUDED.press_total,
            last_update   = EXCLUDED.last_update,
            raw           = EXCLUDED.raw
        ;
        """
    )

    params = {
        "as_of_date": as_of_date,
        "victims_total": victims_total,
        "groups_total": groups_total,
        "press_total": press_total,
        "last_update": last_update,
        "raw": json.dumps(raw, ensure_ascii=False),
    }

    await session.execute(stmt, params)
    await session.commit()

    return {
        "as_of_date": as_of_date.isoformat(),
        "victims_total": victims_total,
        "groups_total": groups_total,
        "press_total": press_total,
        "last_update": last_update.isoformat() if last_update else None,
    }
