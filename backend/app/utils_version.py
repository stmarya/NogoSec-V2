# utils_version.py
import re
from packaging import version as pysemver  # semver/pep440
# Untuk rpm/dpkg: pada MVP, fallback komparasi tuple numerik; bisa diganti rpmvercmp/dpkg nanti.

from typing import Dict, Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

CURATED_CPE_ALIASES: Dict[Tuple[str, str], Tuple[str, str]] = {
    ("microsoft_corporation", "windows"): ("microsoft", "windows"),
    ("ms", "windows"): ("microsoft", "windows"),
    ("apache", "httpd"): ("apache", "http_server"),
    ("mozilla", "firefox"): ("mozilla", "firefox"),
    ("f5_networks", "big-ip_edge_client_components_all_users"): ("f5", "big-ip_access_policy_manager_client"),
    ("f5_networks", "big-ip_edge_client_components"): ("f5", "big-ip_access_policy_manager_client"),
}

async def normalize_vendor_product(vendor: str, product: str, session: Optional[AsyncSession] = None) -> Tuple[Optional[str], Optional[str]]:
    def norm(s):
        s = (s or "").lower().strip()
        # Remove common suffixes
        for suffix in [" inc.", " inc", " corp.", " corp", " llc", " ltd.", " ltd", " gmbh", " s.a."]:
            if s.endswith(suffix):
                s = s[:-len(suffix)].strip()
        # Replace spaces/special chars with underscores (common in CPE)
        # Keep alphanumeric, underscores, hyphens. Replace others with _
        s = re.sub(r'[^a-z0-9\-\_]+', '_', s)
        return s.strip('_')

    v = norm(vendor)
    p = norm(product)
    
    # 1. Pro CPE Alias Cache (Database Layer)
    if session:
        try:
            # We look up based on the raw inputs stripped, or normalized? The raw inputs are best 
            # because the mapper stores them as they came in.
            rv = (vendor or "").lower().strip()
            rp = (product or "").lower().strip()
            
            res = await session.execute(
                text("SELECT cpe_vendor, cpe_product FROM cpe_alias_mapping WHERE raw_vendor = :rv AND raw_product = :rp AND status = 'mapped'"),
                {"rv": rv, "rp": rp}
            )
            mapped = res.fetchone()
            if mapped:
                return mapped[0], mapped[1]
        except Exception:
            pass # Fallback to manual if DB fails
    
    # 2. Common Aliases (Manual Mapping Fallback)
    # Check strict alias
    if (v, p) in CURATED_CPE_ALIASES:
        return CURATED_CPE_ALIASES[(v, p)]
        
    # Check simplified vendor alias
    vendor_aliases = {
        "microsoft_corporation": "microsoft",
        "oracle_corporation": "oracle",
        "adobe_systems": "adobe",
        "google_llc": "google",
        "trend_micro": "trendmicro", # sometimes without space
    }
    if v in vendor_aliases:
        v = vendor_aliases[v]
        
    return v, p

def cmp_semver(a: str, b: str) -> int:
    try:
        va, vb = pysemver.parse(a), pysemver.parse(b)
        if va < vb: return -1
        if va > vb: return 1
        return 0
    except Exception:
        # fallback: semua elemen jadi str agar tidak error saat dibandingkan
        def tok(s): return [str(x) for x in re.split(r'[\.\-\+_]', s)]
        ta, tb = tok(a or ""), tok(b or "")
        return (ta > tb) - (ta < tb)

def in_range(asset_ver: str, start_inc=None, start_exc=None, end_inc=None, end_exc=None) -> bool:
    if not asset_ver: 
        return False
    if asset_ver == "*":
        return True
    if start_inc and cmp_semver(asset_ver, start_inc) < 0: return False
    if start_exc and cmp_semver(asset_ver, start_exc) <= 0: return False
    if end_inc   and cmp_semver(asset_ver, end_inc)   > 0: return False
    if end_exc   and cmp_semver(asset_ver, end_exc)   >= 0: return False
    return True
