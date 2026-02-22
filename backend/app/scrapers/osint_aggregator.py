# backend/app/scrapers/osint_aggregator.py


import asyncio
import logging
from datetime import datetime
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

from .base import ScrapedItem
from .hackingarticles import HackingArticlesScraper
from .thehackernews import TheHackerNewsScraper
from .socradar import SOCRadarScraper

logger = logging.getLogger(__name__)

# Peta nama → kelas scraper
SCRAPERS = {
    "hackingarticles": HackingArticlesScraper,
    "thehackernews": TheHackerNewsScraper,
    "socradar": SOCRadarScraper,
}


async def _run_scraper(
    name: str,
    limit_per_source: int,
    timeout: float,
) -> Tuple[str, List[ScrapedItem]]:
    """
    Jalankan satu scraper dan kembalikan (nama_sumber, items).
    Bila gagal, kembalikan list kosong — agar sumber lain tetap jalan.
    """
    if name not in SCRAPERS:
        logger.warning("Scraper '%s' tidak dikenal", name)
        return name, []

    cls = SCRAPERS[name]

    try:
        scraper = cls(timeout=timeout)
        items = await scraper.run()

        # pastikan selalu list
        if not isinstance(items, list):
            items = list(items or [])

        if limit_per_source > 0:
            items = items[:limit_per_source]

        return name, items

    except Exception as exc:
        logger.warning("Scraper '%s' gagal: %s", name, exc, exc_info=True)
        return name, []


async def scrape_all_sources(
    sources: Optional[Iterable[str]] = None,
    limit_per_source: int = 10,
    timeout: float = 20.0,
) -> List[ScrapedItem]:
    """
    Jalankan scraping beberapa sumber paralel.
    """
    # Normalisasi sumber
    if sources:
        chosen = [s for s in {s.lower().strip() for s in sources} if s in SCRAPERS]
    else:
        chosen = list(SCRAPERS.keys())

    if not chosen:
        return []

    # Parallel execution
    tasks = [
        _run_scraper(name, limit_per_source=limit_per_source, timeout=timeout)
        for name in chosen
    ]
    results: Sequence[Tuple[str, List[ScrapedItem]]] = await asyncio.gather(*tasks)

    # Flatten
    all_items: List[ScrapedItem] = []
    for _name, items in results:
        all_items.extend(items or [])

    # Sort by newest
    all_items.sort(
        key=lambda x: x.published_at or datetime.min,
        reverse=True,
    )
    return all_items
