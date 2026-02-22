# backend/app/scrapers/thehackernews.py


from typing import List, Optional
from urllib.parse import urljoin

from bs4 import BeautifulSoup, Tag

from .base import BaseScraper, ScrapedItem


MONTHS = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
]


def _clean(text: str | None) -> Optional[str]:
    if not text:
        return None
    t = " ".join(text.split()).strip()
    return t if t else None


class TheHackerNewsScraper(BaseScraper):
    """
    Scraper untuk https://thehackernews.com/
    Fokus pada headline dan artikel utama.
    """

    SOURCE_NAME = "thehackernews"
    TARGET_URL = "https://thehackernews.com/"

    def _extract_date(self, text: str) -> Optional[str]:
        """Cari tanggal yang valid dalam anchor text."""
        if not text:
            return None

        for m in MONTHS:
            if m in text:
                idx = text.find(m)
                # Ambil 20 char setelahnya → cukup untuk "Nov 24, 2025"
                return text[idx: idx + 20].strip()
        return None

    def _parse_items(self, html: str) -> List[ScrapedItem]:
        soup = BeautifulSoup(html, "lxml")
        items: List[ScrapedItem] = []

        # Selector utama THN
        article_links = soup.select("a.story-link")

        # Fallback tambahan — link berita utama
        if not article_links:
            article_links = soup.select("div.body-post h2 a, h2.home-title a")

        if not article_links:
            return []

        for a in article_links:
            href = a.get("href") or ""
            text = _clean(a.get_text(" ", strip=True))

            if not href or not text:
                continue

            # Skip navigasi & external
            low = href.lower()
            if any(bad in low for bad in [
                "twitter.com", "facebook.com", "linkedin.com",
                "feedburner", "tradepub", "/p/about", "/p/contact",
            ]):
                continue

            # THN hanya valid jika mengandung path /YYYY/MM/
            if "/20" not in low:
                continue

            # Normalize relative URL
            if href.startswith("/"):
                href = urljoin(self.TARGET_URL, href)

            # Extract title
            # THN text format example:
            # "ShadowPad Malware Attack   Nov 24, 2025  Malware / Threat Intel"
            title = text
            if "" in text:
                title = text.split("")[0].strip()

            title = _clean(title)
            if not title:
                continue

            # Date extraction
            date_raw = self._extract_date(text)
            published_at = self._parse_date_candidates(
                date_raw,
                formats=[
                    "%b %d, %Y",
                    "%b %d %Y",
                    "%Y-%m-%d",
                    "%B %d, %Y",
                ],
            )

            # Summary clean
            summary = None
            if "" in text:
                rest = text.split("", 1)[1].strip()
                # buang kategori / metadata
                if len(rest) > 6:
                    summary = rest
                    if len(summary) > 300:
                        summary = summary[:300] + "…"

            if not summary:
                summary = f"Artikel OSINT dari TheHackerNews: {title}"

            items.append(
                ScrapedItem(
                    source=self.SOURCE_NAME,
                    title=title,
                    url=href,
                    published_at=published_at,
                    summary=summary,
                )
            )

        # Dedup
        uniq: dict[str, ScrapedItem] = {}
        for it in items:
            if it.url not in uniq:
                uniq[it.url] = it

        return list(uniq.values())
