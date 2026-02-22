# backend/app/routes/inventory_routes.py

from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from typing import Optional, Dict, Any, List
import logging
from datetime import date, datetime

from app.database import get_async_session
from app.deps.tenant import get_active_tenant
from app.db_models import Asset
from app.utils_version import CURATED_CPE_ALIASES, normalize_vendor_product
# Pydantic schemas can be inline for now or moved to schemas/inventory.py
from pydantic import BaseModel
from app.services_refresh import refresh_asset_vulns

router = APIRouter(prefix="/api/inventory", tags=["Inventory"])
logger = logging.getLogger(__name__)


async def _backfill_normalized_inventory_for_tenant(session: AsyncSession, tenant_id: int) -> bool:
    """Backfill agent_software/agent_network from latest full_scan JSONB (agent_inventory).

    This is a safety net for environments that already have legacy inventory rows
    but are missing normalized snapshots (e.g., tables were added later or ingestion failed).

    Returns True if the backfill ran (best-effort), False if skipped.
    """
    if tenant_id is None:
        return False

    try:
        exists = (
            await session.execute(
                text(
                    """
                    SELECT 1
                    FROM agent_inventory ai
                    JOIN agents a ON ai.agent_id = a.agent_id
                    WHERE a.tenant_id = :tid
                      AND ai.inventory_type = 'full_scan'
                    LIMIT 1
                    """
                ),
                {"tid": tenant_id},
            )
        ).scalar_one_or_none()
        if not exists:
            return False

        # Clear existing normalized snapshots for this tenant
        await session.execute(
            text(
                """
                DELETE FROM agent_software s
                USING agents a
                WHERE s.agent_id = a.agent_id
                  AND a.tenant_id = :tid
                """
            ),
            {"tid": tenant_id},
        )
        await session.execute(
            text(
                """
                DELETE FROM agent_network n
                USING agents a
                WHERE n.agent_id = a.agent_id
                  AND a.tenant_id = :tid
                """
            ),
            {"tid": tenant_id},
        )

        # Backfill software
        await session.execute(
            text(
                """
                WITH latest_scans AS (
                    SELECT DISTINCT ON (ai.agent_id) ai.agent_id, ai.data, ai.collected_at
                    FROM agent_inventory ai
                    JOIN agents a ON ai.agent_id = a.agent_id
                    WHERE a.tenant_id = :tid
                      AND ai.inventory_type = 'full_scan'
                    ORDER BY ai.agent_id, ai.collected_at DESC
                ),
                sw AS (
                    SELECT
                        ls.agent_id,
                        ls.collected_at,
                        item->>'name' as sw_name,
                        COALESCE(
                            NULLIF(item->>'version', ''),
                            NULLIF(item->>'displayVersion', ''),
                            NULLIF(item->>'productVersion', ''),
                            NULLIF(item->>'display_version', ''),
                            ''
                        ) as sw_version,
                        COALESCE(item->>'vendor', item->>'publisher', '') as sw_vendor
                    FROM latest_scans ls
                    CROSS JOIN LATERAL jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(ls.data->'software'->'items') = 'array' THEN ls.data->'software'->'items'
                            ELSE '[]'::jsonb
                        END
                    ) as item
                    WHERE btrim(COALESCE(item->>'name', '')) <> ''
                )
                INSERT INTO agent_software (agent_id, collected_at, name, version, vendor)
                SELECT agent_id,
                       collected_at,
                       btrim(sw_name),
                       btrim(sw_version),
                       btrim(sw_vendor)
                FROM sw
                """
            ),
            {"tid": tenant_id},
        )

        # Backfill network (interface snapshots with an IP)
        await session.execute(
            text(
                """
                WITH latest_scans AS (
                    SELECT DISTINCT ON (ai.agent_id) ai.agent_id, ai.data, ai.collected_at
                    FROM agent_inventory ai
                    JOIN agents a ON ai.agent_id = a.agent_id
                    WHERE a.tenant_id = :tid
                      AND ai.inventory_type = 'full_scan'
                    ORDER BY ai.agent_id, ai.collected_at DESC
                ),
                raw_ifaces AS (
                    SELECT
                        ls.agent_id,
                        ls.collected_at,
                        key as iface_name,
                        jsonb_array_elements(value) as addr
                    FROM latest_scans ls
                    CROSS JOIN LATERAL jsonb_each(
                        CASE
                            WHEN jsonb_typeof(ls.data->'network') = 'object' THEN ls.data->'network'
                            ELSE '{}'::jsonb
                        END
                    )
                ),
                iface_agg AS (
                    SELECT
                        agent_id,
                        collected_at,
                        iface_name,
                        MAX(CASE WHEN addr->>'family' IN ('2', '23', '10', 'AF_INET', 'AF_INET6') THEN addr->>'address' END) as ip_address,
                        MAX(CASE WHEN addr->>'family' IN ('2', '23', '10', 'AF_INET', 'AF_INET6') THEN addr->>'family' END) as family,
                        MAX(
                            CASE
                                WHEN addr->>'family' NOT IN ('2', '23', '10', 'AF_INET', 'AF_INET6')
                                     OR (length(addr->>'address') = 17 AND (addr->>'address' LIKE '%:%' OR addr->>'address' LIKE '%-%'))
                                THEN addr->>'address'
                            END
                        ) as mac_address
                    FROM raw_ifaces
                    GROUP BY agent_id, collected_at, iface_name
                )
                INSERT INTO agent_network (agent_id, collected_at, interface, ip_address, mac_address, family)
                SELECT
                    agent_id,
                    collected_at,
                    btrim(iface_name),
                    btrim(ip_address),
                    btrim(COALESCE(mac_address, '')),
                    btrim(COALESCE(family, ''))
                FROM iface_agg
                WHERE btrim(COALESCE(ip_address, '')) <> ''
                """
            ),
            {"tid": tenant_id},
        )

        await session.commit()
        return True
    except Exception as exc:
        await session.rollback()
        logger.warning("normalized backfill failed: %r", exc)
        return False


