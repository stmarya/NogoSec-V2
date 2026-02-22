# app/services/ransomware_sync_service.py


from datetime import date
from typing import List, Dict, Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.integrations.ransomware_live_client import RansomwareLiveClient
from app.models.ransomware_victim import RansomwareVictim


def _normalize_victim_payload(item: Dict[str, Any]) -> Dict[str, Any]:
    """
    Mapping field API → field DB.
    Berdasarkan swagger /victims/recent dan /victim/{victim_id}. :contentReference[oaicite:6]{index=6}
    """
    victim_id = item.get("victim_id") or item.get("id")
    group_name = item.get("group") or item.get("group_name")
    victim_name = item.get("post_title") or item.get("title")
    website = item.get("website")
    sector = item.get("sector")
    country = item.get("country")

    discovered = item.get("discovered") or item.get("discovered_date")
    attacked = item.get("attacked") or item.get("attack_date")

    source_url = item.get("source") or item.get("url")

    return {
        "victim_uid": victim_id,
        "group_name": group_name or "",
        "victim_name": victim_name,
        "website": website,
        "sector": sector,
        "country": country,
        "discovered_at": discovered,
        "attacked_at": attacked,
        "source_url": source_url,
    }


async def sync_recent_victims(
    db: AsyncSession, client: RansomwareLiveClient, order: str = "discovered"
) -> int:
    """
    Ambil last 100 victims dari /victims/recent dan upsert ke tabel ransomware_victims.
    Return: jumlah record yang di-insert/di-update.
    """
    data: List[Dict[str, Any]] = await client.get_recent_victims(order=order)

    affected = 0
    today = date.today()

    for item in data:
        norm = _normalize_victim_payload(item)
        victim_uid = norm["victim_uid"]
        if not victim_uid:
            continue

        # cek existing
        stmt = select(RansomwareVictim).where(
            RansomwareVictim.victim_uid == victim_uid
        )
        res = await db.execute(stmt)
        existing: RansomwareVictim | None = res.scalar_one_or_none()

        if existing:
            # update beberapa field penting + raw
            existing.group_name = norm["group_name"] or existing.group_name
            existing.victim_name = norm.get("victim_name") or existing.victim_name
            existing.website = norm.get("website") or existing.website
            existing.sector = norm.get("sector") or existing.sector
            existing.country = norm.get("country") or existing.country
            existing.discovered_at = norm.get("discovered_at") or existing.discovered_at
            existing.attacked_at = norm.get("attacked_at") or existing.attacked_at
            existing.source_url = norm.get("source_url") or existing.source_url
            existing.raw = item
        else:
            obj = RansomwareVictim(
                snapshot_date=today,
                raw=item,
                **norm,
            )
            db.add(obj)

        affected += 1

    await db.commit()
    return affected
