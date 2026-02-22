# backend/app/scrapers/base.py


import abc
import logging
from dataclasses import dataclass
from datetime import datetime
from typing import List, Optional

import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)


@dataclass
class ScrapedItem:
    source: str
    title: str
    url: str
    published_at: Optional[datetime]
    summary: Optional[str]


class BaseScraper(abc.ABC):
    """
    Base class untuk semua scraper OSINT blog/news.
    Menyediakan utilitas HTTP dan helper parsing tanggal (dengan alias kompatibel).
    """

    SOURCE_NAME: str = "base"
    TARGET_URL: str = ""

    def __init__(self, timeout: float = 20.0):
        self.timeout = timeout

    async def fetch_html(self, url: Optional[str] = None) -> str:
        """
        Ambil HTML dari URL (default: TARGET_URL).
        Tambahkan header sederhana + follow_redirects agar lebih stabil.
        """
        target = url or self.TARGET_URL
        if not target:
            raise ValueError("TARGET_URL belum di-set di scraper")

        logger.info("Fetching HTML from %s", target)
        headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/120.0 Safari/537.36"
            )
        }
        async with httpx.AsyncClient(timeout=self.timeout, headers=headers, follow_redirects=True) as client:
            resp = await client.get(target)
            resp.raise_for_status()
            return resp.text

    # -------------------- date helpers (kompat semua gaya pemanggilan) --------------------

    @staticmethod
    def parse_date_candidates(raw: str | None, formats: list[str]) -> Optional[datetime]:
        """
        Helper untuk parse tanggal dengan beberapa format (dipanggil statically).
        """
        if not raw:
            return None
        raw = raw.strip()
        for fmt in formats:
            try:
                return datetime.strptime(raw, fmt)
            except ValueError:
                continue
        logger.debug("Gagal parse tanggal '%s' dengan format %s", raw, formats)
        return None

    # Alias kompatibel untuk kode lama yang memanggil BaseScraper._parse_date_candidates(...)
    _parse_date_candidates = parse_date_candidates

    # Alias instance untuk kode yang memanggil self._parse_date_candidates(...)
    def __parse_date_candidates_instance(self, raw: str | None, formats: list[str]) -> Optional[datetime]:
        return BaseScraper.parse_date_candidates(raw, formats)

    # Bind ke nama yang umum dipakai
    def _parse_date_candidates(self, raw: str | None, formats: list[str]) -> Optional[datetime]:  # type: ignore[override]
        return self.__parse_date_candidates_instance(raw, formats)

    # --------------------------------------------------------------------------------------

    @abc.abstractmethod
    def _parse_items(self, html: str) -> List[ScrapedItem]:
        """
        Implementasi parsing HTML spesifik situs.
        """
        raise NotImplementedError

    async def run(self) -> List[ScrapedItem]:
        """
        Main entry: fetch → parse → return items.
        """
        html = await self.fetch_html()
        items = self._parse_items(html)
        logger.info("Scraper %s menghasilkan %d items", self.SOURCE_NAME, len(items))
        return items
