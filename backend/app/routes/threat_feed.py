# app/routes/threat_feed.py
"""
LEGACY WRAPPER — dipertahankan hanya untuk kompatibilitas endpoint lama.

- /fetch-nvd  -> meneruskan ke pipeline terpusat (run_pipeline)
- Endpoint enrich/detail CVE dipindahkan ke: app/routes/cve_enrich_routes.py

Catatan:
- Tidak ada lagi logika fetch NVD langsung di file ini agar tidak terjadi duplikasi.
- Gunakan endpoint baru resmi: POST /api/cves/pipeline/run
"""


from fastapi import APIRouter, Query, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.services.cve_pipeline import run_pipeline

router = APIRouter(tags=["Legacy Threat Feed"])  # tanpa prefix untuk menjaga rute lama


@router.post("/fetch-nvd")
async def legacy_fetch_nvd(
    days: int = Query(7, ge=1, le=60, description="Fetch delta CVEs dalam *days* terakhir via pipeline"),
    fill_vendor_product: bool = Query(True, description="Isi kolom assets.vendor/product jika masih kosong"),
    session: AsyncSession = Depends(get_async_session),
):
    """
    Wrapper yang memanggil pipeline terpusat.
    Endpoint ini deprecated — gunakan **POST /api/cves/pipeline/run**.
    """
    summary = await run_pipeline(
        session,
        run_nvd_etl=True,
        last_days=days,
        fill_vendor_product_cols=fill_vendor_product,
    )
    await session.commit()
    return {
        "ok": True,
        "deprecated": True,
        "use_instead": "/api/cves/pipeline/run",
        "summary": summary,
    }