class AssessmentStats(BaseModel):
    cve_count: int
    critical: int
    high: int
    medium: int
    low: int
    has_kev: bool
    eol_status: Optional[str] = None
    cve_match_method: Optional[str] = None
    cve_match_confidence: Optional[float] = None
    kev_source: Optional[str] = None
    eol_source: Optional[str] = None
    enriched_at: Optional[str] = None

class SoftwareItem(BaseModel):
    name: str
    version: str
    vendor: Optional[str] = None
    install_count: int
    affected_assets: List[Dict[str, Any]] # Minimal asset info
    security: AssessmentStats
    is_monitored: bool = False
    low_confidence: bool = False

class MonitorRequest(BaseModel):
    vendor: str
    product: str
    version: Optional[str] = None


@router.post("/monitor/reconcile", response_model=Dict[str, Any])
async def reconcile_monitored_versions(
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    """Migrate legacy monitored assets (version='*') into per-version monitored assets.

    Uses normalized agent_software snapshot to discover versions currently installed.
    This is designed to fix older data created before version-aware monitoring.
    """
    tenant_id = tenant.get("id")
    tenant_name = tenant.get("name", "Unknown")

    # 1) Load legacy wildcard monitored assets
    wild = (
        await session.execute(
            text(
                """
                SELECT id, vendor, product
                FROM assets
                WHERE tenant_id = :tid
                  AND category = 'Monitored Application'
                  AND is_monitored = true
                  AND version = '*'
                """
            ),
            {"tid": tenant_id},
        )
    ).mappings().all()

    if not wild:
        return {"ok": True, "wildcards_found": 0, "created": 0, "deleted": 0}

    target_pairs = {
        (str(r.get("vendor") or "").strip().lower(), str(r.get("product") or "").strip().lower())
        for r in wild
        if r.get("vendor") and r.get("product")
    }
    if not target_pairs:
        return {"ok": True, "wildcards_found": len(wild), "created": 0, "deleted": 0}

    # 2) Load software snapshot for tenant (bounded) and normalize to match Asset vendor/product keys
    sw_rows = (
        await session.execute(
            text(
                """
                SELECT s.vendor, s.name, s.version
                FROM agent_software s
                JOIN agents a ON s.agent_id = a.agent_id
                WHERE a.tenant_id = :tid
                  AND btrim(COALESCE(s.name, '')) <> ''
                  AND btrim(COALESCE(s.version, '')) <> ''
                """
            ),
            {"tid": tenant_id},
        )
    ).fetchall()

    versions_by_pair: Dict[tuple[str, str], set[str]] = {}
    for ven, name, ver in sw_rows:
        try:
            vk, pk = await normalize_vendor_product(str(ven or ""), str(name or ""))
        except Exception:
            continue
        if not vk or not pk:
            continue
        key = (str(vk).strip().lower(), str(pk).strip().lower())
        if key not in target_pairs:
            continue
        vv = str(ver or "").strip()
        if not vv:
            continue
        versions_by_pair.setdefault(key, set()).add(vv)

    # 3) Avoid duplicates: fetch existing monitored app rows
    existing = (
        await session.execute(
            text(
                """
                SELECT vendor, product, version
                FROM assets
                WHERE tenant_id = :tid
                  AND category = 'Monitored Application'
                """
            ),
            {"tid": tenant_id},
        )
    ).mappings().all()
    existing_keys = {
        (
            str(r.get("vendor") or "").strip().lower(),
            str(r.get("product") or "").strip().lower(),
            str(r.get("version") or "").strip(),
        )
        for r in existing
    }

    created = 0
    for (vk, pk), vers in versions_by_pair.items():
        for v in sorted(vers):
            k = (vk, pk, v)
            if k in existing_keys:
                continue
            session.add(
                Asset(
                    client=tenant_name,
                    category="Monitored Application",
                    name=pk,
                    version=v,
                    vendor=vk,
                    product=pk,
                    description=f"Reconciled monitored software: {vk} {pk} {v}",
                    is_monitored=True,
                    tenant_id=tenant_id,
                )
            )
            existing_keys.add(k)
            created += 1

    deleted = 0
    # Delete wildcards that now have at least one concrete version
    for r in wild:
        vk = str(r.get("vendor") or "").strip().lower()
        pk = str(r.get("product") or "").strip().lower()
        if (vk, pk) in versions_by_pair and versions_by_pair[(vk, pk)]:
            await session.execute(text("DELETE FROM assets WHERE id = :id"), {"id": int(r["id"])})
            deleted += 1

    await session.commit()
    return {
        "ok": True,
        "wildcards_found": int(len(wild)),
        "created": int(created),
        "deleted": int(deleted),
    }

@router.post("/monitor", status_code=201)
async def add_monitored_software(
    req: MonitorRequest,
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_async_session),
    user_tenant: dict = Depends(get_active_tenant)
):
    """Start monitoring a software vendor/product pair by creating a virtual Asset."""
    v, p = await normalize_vendor_product(req.vendor, req.product, session)
    tenant_id = user_tenant.get("id")

    ver = (req.version or "").strip()
    if not ver or ver.upper() == "N/A":
        ver = "*"

    # Cleanup legacy wildcard monitor entry if user is now monitoring a specific version
    # (prevents Asset Inventory from still showing the old '*' row)
    if ver != "*":
        try:
            await session.execute(
                text(
                    "DELETE FROM assets "
                    "WHERE category='Monitored Application' "
                    "AND vendor=:v AND product=:p AND version='*' AND tenant_id=:tid"
                ),
                {"v": v, "p": p, "tid": tenant_id},
            )
        except Exception:
            await session.rollback()

    # Check if this Monitored Application already exists
    exists_query = await session.execute(
        text(
            "SELECT 1 FROM assets "
            "WHERE category='Monitored Application' "
            "AND vendor=:v AND product=:p AND version=:ver AND tenant_id=:tid"
        ),
        {"v": v, "p": p, "ver": ver, "tid": tenant_id},
    )
    if exists_query.scalar():
        return {"message": "Already monitored", "id": 0}

    # Create a Virtual Asset for the Monitored Software
    new_asset = Asset(
        client=user_tenant.get("name", "Unknown"),
        category="Monitored Application",
        name=p,
        version=ver,
        vendor=v,
        product=p,
        description=f"Auto-monitored software: {v} {p} {ver}",
        is_monitored=True,
        tenant_id=tenant_id
    )
    session.add(new_asset)
    await session.commit()

    # Kick off vuln refresh so /api/assets shows CVE counts for this monitored app
    async def _refresh_bg(asset_id: int):
        try:
            from app.database import AsyncSessionLocal

            async with AsyncSessionLocal() as bg_session:
                res = await refresh_asset_vulns(asset_id, bg_session, auto_commit=True)
                # Minimal asset_health upsert (optional but keeps health/analytics in sync)
                try:
                    total = int(res.get("open") or res.get("total") or 0)
                    c_crit = int(res.get("critical") or 0)
                    c_high = int(res.get("high") or 0)
                    c_med = int((res.get("sev") or {}).get("medium") or 0)
                    c_low = int((res.get("sev") or {}).get("low") or 0)
                    kev = bool(res.get("has_kev") or False)
                    prio = (1000 if kev else 0) + 100 * c_crit + 10 * c_high + max(total, 0)

                    await bg_session.execute(
                        text(
                            """
                            INSERT INTO asset_health
                                (asset_id, last_checked, cve_total, sev_critical, sev_high, sev_medium, sev_low,
                                 has_kev, priority, notes)
                            VALUES
                                (:aid, now(), :tot, :c_crit, :c_high, :c_med, :c_low,
                                 :kev, :prio, CAST(:notes AS jsonb))
                            ON CONFLICT (asset_id) DO UPDATE SET
                                last_checked = now(),
                                cve_total = EXCLUDED.cve_total,
                                sev_critical = EXCLUDED.sev_critical,
                                sev_high = EXCLUDED.sev_high,
                                sev_medium = EXCLUDED.sev_medium,
                                sev_low = EXCLUDED.sev_low,
                                has_kev = EXCLUDED.has_kev,
                                priority = EXCLUDED.priority,
                                notes = EXCLUDED.notes
                            """
                        ),
                        {
                            "aid": int(asset_id),
                            "tot": total,
                            "c_crit": c_crit,
                            "c_high": c_high,
                            "c_med": c_med,
                            "c_low": c_low,
                            "kev": kev,
                            "prio": prio,
                            "notes": "{}",
                        },
                    )
                    await bg_session.commit()
                except Exception:
                    await bg_session.rollback()
        except Exception as exc:
            logger.warning("monitor refresh bg failed for asset_id=%s: %r", asset_id, exc)

    try:
        created_id = int(getattr(new_asset, "id"))
    except Exception:
        created_id = None

    if created_id:
        background_tasks.add_task(_refresh_bg, created_id)
    return {"message": "Added to monitor", "vendor": v, "product": p}

