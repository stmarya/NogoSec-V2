import asyncio
import os
import sys
from datetime import date, timedelta
from starlette.requests import Request
from sqlalchemy import text

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import AsyncSessionLocal
from app.routes.asset_routes import get_asset_cves
from app.routes.inventory_routes import get_software_inventory, get_software_quality_metrics


TARGET_SOFTWARE = [
    "Android Studio",
    "BIG-IP Edge Client Components (All Users)",
    "BlueStacks",
    "DBeaver 25.3.0",
    "BlueStacks Services",
]


def fake_request() -> Request:
    return Request({"type": "http", "method": "GET", "path": "/", "headers": []})


def as_dict(value):
    if isinstance(value, dict):
        return value
    return {}


async def find_asset_with_cve(session):
    row = (
        await session.execute(
            text(
                """
                SELECT a.id, a.tenant_id, count(ac.cve_id)::int AS cves
                FROM assets a
                JOIN asset_cve ac ON ac.asset_id = a.id
                GROUP BY a.id, a.tenant_id
                HAVING count(ac.cve_id) > 0
                ORDER BY count(ac.cve_id) DESC, a.id ASC
                LIMIT 1
                """
            )
        )
    ).mappings().first()
    return row


async def smoke_cve_route(session):
    req = fake_request()
    target = await find_asset_with_cve(session)
    if not target:
        return {
            "ok": False,
            "reason": "No asset_cve rows found; cannot validate CVE pagination/filter route",
        }

    tenant = {"id": int(target["tenant_id"])}
    asset_id = int(target["id"])

    base = await get_asset_cves(
        req,
        asset_id,
        page=1,
        size=10,
        severity=None,
        start=None,
        end=None,
        session=session,
        tenant=tenant,
    )

    critical = await get_asset_cves(
        req,
        asset_id,
        page=1,
        size=10,
        severity="CRITICAL",
        start=None,
        end=None,
        session=session,
        tenant=tenant,
    )

    recent = await get_asset_cves(
        req,
        asset_id,
        page=1,
        size=10,
        severity=None,
        start=str(date.today() - timedelta(days=30)),
        end=str(date.today()),
        session=session,
        tenant=tenant,
    )

    base_d = as_dict(base)
    critical_d = as_dict(critical)
    recent_d = as_dict(recent)

    return {
        "ok": True,
        "tenant_id": tenant["id"],
        "asset_id": asset_id,
        "base_total": int(base_d.get("total", 0)),
        "base_page_items": len(base_d.get("items", [])),
        "critical_total": int(critical_d.get("total", 0)),
        "recent_total": int(recent_d.get("total", 0)),
        "shape_ok": all(k in base_d for k in ("items", "total", "page", "size")),
    }


async def smoke_eol_route(session):
    req = fake_request()

    mon = (
        await session.execute(
            text(
                """
                SELECT id, tenant_id, vendor, product, eol_status, eol_date
                FROM assets
                WHERE category='Monitored Application'
                ORDER BY tenant_id, id
                LIMIT 1
                """
            )
        )
    ).mappings().first()

    if not mon:
        return {"ok": False, "reason": "No monitored application found"}

    asset_id = int(mon["id"])
    tenant_id = int(mon["tenant_id"])
    original_status = mon.get("eol_status")
    original_date = mon.get("eol_date")

    try:
        await session.execute(
            text(
                """
                UPDATE assets
                SET eol_status='EOL', eol_date=:eol_date
                WHERE id=:id
                """
            ),
            {"id": asset_id, "eol_date": date.today() - timedelta(days=1)},
        )
        await session.commit()

        resp = await get_software_inventory(
            page=1,
            size=200,
            search=None,
            sort_by="name",
            sort_dir="asc",
            session=session,
            tenant={"id": tenant_id},
        )

        items = resp.get("items", [])
        monitored_rows = [x for x in items if x.get("is_monitored")]
        eol_rows = [x for x in monitored_rows if (x.get("security") or {}).get("eol_status") == "EOL"]
        evidence_fields = {
            "cve_match_method",
            "cve_match_confidence",
            "kev_source",
            "eol_source",
            "enriched_at",
        }
        evidence_ok = True
        if monitored_rows:
            sample_sec = monitored_rows[0].get("security") or {}
            evidence_ok = evidence_fields.issubset(set(sample_sec.keys()))

        return {
            "ok": True,
            "tenant_id": tenant_id,
            "monitored_rows_found": len(monitored_rows),
            "monitored_rows_eol": len(eol_rows),
            "evidence_fields_ok": evidence_ok,
        }
    finally:
        await session.execute(
            text(
                """
                UPDATE assets
                SET eol_status=:status, eol_date=:eol_date
                WHERE id=:id
                """
            ),
            {"id": asset_id, "status": original_status, "eol_date": original_date},
        )
        await session.commit()


async def smoke_target_software(session):
    tenant_rows = (
        await session.execute(
            text(
                """
                SELECT DISTINCT tenant_id
                FROM assets
                WHERE tenant_id IS NOT NULL
                ORDER BY tenant_id ASC
                """
            )
        )
    ).mappings().all()

    existing_tenants = [int(r["tenant_id"]) for r in tenant_rows]
    preferred = [2, 3]
    tenants = [tid for tid in preferred if tid in existing_tenants]
    if not tenants:
        tenants = existing_tenants[:2]

    if not tenants:
        return {"ok": False, "reason": "No tenants found"}

    out = []
    for tenant_id in tenants:
        inventory = await get_software_inventory(
            page=1,
            size=500,
            search=None,
            sort_by="name",
            sort_dir="asc",
            min_confidence=0.8,
            confidence_action="flag",
            session=session,
            tenant={"id": tenant_id},
        )
        by_name = {
            str(item.get("name") or "").strip().lower(): item
            for item in inventory.get("items", [])
        }

        target_rows = []
        for target in TARGET_SOFTWARE:
            row = by_name.get(target.lower())
            if not row:
                continue
            sec = row.get("security") or {}
            target_rows.append(
                {
                    "name": target,
                    "version": row.get("version"),
                    "vendor": row.get("vendor"),
                    "cve_count": sec.get("cve_count"),
                    "has_kev": sec.get("has_kev"),
                    "eol_status": sec.get("eol_status"),
                    "cve_match_method": sec.get("cve_match_method"),
                    "cve_match_confidence": sec.get("cve_match_confidence"),
                    "low_confidence": row.get("low_confidence"),
                    "is_monitored": row.get("is_monitored"),
                }
            )

        quality = await get_software_quality_metrics(
            search=None,
            sample_size=500,
            min_confidence=0.8,
            session=session,
            tenant={"id": tenant_id},
        )

        out.append(
            {
                "tenant_id": tenant_id,
                "targets_found": len(target_rows),
                "targets": target_rows,
                "quality": quality,
            }
        )

    return {"ok": True, "tenants": out}


async def main():
    async with AsyncSessionLocal() as session:
        cve_result = await smoke_cve_route(session)
        eol_result = await smoke_eol_route(session)
        target_result = await smoke_target_software(session)

    print({
        "cve_route": cve_result,
        "eol_route": eol_result,
        "target_software": target_result,
    })


if __name__ == "__main__":
    asyncio.run(main())
