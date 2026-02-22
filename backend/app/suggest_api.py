# suggest_api.py
from fastapi import APIRouter, Query
from sqlalchemy import text
from app.database import async_session
router = APIRouter(prefix="/suggest", tags=["suggest"])

@router.get("/vendors")
async def suggest_vendors(q: str = Query(..., min_length=1)):
    sql = text("""
      SELECT vendor_display AS label, vendor_key AS key, SUM(cve_count) AS score
      FROM product_index
      WHERE vendor_display ILIKE :prefix OR vendor_key ILIKE :prefix
      GROUP BY vendor_display, vendor_key
      ORDER BY (vendor_display ILIKE :prefix) DESC, score DESC
      LIMIT 10
    """)
    async with async_session() as s:
        rows = (await s.execute(sql, {"prefix": f"%{q}%"})).mappings().all()
    return [{"label": r["label"], "key": r["key"]} for r in rows]

@router.get("/products")
async def suggest_products(vendor_key: str, q: str = Query("", min_length=0)):
    sql = text("""
      SELECT product_display AS label, product_key AS key, part, cve_count
      FROM product_index
      WHERE vendor_key=:vk AND (product_display ILIKE :prefix OR product_key ILIKE :prefix)
      ORDER BY (product_display ILIKE :prefix) DESC, cve_count DESC
      LIMIT 10
    """)
    async with async_session() as s:
        rows = (await s.execute(sql, {"vk": vendor_key.lower(), "prefix": f"%{q}%"})).mappings().all()
    return [{"label": r["label"], "key": r["key"], "part": r["part"]} for r in rows]

@router.get("/versions")
async def suggest_versions(vendor_key: str, product_key: str, q: str = Query("", min_length=0)):
    sql = text("""
      SELECT version AS label
      FROM product_versions pv
      JOIN product_index pi ON pv.product_id=pi.id
      WHERE pi.vendor_key=:vk AND pi.product_key=:pk AND version ILIKE :prefix
      ORDER BY pv.vuln_count DESC, version DESC NULLS LAST
      LIMIT 10
    """)
    async with async_session() as s:
        rows = (await s.execute(sql, {"vk": vendor_key.lower(), "pk": product_key.lower(), "prefix": f"{q}%"})).mappings().all()
    return [{"label": r["label"]} for r in rows]
