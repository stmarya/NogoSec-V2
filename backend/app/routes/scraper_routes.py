# backend/app/routes/scraper_routes.py  (FULL FINAL VERSION)


from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.deps.rbac import get_current_user  # sesuaikan dengan deps auth kamu
from app.deps.tenant import get_active_tenant  # kalau mau tenant-aware
from app.scrapers.example_scraper import ExampleScraper, ScrapedItem

router = APIRouter(prefix="/scrape", tags=["scraper"])


class ScrapedItemOut(BaseModel):
    source: str
    title: str
    url: str
    published_at: str | None
    description: str | None


@router.post(
    "/example",
    response_model=List[ScrapedItemOut],
    status_code=status.HTTP_200_OK,
    summary="Trigger web scraping contoh",
)
async def scrape_example(
    _user=Depends(get_current_user),
    _tenant=Depends(get_active_tenant),
):
    """
    Jalankan web scraping ke situs contoh.

    - Sementara: hanya return hasil scraping (belum disimpan ke DB)
    - Next step: mapping ke model SQLAlchemy dan simpan ke PostgreSQL / Elasticsearch
    """
    scraper = ExampleScraper()
    try:
        items: List[ScrapedItem] = await scraper.run()
    except Exception as exc:  # pragma: no cover
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gagal melakukan scraping: {exc}",
        )

    result: List[ScrapedItemOut] = []
    for item in items:
        result.append(
            ScrapedItemOut(
                source=item.source,
                title=item.title,
                url=item.url,
                published_at=item.published_at.isoformat()
                if item.published_at
                else None,
                description=item.description,
            )
        )
    return result