@router.delete("/monitor")
async def remove_monitored_software(
    req: MonitorRequest,
    session: AsyncSession = Depends(get_async_session),
    user_tenant: dict = Depends(get_active_tenant)
):
    """Stop monitoring a software and remove its virtual asset."""
    v, p = await normalize_vendor_product(req.vendor, req.product, session)
    tenant_id = user_tenant.get("id")

    ver = (req.version or "").strip()
    if not ver or ver.upper() == "N/A":
        ver = "*"

    # Delete the virtual asset
    # If caller didn't specify a version, remove all monitored entries for that vendor/product.
    if req.version is None:
        await session.execute(
            text(
                "DELETE FROM assets "
                "WHERE category='Monitored Application' AND vendor=:v AND product=:p AND tenant_id=:tid"
            ),
            {"v": v, "p": p, "tid": tenant_id},
        )
    else:
        await session.execute(
            text(
                "DELETE FROM assets "
                "WHERE category='Monitored Application' AND vendor=:v AND product=:p AND version=:ver AND tenant_id=:tid"
            ),
            {"v": v, "p": p, "ver": ver, "tid": tenant_id},
        )

        # Cleanup legacy wildcard entry too (if it exists)
        if ver != "*":
            await session.execute(
                text(
                    "DELETE FROM assets "
                    "WHERE category='Monitored Application' AND vendor=:v AND product=:p AND version='*' AND tenant_id=:tid"
                ),
                {"v": v, "p": p, "tid": tenant_id},
            )
    await session.commit()
    return {"message": "Removed from monitor"}


