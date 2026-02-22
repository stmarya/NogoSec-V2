# backend/app/scrapers/hackingarticles.py


from typing import List, Optional
from datetime import datetime

import httpx
from bs4 import BeautifulSoup

from .base import BaseScraper, ScrapedItem


def _norm(text: str | None) -> Optional[str]:
    """Normalize whitespace."""
    if not text:
        return None
    return " ".join(text.split())


def _trim(text: str | None, limit: int = 1200) -> Optional[str]:
    """Trim long text safely."""
    if not text:
        return None
    t = text.strip()
    return (t[:limit] + "…") if len(t) > limit else t


class HackingArticlesScraper(BaseScraper):
    """
    Scraper untuk https://www.hackingarticles.in/
    - Async
    - Mengambil item utama dari homepage
    - Summary aman (meta description → heading → bullet → fallback safe)
    """

    SOURCE_NAME = "hackingarticles"
    TARGET_URL = "https://www.hackingarticles.in/"

    # ============================================================================
    # BUILD OUTLINE (async version)
    # ============================================================================
    async def _build_outline_from_article(self, url: str) -> Optional[str]:
        """
        Ambil meta description + heading/bullet sebagai outline aman.
        Tanpa copy paragraf panjang (menghindari copyright).
        """
        try:
            async with httpx.AsyncClient(
                timeout=self.timeout,
                follow_redirects=True,
                headers={
                    "User-Agent": (
                        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                        "AppleWebKit/537.36 (KHTML, like Gecko) "
                        "Chrome/120.0 Safari/537.36"
                    )
                }
            ) as client:
                r = await client.get(url)
                r.raise_for_status()
                html = r.text
        except Exception:
            return None

        soup = BeautifulSoup(html, "lxml")

        # Meta description
        meta_desc = None
        m = soup.select_one('meta[name="description"], meta[property="og:description"]')
        if m:
            meta_desc = _norm(m.get("content"))

        # Heading list
        topics: list[str] = []

        # Collect h2/h3 as bullet points
        for h in soup.select("h2, h3"):
            txt = _norm(h.get_text(" ", strip=True))
            if txt:
                topics.append(f"- {txt}")
            if len(topics) >= 12:    # limit heavy lists
                break

        # Add li items only if still short
        if len(topics) < 12:
            for li in soup.select("ul li"):
                txt = _norm(li.get_text(" ", strip=True))
                if txt and len(txt) > 6:
                    topics.append(f"- {txt}")
                if len(topics) >= 15:
                    break

        parts = []
        if meta_desc:
            parts.append(meta_desc)
        if topics:
            parts.append("\n".join(topics))

        outline = "\n".join(parts).strip() if parts else None
        return _trim(outline, limit=1200)

    # ============================================================================
    # PARSE ITEMS FROM HOMEPAGE
    # ============================================================================
    def _parse_items(self, html: str) -> List[ScrapedItem]:
        soup = BeautifulSoup(html, "lxml")
        items: List[ScrapedItem] = []

        # WordPress typical structures
        articles = soup.select("article.post, article")
        if not articles:
            articles = soup.select("h2.entry-title a, h2 a")  # fallback

        seen_urls: set[str] = set()

        for article in articles:
            # -------------------------------------------------------
            # Find anchor/title
            # -------------------------------------------------------
            title_tag = None
            if hasattr(article, "select_one"):
                title_tag = (
                    article.select_one("h2.entry-title a")
                    or article.select_one("a")
                )
            elif getattr(article, "name", "") == "a":
                title_tag = article

            if not title_tag:
                continue

            title = _norm(title_tag.get_text(strip=True))
            url = (title_tag.get("href") or "").strip()

            if not url or not title:
                continue
            if url in seen_urls:
                continue
            seen_urls.add(url)

            # -------------------------------------------------------
            # Date parsing (fix: use instance version)
            # -------------------------------------------------------
            date_raw = None
            time_tag = None
            if hasattr(article, "select_one"):
                time_tag = article.select_one(
                    "time, span.posted-on time, time.entry-date"
                )
            if time_tag:
                date_raw = time_tag.get("datetime") or time_tag.get_text(strip=True)

            published_at: Optional[datetime] = self._parse_date_candidates(
                date_raw,
                formats=[
                    "%Y-%m-%d",
                    "%Y-%m-%dT%H:%M:%S%z",
                    "%b %d, %Y",
                    "%B %d, %Y",
                ],
            )

            # -------------------------------------------------------
            # Summary extraction
            # -------------------------------------------------------
            summary: Optional[str] = None

            # Priority 1: entry-summary
            if hasattr(article, "select_one"):
                s_tag = article.select_one("div.entry-summary, div.post-excerpt")
                if s_tag:
                    summary = _trim(_norm(s_tag.get_text(" ", strip=True)), 600)

            # Priority 2: first long <p> in article content
            if (not summary or len(summary) < 150) and hasattr(article, "select"):
                ps = article.select("p")
                for p in ps:
                    txt = _norm(p.get_text(" ", strip=True))
                    if txt and len(txt) > 80:
                        summary = _trim(txt, 600)
                        break

            # Priority 3: async outline scraping
            if not summary or len(summary) < 150:
                # NOTE: async required → stored for later fill
                summary = None  # we fill later in run()

            items.append(
                ScrapedItem(
                    source=self.SOURCE_NAME,
                    title=title,
                    url=url,
                    published_at=published_at,
                    summary=summary,
                )
            )

        return items

    # ============================================================================
    # RUN (override) — because we need async outline fetching for missing summary
    # ============================================================================
    async def run(self) -> List[ScrapedItem]:
        html = await self.fetch_html()
        items = self._parse_items(html)

        # Fetch outline for items missing summary
        for it in items:
            if not it.summary or len(it.summary) < 150:
                outline = await self._build_outline_from_article(it.url)
                if outline:
                    it.summary = outline
                else:
                    # Safe fallback
                    it.summary = _trim(
                        f"[Hacking Articles] Artikel: {it.title}. "
                        f"Konten teknis tersedia di sumber asli.",
                        480,
                    )

        return items
