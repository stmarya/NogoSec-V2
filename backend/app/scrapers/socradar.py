# backend/app/scrapers/socradar.py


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


class SOCRadarScraper(BaseScraper):
    """
    Scraper untuk https://socradar.io/blog/
    Fokus pada kartu artikel utama.
    """

    SOURCE_NAME = "socradar"
    TARGET_URL = "https://socradar.io/blog/"

    # ----------------------------------------------------------------------
    # Ambil tanggal di sekitar anchor
    # ----------------------------------------------------------------------
    def _extract_date_near(self, node: Tag) -> Optional[str]:
        if not isinstance(node, Tag):
            return None

        parent = node.parent
        if not isinstance(parent, Tag):
            return None

        text = parent.get_text(" ", strip=True)

        for month in MONTHS:
            if month in text:
                idx = text.find(month)
                candidate = text[idx : idx + 20]  # cukup panjang untuk "Nov 12, 2025"
                return candidate.strip()

        return None

    # ----------------------------------------------------------------------
    # Ambil summary singkat
    # ----------------------------------------------------------------------
    def _extract_summary_near(self, node: Tag) -> Optional[str]:
        if not isinstance(node, Tag):
            return None

        parent = node.parent
        if not isinstance(parent, Tag):
            return None

        text = parent.get_text(" ", strip=True)
        title = node.get_text(" ", strip=True)

        # Hilangkan judul
        if title and title in text:
            text = text.replace(title, "")

        # Hilangkan CTA
        for bad in ["Learn More", "Read More", "Continue Reading"]:
            text = text.replace(bad, "")

        cleaned = _clean(text)
        return cleaned

    # ----------------------------------------------------------------------
    # Parse list artikel
    # ----------------------------------------------------------------------
    def _parse_items(self, html: str) -> List[ScrapedItem]:
        soup = BeautifulSoup(html, "lxml")
        items: List[ScrapedItem] = []

        # Ambil semua link dari heading h3-h6
        title_links: List[Tag] = []
        for tag in ["h3", "h4", "h5", "h6"]:
            title_links.extend(soup.select(f"{tag} a"))

        for a in title_links:
            href = a.get("href") or ""
            title = _clean(a.get_text(" ", strip=True))

            if not href or not title:
                continue

            # Skip jika bukan artikel (CTA, career, academy, dsb)
            low = href.lower()
            if (
                "academy.socradar.io" in low
                or "breezy.hr" in low
                or "/tag/" in low
                or "/category/" in low
                or "mailto:" in low
            ):
                continue

            # Jadikan absolute URL
            if href.startswith("/"):
                href = urljoin(self.TARGET_URL, href)

            date_raw = self._extract_date_near(a)
            published_at = self._parse_date_candidates(
                date_raw,
                formats=[
                    "%b %d, %Y",
                    "%B %d, %Y",
                    "%Y-%m-%d",
                    "%Y-%m-%dT%H:%M:%S%z",
                ],
            )

            summary = self._extract_summary_near(a)
            if summary:
                # ringkas panjang
                if len(summary) > 600:
                    summary = summary[:600] + "…"
            else:
                summary = f"Artikel OSINT dari SOCRadar: {title}"

            # Tambahkan item
            items.append(
                ScrapedItem(
                    source=self.SOURCE_NAME,
                    title=title,
                    url=href,
                    published_at=published_at,
                    summary=summary,
                )
            )

        # Dedup berdasarkan URL
        uniq: dict[str, ScrapedItem] = {}
        for it in items:
            if it.url not in uniq:
                uniq[it.url] = it

        return list(uniq.values())