@router.post("/trigger-cpe-mapping", status_code=202)
async def trigger_manual_cpe_mapping(
    background_tasks: BackgroundTasks,
    session: AsyncSession = Depends(get_async_session),
    user_tenant: dict = Depends(get_active_tenant)
):
    """
    Manually triggers the background worker to process up to 50 pending CPE alias mappings.
    Useful for kickstarting the alias discovery engine for existing inventory.
    """
    # Define the background task
    async def run_cpe_mapping_bg():
        from app.database import AsyncSessionLocal
        from app.cpe_mapping_service import process_pending_mappings
        async with AsyncSessionLocal() as bg_session:
            # Process up to 50 items so we don't hit the NVD API too hard 
            # (Remember NVD limit is ~5 req/30 sec without API key)
            await process_pending_mappings(bg_session, limit=50)

    # Queue it
    background_tasks.add_task(run_cpe_mapping_bg)
    return {"message": "CPE Mapping triggered in background. Processing up to 50 items."}

class NetworkItem(BaseModel):
    interface: str
    ip_address: str
    mac_address: Optional[str] = None
    family: Optional[str] = None
    asset: Dict[str, Any]

@router.get("/summary", response_model=Dict[str, Any])
async def get_inventory_summary(
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    """
    Returns quick counts for installed software (unique name/version/vendor groups)
    and network interface entries, for display in tab badges.
    """
    tenant_id = tenant.get("id")

    # Fast counts from normalized snapshot tables
    software_count_query = text("""
        SELECT count(*) FROM (
            SELECT 1
            FROM agent_software s
            JOIN agents a ON s.agent_id = a.agent_id
            WHERE a.tenant_id = :tid
              AND btrim(COALESCE(s.name, '')) <> ''
            GROUP BY lower(btrim(s.name)), lower(btrim(COALESCE(s.version, ''))), lower(btrim(COALESCE(s.vendor, '')))
        ) t
    """)

    network_count_query = text("""
        SELECT count(*)
        FROM agent_network n
        JOIN agents a ON n.agent_id = a.agent_id
        WHERE a.tenant_id = :tid
          AND btrim(COALESCE(n.ip_address, '')) <> ''
    """)

    try:
        sw_res = await session.execute(software_count_query, {"tid": tenant_id})
        software_count = sw_res.scalar_one() or 0
    except Exception as exc:
        logger.warning("summary: software count failed: %r", exc)
        software_count = 0

    try:
        net_res = await session.execute(network_count_query, {"tid": tenant_id})
        network_count = net_res.scalar_one() or 0
    except Exception as exc:
        logger.warning("summary: network count failed: %r", exc)
        network_count = 0

    # Lazy backfill: if normalized snapshots are empty but legacy JSONB exists
    if int(software_count) == 0 and int(network_count) == 0:
        ran = await _backfill_normalized_inventory_for_tenant(session, tenant_id)
        if ran:
            try:
                software_count = (await session.execute(software_count_query, {"tid": tenant_id})).scalar_one() or 0
            except Exception:
                software_count = 0
            try:
                network_count = (await session.execute(network_count_query, {"tid": tenant_id})).scalar_one() or 0
            except Exception:
                network_count = 0

    return {
        "software_count": int(software_count),
        "network_count": int(network_count),
    }


@router.get("/software", response_model=Dict[str, Any])
async def get_software_inventory(
    page: int = 1,
    size: int = 20,
    search: Optional[str] = None,
    sort_by: str = "name",
    sort_dir: str = "asc",
    min_confidence: float = Query(0.0, ge=0.0, le=1.0),
    confidence_action: str = Query("flag", pattern="^(flag|exclude)$"),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
    # _: None = Depends(require_perms("asset.read")) # TODO: Check permission name
):
    """
    Aggregated software inventory from Agent data (full_scan).
    Uses PostgreSQL JSONB query to extract and group software items.
    """
    if not isinstance(min_confidence, (int, float)):
        min_confidence = float(getattr(min_confidence, "default", 0.0) or 0.0)
    if not isinstance(confidence_action, str):
        confidence_action = str(getattr(confidence_action, "default", "flag") or "flag")
    if confidence_action not in ("flag", "exclude"):
        confidence_action = "flag"

    tenant_id = tenant.get("id")
    
    search_param = f"%{search}%" if search else None

    # SQL-driven group+count+pagination to avoid loading thousands of groups into Python
    base_cte = """
        WITH software_items AS (
            SELECT
                a.id as agent_pk,
                a.hostname,
                btrim(s.name) as sw_name,
                btrim(COALESCE(s.version, '')) as sw_version,
                btrim(COALESCE(s.vendor, '')) as sw_vendor
            FROM agent_software s
            JOIN agents a ON s.agent_id = a.agent_id
            WHERE a.tenant_id = :tid
              AND btrim(COALESCE(s.name, '')) <> ''
              AND ((:search)::text IS NULL OR s.name ILIKE (:search)::text OR s.vendor ILIKE (:search)::text)
        ),
        grouped_sw AS (
            SELECT
                sw_name,
                sw_version,
                sw_vendor,
                count(*) as install_count,
                jsonb_agg(jsonb_build_object('id', agent_pk, 'hostname', hostname)) as assets
            FROM software_items
            GROUP BY sw_name, sw_version, sw_vendor
        )
    """

    count_query = text(base_cte + "SELECT count(*) FROM grouped_sw")
    total = (await session.execute(count_query, {"tid": tenant_id, "search": search_param})).scalar_one() or 0
    if int(total) == 0:
        await _backfill_normalized_inventory_for_tenant(session, tenant_id)
        total = (await session.execute(count_query, {"tid": tenant_id, "search": search_param})).scalar_one() or 0

    sort_by = str(sort_by or "name").strip().lower()
    sort_dir = "desc" if str(sort_dir).strip().lower() == "desc" else "asc"

    # SQL sort only for columns that exist pre-enrichment
    sort_map = {
        "name": "sw_name",
        "vendor": "sw_vendor",
        "version": "sw_version",
        "install_count": "install_count",
    }
    sort_sql = sort_map.get(sort_by, "sw_name")
    order_sql = f"{sort_sql} {sort_dir.upper()}"

    data_query = text(
        base_cte
        + "SELECT * FROM grouped_sw ORDER BY "
        + order_sql
        + " LIMIT :lim OFFSET :off"
    )
    offset = int(max(0, (page - 1) * size))
    res = await session.execute(
        data_query,
        {"tid": tenant_id, "search": search_param, "lim": int(size), "off": offset},
    )
    rows = res.mappings().all()

    # Post-process for security checks
    # We will reuse logic similar to services_refresh but optimized for batch or per-item
    # Since we don't have a single asset_id, we check the software item itself.
    
    from app.utils_version import in_range
    
    items = []
    
    # Post-process for security checks
    # OPTIMIZATION: Batch query to avoid N+1
    
    from app.utils_version import in_range, normalize_vendor_product
    
    items = []
    
    # NEW: Fetch CPE Aliases into a fast dictionary
    cpe_res = await session.execute(
        text(
            """
            SELECT raw_vendor, raw_product, cpe_vendor, cpe_product, confidence
            FROM cpe_alias_mapping
            WHERE status='mapped'
            """
        )
    )
    cpe_aliases = {
        (str(row[0] or "").strip().lower(), str(row[1] or "").strip().lower()): {
            "cpe_vendor": row[2],
            "cpe_product": row[3],
            "confidence": row[4],
        }
        for row in cpe_res.fetchall()
    }
    curated_targets = set(CURATED_CPE_ALIASES.values())
    
    # 1. Collect all vendor/product pairs to query
    vp_pairs = set()
    rows_normalized = [] # Store normalized keys to avoid re-computing
    
    for r in rows:
        sw_ven = r["sw_vendor"]
        sw_name = r["sw_name"]
        
        sw_ven_clean = (sw_ven or "").lower().strip()
        sw_name_clean = (sw_name or "").lower().strip()
        
        # Try mapped alias first (exact raw key)
        alias_hit = cpe_aliases.get((sw_ven_clean, sw_name_clean))

        # Fallback: try normalized raw key to tolerate punctuation/casing drift
        if not alias_hit:
            nv, np = await normalize_vendor_product(sw_ven, sw_name)
            if nv and np:
                alias_hit = cpe_aliases.get((str(nv).strip().lower(), str(np).strip().lower()))

        if alias_hit:
            vk = alias_hit.get("cpe_vendor")
            pk = alias_hit.get("cpe_product")
            match_method = "alias_mapping"
            raw_conf = alias_hit.get("confidence")
            match_confidence = float(raw_conf) if raw_conf is not None else 0.95
            if match_confidence < 0.0:
                match_confidence = 0.0
            if match_confidence > 1.0:
                match_confidence = 1.0
        else:
            # Fallback to standard normalization
            # Note: we don't pass session here because we already pre-fetched all aliases
            # to avoid N+1 queries. So we use the CPU-bound version of logic implicitly.
            # But wait, normalize_vendor_product is async now.
            vk, pk = await normalize_vendor_product(sw_ven, sw_name)
            if not vk: vk = sw_ven_clean
            if not pk: pk = sw_name_clean

            if (vk, pk) in curated_targets:
                match_method = "curated_alias"
                match_confidence = 0.98
            else:
                match_method = "heuristic_normalization"
                match_confidence = 0.75 if (vk and pk) else 0.2
            
        rows_normalized.append({
            "r": r,
            "vk": vk,
            "pk": pk,
            "match_method": match_method,
            "match_confidence": match_confidence,
        })

        if vk and pk:
            vp_pairs.add((vk, pk))
            
    # 2. Batch Fetch CVEs
    # keys: (vendor, product) -> list of cve objects
    cve_cache = {} 
    
    # NEW: Fetch Monitored Status batch
    # - monitored_any: (vendor, product) monitored for all versions (version='*')
    # - monitored_exact: (vendor, product, version) monitored for a specific version
    monitored_any: set[tuple[str, str]] = set()
    monitored_exact: set[tuple[str, str, str]] = set()
    eol_cache: Dict[tuple[str, str], str] = {}
    
    kev_cve_ids = set()

    if vp_pairs:
        # Build strict list for SQL IN clause or similar
        # "WHERE (vendor_key, product_key) IN ..." is standard.
        
        vendors = {vp[0] for vp in vp_pairs}
        products = {vp[1] for vp in vp_pairs}
        
        if vendors and products:
            # Optimized batch query using IN arrays
            batch_query = text("""
                SELECT c.id, c.severity, c.cvss,
                       cc.vendor_key, cc.product_key, cc.cpe23,
                       cc.version_start_including, cc.version_start_excluding,
                       cc.version_end_including,   cc.version_end_excluding
                FROM cve_cpes cc
                JOIN cves c ON cc.cve_id = c.id
                WHERE cc.vendor_key = ANY(:vendors)
                  AND cc.product_key = ANY(:products)
            """)
            
            cve_batch_res = await session.execute(batch_query, {
                "vendors": list(vendors),
                "products": list(products)
            })
            
            # Group by (vendor, product)
            for row in cve_batch_res.mappings():
                vk = row["vendor_key"]
                pk = row["product_key"]
                
                # Fallback if columns empty (should be populated mainly)
                if not vk and row["cpe23"]:
                    parts = row["cpe23"].split(":")
                    if len(parts) > 4: vk = parts[4]
                if not pk and row["cpe23"]:
                    parts = row["cpe23"].split(":")
                    if len(parts) > 5: pk = parts[5]
                    
                if vk and pk:
                    k = (vk, pk)
                    if k not in cve_cache:
                        cve_cache[k] = []
                    cve_cache[k].append(row)

            # Batch KEV lookup for all CVEs in this page (avoid N+1 per software row)
            all_cve_ids = {
                str(c["id"])
                for grouped in cve_cache.values()
                for c in grouped
                if c.get("id")
            }
            if all_cve_ids:
                kev_batch = await session.execute(
                    text("SELECT cve_id FROM kev WHERE cve_id = ANY(:ids)"),
                    {"ids": list(all_cve_ids)},
                )
                kev_cve_ids = {str(r[0]) for r in kev_batch.fetchall() if r and r[0]}

            # Batch Monitored (Query Virtual Assets instead of monitored_software table)
            try:
                mon_res = await session.execute(text("""
                    SELECT vendor, product, version, eol_status, eol_date FROM assets 
                    WHERE category = 'Monitored Application'
                      AND tenant_id = :tid
                      AND vendor = ANY(:vendors) 
                      AND product = ANY(:products)
                """), {"tid": tenant_id, "vendors": list(vendors), "products": list(products)})

                for start_mon in mon_res.mappings().all():
                    key = (
                        str(start_mon["vendor"] or "").strip().lower(),
                        str(start_mon["product"] or "").strip().lower(),
                    )

                    mon_ver = str(start_mon.get("version") or "").strip()
                    if mon_ver == "*":
                        monitored_any.add(key)
                    elif mon_ver:
                        monitored_exact.add((key[0], key[1], mon_ver))

                    raw_status = str(start_mon.get("eol_status") or "").strip()
                    eol_dt = start_mon.get("eol_date")

                    normalized = "Catalog unavailable"
                    if raw_status:
                        up = raw_status.upper()
                        if up in ("EOL", "EOS", "END OF LIFE"):
                            normalized = "EOL"
                        elif up in ("SUPPORTED", "ACTIVE", "IN SUPPORT"):
                            normalized = "Supported"
                        else:
                            normalized = raw_status

                    if eol_dt:
                        if isinstance(eol_dt, datetime):
                            eol_date_only = eol_dt.date()
                        elif isinstance(eol_dt, date):
                            eol_date_only = eol_dt
                        else:
                            try:
                                eol_date_only = datetime.fromisoformat(str(eol_dt)).date()
                            except Exception:
                                eol_date_only = None
                        if eol_date_only is not None:
                            normalized = "EOL" if eol_date_only < date.today() else "Supported"

                    eol_cache[key] = normalized
            except Exception as exc:
                logger.warning("Virtual Asset lookup failed; continuing without monitored flags: %r", exc)

    enrichment_ts = datetime.utcnow().isoformat() + "Z"

    # 3. Process Rows
    for entry in rows_normalized:
        r = entry["r"]
        vendor_key = entry["vk"]
        product_key = entry["pk"]
        match_method = entry["match_method"]
        match_confidence = entry["match_confidence"]
        
        sw_name = r["sw_name"]
        sw_ver = (r["sw_version"] or "").strip()
        sw_ven = r["sw_vendor"]
        
        security_stats = {
            "cve_count": 0,
            "critical": 0,
            "high": 0,
            "medium": 0,
            "low": 0,
            "has_kev": False,
            "eol_status": "Unknown",
            "cve_match_method": match_method,
            "cve_match_confidence": float(match_confidence),
            "kev_source": None,
            "eol_source": "not_monitored",
            "enriched_at": enrichment_ts,
        }

        matched_ids = []
        if vendor_key and product_key:
             candidates = cve_cache.get((vendor_key, product_key), [])
             
             for cve in candidates:
                 if in_range(
                    sw_ver, 
                    cve["version_start_including"], 
                    cve["version_start_excluding"],
                    cve["version_end_including"],
                    cve["version_end_excluding"]
                 ):
                     matched_ids.append(cve["id"])
                     s = (cve["severity"] or "LOW").upper()
                     if s == "CRITICAL": security_stats["critical"] += 1
                     elif s == "HIGH": security_stats["high"] += 1
                     elif s == "MEDIUM": security_stats["medium"] += 1
                     else: security_stats["low"] += 1
            
             security_stats["cve_count"] = len(matched_ids)
             
             if matched_ids:
                 security_stats["has_kev"] = any(str(cid) in kev_cve_ids for cid in matched_ids)
                 if security_stats["has_kev"]:
                     security_stats["kev_source"] = "kev_table_batch_lookup"

        k2 = (
            str(vendor_key or "").strip().lower(),
            str(product_key or "").strip().lower(),
        )
        is_monitored = (
            k2 in monitored_any
            or (k2[0], k2[1], sw_ver) in monitored_exact
        )

        # EOL Check (from monitored virtual asset metadata, if available)
        security_stats["eol_status"] = eol_cache.get(
            (
                str(vendor_key or "").strip().lower(),
                str(product_key or "").strip().lower(),
            ),
            "Catalog unavailable" if is_monitored else "Unknown",
        )
        if is_monitored:
            security_stats["eol_source"] = "monitored_asset_metadata"

        item = {
            "name": sw_name,
            "version": sw_ver or "N/A",
            "vendor": sw_ven,
            "install_count": r["install_count"],
            "affected_assets": r["assets"], 
            "security": security_stats,
            "is_monitored": is_monitored,
            "low_confidence": float(match_confidence) < float(min_confidence),
        }

        if confidence_action == "exclude" and item["low_confidence"]:
            continue

        items.append(item)

    # Optional in-page sort for enrichment-only columns (keeps UI responsive without full dataset sort)
    def _sort_value(item: Dict[str, Any]):
        sec = item.get("security") or {}
        if sort_by == "cve_count":
            return int(sec.get("cve_count") or 0)
        if sort_by == "cve_match_method":
            return str(sec.get("cve_match_method") or "").lower()
        if sort_by == "cve_match_confidence":
            return float(sec.get("cve_match_confidence") or 0.0)
        if sort_by in ("supported", "eol_status"):
            return str(sec.get("eol_status") or "").lower()
        if sort_by == "is_monitored":
            return int(bool(item.get("is_monitored")))
        return 0

    if sort_by in ("cve_count", "cve_match_method", "cve_match_confidence", "supported", "eol_status", "is_monitored"):
        reverse = sort_dir == "desc"
        items = sorted(items, key=lambda x: _sort_value(x), reverse=reverse)

    # Keep monitored rows on top (within the page)
    items = sorted(items, key=lambda x: 0 if bool(x.get("is_monitored")) else 1)
    page_items = items

    return {
        "items": page_items,
        "total": int(total),
        "page": page,
        "size": size,
        "quality_policy": {
            "min_confidence": float(min_confidence),
            "confidence_action": confidence_action,
            "low_confidence_in_page": sum(1 for i in page_items if i.get("low_confidence")),
            "unknown_eol_in_page": sum(
                1
                for i in page_items
                if (i.get("security") or {}).get("eol_status") in ("Unknown", "Catalog unavailable", None)
            ),
        },
    }


@router.get("/software/quality", response_model=Dict[str, Any])
async def get_software_quality_metrics(
    search: Optional[str] = None,
    sample_size: int = Query(200, ge=20, le=1000),
    min_confidence: float = Query(0.8, ge=0.0, le=1.0),
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant),
):
    """
    Quality KPIs for software CVE/EOL detection readiness.
    Uses a bounded sample from software inventory for operational monitoring.
    """
    data = await get_software_inventory(
        page=1,
        size=sample_size,
        search=search,
        sort_by="name",
        sort_dir="asc",
        min_confidence=min_confidence,
        confidence_action="flag",
        session=session,
        tenant=tenant,
    )

    items = data.get("items", [])
    total_items = len(items)
    if total_items == 0:
        return {
            "sample_size": sample_size,
            "evaluated_items": 0,
            "min_confidence": float(min_confidence),
            "coverage_ratio": 0.0,
            "low_confidence_ratio": 0.0,
            "unknown_eol_ratio": 0.0,
            "status": "no_data",
        }

    low_conf = sum(1 for i in items if i.get("low_confidence"))
    unknown_eol = sum(
        1
        for i in items
        if (i.get("security") or {}).get("eol_status") in ("Unknown", "Catalog unavailable", None)
    )

    low_conf_ratio = round(low_conf / total_items, 4)
    unknown_eol_ratio = round(unknown_eol / total_items, 4)
    coverage_ratio = round(1.0 - low_conf_ratio, 4)

    status = "good"
    if coverage_ratio < 0.9 or unknown_eol_ratio > 0.3:
        status = "needs_attention"

    return {
        "sample_size": sample_size,
        "evaluated_items": total_items,
        "min_confidence": float(min_confidence),
        "coverage_ratio": coverage_ratio,
        "low_confidence_ratio": low_conf_ratio,
        "unknown_eol_ratio": unknown_eol_ratio,
        "status": status,
    }


