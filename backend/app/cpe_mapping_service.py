import os
import asyncio
import httpx
import logging
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.db_models import CPEAliasMapping

logger = logging.getLogger(__name__)

NVD_CPE_URL = "https://services.nvd.nist.gov/rest/json/cpes/2.0"
API_KEY = os.getenv("NVD_API_KEY")

async def get_or_create_mapping_record(session: AsyncSession, raw_vendor: str, raw_product: str) -> CPEAliasMapping:
    """ENSURE a record exists in the tracking DB."""
    # Normalize inputs slightly for the DB
    rv = (raw_vendor or "").lower().strip()
    rp = (raw_product or "").lower().strip()
    
    # We can't map empty products
    if not rp:
        return None
        
    stmt = select(CPEAliasMapping).where(
        CPEAliasMapping.raw_vendor == rv,
        CPEAliasMapping.raw_product == rp
    )
    result = await session.execute(stmt)
    mapping = result.scalar_one_or_none()
    
    if not mapping:
        mapping = CPEAliasMapping(
            raw_vendor=rv,
            raw_product=rp,
            status="pending",
            last_checked_at=datetime.utcnow()
        )
        session.add(mapping)
        await session.commit()
        await session.refresh(mapping)
        
    return mapping

async def trigger_cpe_mapping(session: AsyncSession, mapping_id: int):
    """
    Query NVD API for a specific mapping ID to find the true Vendor and Product CPE keys.
    """
    mapping = await session.get(CPEAliasMapping, mapping_id)
    if not mapping:
        return
        
    mapping.last_checked_at = datetime.utcnow()
    
    # Construct exact keyword search (e.g., "Palo Alto Networks GlobalProtect")
    keyword = f"{mapping.raw_vendor} {mapping.raw_product}".strip()
    
    params = {"keywordSearch": keyword}
    headers = {"apiKey": API_KEY} if API_KEY else {}
    
    try:
        # Rate limit consideration (NVD without API key is strict, ~5 req/rolling 30 sec)
        # If no API key, wait a moment to avoid ban
        if not API_KEY:
            await asyncio.sleep(6)
            
        async with httpx.AsyncClient(timeout=30) as client:
            res = await client.get(NVD_CPE_URL, headers=headers, params=params)
            
        if res.status_code != 200:
            logger.warning(f"NVD CPE API returned {res.status_code} for '{keyword}'")
            mapping.status = "error"
            await session.commit()
            return
            
        data = res.json()
        products = data.get("products", [])
        
        if not products:
            # Try a broader search with just the product name if combination fails
            params = {"keywordSearch": mapping.raw_product}
            if not API_KEY:
                 await asyncio.sleep(6)
                 
            async with httpx.AsyncClient(timeout=30) as client:
                res = await client.get(NVD_CPE_URL, headers=headers, params=params)
                if res.status_code == 200:
                   data = res.json()
                   products = data.get("products", [])

        if not products:
            mapping.status = "not_found"
            await session.commit()
            return
            
        # Extract the very first CPE Name returned (highest relevance)
        cpe_name = products[0].get("cpe", {}).get("cpeName", "")
        if cpe_name.startswith("cpe:2.3:"):
            # cpe:2.3:part:vendor:product:version:update:edition:language:sw_edition:target_sw:target_hw:other
            parts = cpe_name.split(":")
            if len(parts) >= 5:
                # the 3rd index is vendor, 4th is product
                mapping.cpe_vendor = parts[3]
                mapping.cpe_product = parts[4]
                mapping.status = "mapped"
                mapping.confidence = 0.9 # High confidence since it matched NVD directly
                
        await session.commit()
        
    except Exception as e:
        logger.error(f"Error mapping CPE for '{keyword}': {e}")
        mapping.status = "error"
        await session.commit()

async def process_pending_mappings(session: AsyncSession, limit: int = 10):
    """
    Background worker function that picks up to `limit` pending mappings and processes them.
    """
    stmt = select(CPEAliasMapping).where(CPEAliasMapping.status == "pending").limit(limit)
    res = await session.execute(stmt)
    pending = res.scalars().all()
    
    for mapping in pending:
        await trigger_cpe_mapping(session, mapping.id)
