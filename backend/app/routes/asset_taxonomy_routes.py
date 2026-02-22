# backend/app/routes/asset_taxonomy_routes.py


from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, RootModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from sqlalchemy import text

from app.database import get_async_session
from app.auth import dep_current_admin

router = APIRouter(tags=["assets"])

# --------- Schemas ----------
class VendorProduct(BaseModel):
    vendor: str
    product: str
    vendor_display: Optional[str] = None
    product_display: Optional[str] = None
    part: Optional[str] = None

class TaxonomyResponse(RootModel[Dict[str, Dict[str, List[str]]]]):
    pass

def _slug(s: Any) -> str:
    return str(s or "").strip().lower()

# --------- GET /api/assets/vendor-products ----------
@router.get("/api/assets/vendor-products", response_model=List[VendorProduct])
async def get_vendor_products(
    scope: str = "global",  # reserved for future (inventory/global)
    session: AsyncSession = Depends(get_async_session),
    current_user: Any = Depends(dep_current_admin),
):
    # Ambil daftar vendor-product dari product_index
    sql = text("""
        SELECT
            pi.part as part,
            pi.vendor_key as vendor_key,
            pi.product_key as product_key,
            pi.vendor_display as vendor_display,
            pi.product_display as product_display
        FROM product_index pi
        -- NOTE: jika nanti butuh scope=inventory, bisa JOIN ke tabel mapping aset di sini
    """)
    rows = (await session.execute(sql)).mappings().all()

    out: List[VendorProduct] = []
    for r in rows:
        out.append(VendorProduct(
            vendor=_slug(r.get("vendor_key")),
            product=_slug(r.get("product_key")),
            vendor_display=r.get("vendor_display") or None,
            product_display=r.get("product_display") or None,
            part=(r.get("part") or "").strip() or None,
        ))
    # Hilangkan duplikat (kalau ada)
    seen = set()
    uniq: List[VendorProduct] = []
    for vp in out:
        key = (vp.vendor, vp.product)
        if key in seen:
            continue
        seen.add(key)
        uniq.append(vp)
    return uniq

# --------- GET /api/assets/taxonomy ----------
@router.get("/api/assets/taxonomy", response_model=TaxonomyResponse)
async def get_taxonomy(
    scope: str = "global",
    session: AsyncSession = Depends(get_async_session),
    current_user: Any = Depends(dep_current_admin),
):
    # Join product_index + product_versions → kumpulkan versi
    sql = text("""
        SELECT
            pi.vendor_key AS vendor_key,
            pi.product_key AS product_key,
            pv.version    AS version
        FROM product_index pi
        LEFT JOIN product_versions pv
               ON pv.product_id = pi.id
        ORDER BY 1, 2, 3 NULLS LAST
    """)
    rows = (await session.execute(sql)).mappings().all()

    tree: Dict[str, Dict[str, List[str]]] = {}
    for r in rows:
        v = _slug(r.get("vendor_key"))
        p = _slug(r.get("product_key"))
        ver = (r.get("version") or "").strip()
        if not v or not p:
            continue
        tree.setdefault(v, {}).setdefault(p, [])
        if ver:
            if ver not in tree[v][p]:
                tree[v][p].append(ver)

    # Pastikan minimal ["*"] jika tidak ada versi
    for v in list(tree.keys()):
        for p in list(tree[v].keys()):
            if not tree[v][p]:
                tree[v][p] = ["*"]

    return TaxonomyResponse.parse_obj(tree)