@router.get("/network", response_model=Dict[str, Any])
async def get_network_inventory(
    page: int = 1,
    size: int = 20,
    search: Optional[str] = None,
    sort_by: str = "interface",
    sort_dir: str = "asc",
    session: AsyncSession = Depends(get_async_session),
    tenant=Depends(get_active_tenant)
):
    """
    Aggregated network interfaces from Agent data.
    """
    tenant_id = tenant.get("id")
    search_param = f"%{search}%" if search else None

    # Fast network inventory from normalized snapshot table
    sort_by = str(sort_by or "interface").strip().lower()
    sort_dir = "desc" if str(sort_dir).strip().lower() == "desc" else "asc"

    sort_map = {
        "interface": "n.interface",
        "ip_address": "n.ip_address",
        "mac_address": "n.mac_address",
        "family": "n.family",
        "asset": "a.hostname",
    }
    sort_sql = sort_map.get(sort_by, "n.interface")
    order_sql = f"{sort_sql} {sort_dir.upper()}"

    count_q = text("""
        SELECT count(*)
        FROM agent_network n
        JOIN agents a ON n.agent_id = a.agent_id
        WHERE a.tenant_id = :tid
          AND btrim(COALESCE(n.ip_address, '')) <> ''
          AND ((:search)::text IS NULL OR n.interface ILIKE (:search)::text OR n.ip_address ILIKE (:search)::text)
    """)

    data_q = text(
        """
        SELECT n.agent_id, a.hostname, n.interface, n.ip_address, n.family, n.mac_address
        FROM agent_network n
        JOIN agents a ON n.agent_id = a.agent_id
        WHERE a.tenant_id = :tid
          AND btrim(COALESCE(n.ip_address, '')) <> ''
          AND ((:search)::text IS NULL OR n.interface ILIKE (:search)::text OR n.ip_address ILIKE (:search)::text)
        ORDER BY """ + order_sql + """
        LIMIT :lim OFFSET :off
        """
    )

    total = (await session.execute(count_q, {"tid": tenant_id, "search": search_param})).scalar_one() or 0
    if int(total) == 0:
        await _backfill_normalized_inventory_for_tenant(session, tenant_id)
        total = (await session.execute(count_q, {"tid": tenant_id, "search": search_param})).scalar_one() or 0
    rows = (
        await session.execute(
            data_q,
            {
                "tid": tenant_id,
                "search": search_param,
                "lim": int(size),
                "off": int(max(0, (page - 1) * size)),
            },
        )
    ).mappings().all()

    items: List[Dict[str, Any]] = []
    for r in rows:
        fam_code = r.get("family")
        family = "IPv4" if str(fam_code) == "2" else ("IPv6" if str(fam_code) in ("23", "10") else (fam_code or ""))

        items.append(
            {
                "interface": r.get("interface") or "",
                "ip_address": r.get("ip_address") or "",
                "mac_address": r.get("mac_address") or None,
                "family": family,
                "asset": {"id": r.get("agent_id"), "hostname": r.get("hostname")},
            }
        )

    return {"items": items, "total": int(total), "page": page, "size": size}
