from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from app.database import get_async_session

router = APIRouter(prefix="/api/suggest", tags=["suggest"])

@router.get("/vendors")
async def suggest_vendors(
    q: str = Query(None),
    session: AsyncSession = Depends(get_async_session)
):
    # Compat: return list of strings or dicts
    # Queries unique vendors from product_index or assets
    sql = text("SELECT DISTINCT vendor_key FROM product_index ORDER BY 1 LIMIT 50")
    if q:
        sql = text("SELECT DISTINCT vendor_key FROM product_index WHERE vendor_key ILIKE :q ORDER BY 1 LIMIT 50")
        rows = await session.execute(sql, {"q": f"%{q}%"})
    else:
        rows = await session.execute(sql)
    
    return [r[0] for r in rows]

@router.get("/products")
async def suggest_products(
    vendor: str = Query(...),
    q: str = Query(None),
    session: AsyncSession = Depends(get_async_session)
):
    sql_str = "SELECT DISTINCT product_key FROM product_index WHERE vendor_key ILIKE :v"
    params = {"v": vendor}
    if q:
        sql_str += " AND product_key ILIKE :q"
        params["q"] = f"%{q}%"
    sql_str += " ORDER BY 1 LIMIT 50"
    
    rows = await session.execute(text(sql_str), params)
    return [r[0] for r in rows]

@router.get("/versions")
async def suggest_versions(
    vendor: str = Query(...),
    product: str = Query(...),
    q: str = Query(None),
    session: AsyncSession = Depends(get_async_session)
):
    # join product_versions
    sql_str = """
        SELECT DISTINCT pv.version 
        FROM product_versions pv
        JOIN product_index pi ON pi.id = pv.product_id
        WHERE pi.vendor_key ILIKE :v AND pi.product_key ILIKE :p
    """
    params = {"v": vendor, "p": product}
    if q:
        sql_str += " AND pv.version ILIKE :q"
        params["q"] = f"%{q}%"
    sql_str += " ORDER BY 1 LIMIT 50"
    
    rows = await session.execute(text(sql_str), params)
    return [r[0] for r in rows]
