# app/routes/osint_scraper_routes.py


import os
import asyncio
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.deps.rbac import get_current_user, get_current_admin
from app.deps.tenant import get_active_tenant
from app.database import get_async_session, engine

# Scraper & normalizer
from app.scrapers.osint_aggregator import scrape_all_sources
from app.osint_normalizer import build_cti_description

# LLM services
from app.services.llm_client import (
    LLMError,
    generate_cti_article_from_source_text,
    generate_structured_cti_article_from_source_text,
)

# DB
from app.models.osint_article import OsintArticle
from app.models.osint_draft import OsintDraft
from app.schemas.osint_article import (
    OSINTArticleGenerateRequest,
    OSINTArticleResponse,
)

# ================================================================
# PREFIX FIX — fully aligned with FE
# ================================================================
router = APIRouter(prefix="/api/osint", tags=["osint-scraper"])


# =====================================================================
# SCRAPER OUTPUT (minimal summary — no duplication)
# =====================================================================
class OSINTItemOut(BaseModel):
    source: str
    title: str
    url: str
    published_at: Optional[str]
    summary: Optional[str] = None
    normalized_description: str


# =====================================================================
# INPUT OUTPUT — LEGACY GENERATE ARTICLE (non-structured)
# =====================================================================
class OSINTGenerateIn(BaseModel):
    source_name: str
    original_title: str
    original_url: str
    source_text: str
    language: str = Field("id")

    @staticmethod
    def validate_language(v: str) -> str:
        v = (v or "id").strip().lower()
        return "en" if v == "en" else "id"


class OSINTGenerateOut(BaseModel):
    source_name: str
    original_title: str
    original_url: str
    language: str
    generated_article: str


# =====================================================================
# HELPERS
# =====================================================================

SYSTEM_USER_ID = "system"

def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _parse_sources_param(s: Optional[str]) -> Optional[List[str]]:
    if not s:
        return None
    return [x.strip() for x in s.split(",") if x.strip()]


async def _upsert_drafts(
    session: AsyncSession,
    tenant_slug: str,
    items: List[dict],
) -> int:
    """
    Simpan hasil scrape → osint_drafts
    Dedup by (tenant_slug, original_url)
    """
    if not items:
        return 0

    urls = [it["url"] for it in items if it.get("url")]
    if not urls:
        return 0

    existed_stmt = select(OsintDraft.original_url).where(
        OsintDraft.tenant_slug == tenant_slug,
        OsintDraft.original_url.in_(urls)
    )
    existed = set((await session.execute(existed_stmt)).scalars().all())

    inserted = 0
    for it in items:
        url = it.get("url")
        if not url or url in existed:
            continue

        source_text = (it.get("summary") or "").strip()
        if not source_text:
            source_text = it.get("normalized_description") or ""

        row = {
            "tenant_slug": tenant_slug,
            "created_by": SYSTEM_USER_ID,
            "source_name": it.get("source") or "unknown",
            "original_title": it.get("title") or "",
            "original_url": url,
            "source_text": source_text,
            "status": "pending",
            "created_at": _now_utc(),
            "updated_at": _now_utc(),
        }

        await session.execute(insert(OsintDraft).values(**row))
        inserted += 1

    if inserted:
        await session.commit()

    return inserted


# =====================================================================
# 1) SCRAPE — return list only
# =====================================================================
@router.get(
    "/scrape",
    response_model=List[OSINTItemOut],
    summary="Scrape sumber eksternal OSINT + normalisasi CTI"
)
async def scrape_osint(
    sources: Optional[str] = Query(None),
    _user=Depends(get_current_admin),
    _tenant=Depends(get_active_tenant),
):
    source_list = _parse_sources_param(sources)

    try:
        items = await scrape_all_sources(source_list)
    except Exception as exc:
        raise HTTPException(502, f"Gagal scraping OSINT: {exc}")

    out = []
    for it in items:
        out.append(
            OSINTItemOut(
                source=it.source,
                title=it.title,
                url=it.url,
                published_at=it.published_at.isoformat() if it.published_at else None,
                summary=None,
                normalized_description=build_cti_description(it),
            )
        )
    return out


# =====================================================================
# 1b) SCRAPE → INSERT INTO DRAFTS
# =====================================================================
@router.post(
    "/scrape/run-now-to-drafts",
    summary="Scrape lalu simpan ke osint_drafts (dedup)"
)
async def scrape_run_now_to_drafts(
    sources: Optional[str] = Query(None),
    limit_per_source: int = Query(10, ge=1, le=50),
    session: AsyncSession = Depends(get_async_session),
    _user=Depends(get_current_admin),
    tenant=Depends(get_active_tenant),
):
    source_list = _parse_sources_param(sources)

    try:
        items = await scrape_all_sources(source_list, limit_per_source=limit_per_source)
    except Exception as exc:
        raise HTTPException(502, f"Scrape failed: {exc}")

    prepared = []
    for it in items:
        prepared.append(
            {
                "source": it.source,
                "title": it.title,
                "url": it.url,
                "published_at": it.published_at.isoformat() if it.published_at else None,
                "summary": None,
                "normalized_description": build_cti_description(it),
            }
        )

    tenant_slug = getattr(tenant, "slug", "default")
    inserted = await _upsert_drafts(session, tenant_slug, prepared)

    return {
        "tenant": tenant_slug,
        "sources": source_list or "all",
        "fetched": len(items),
        "inserted": inserted,
    }


# =====================================================================
# 2) GENERATE ARTICLE (legacy, non-structured)
# =====================================================================
@router.post(
    "/generate-article",
    response_model=OSINTGenerateOut,
    summary="Generate artikel CTI (mode lama)"
)
async def generate_article(
    payload: OSINTGenerateIn,
    _user=Depends(get_current_admin),
    _tenant=Depends(get_active_tenant),
):
    try:
        text = await generate_cti_article_from_source_text(
            source_name=payload.source_name,
            original_title=payload.original_title,
            original_url=payload.original_url,
            source_text=payload.source_text,
            language=payload.validate_language(payload.language),
        )
    except LLMError as exc:
        raise HTTPException(502, str(exc))

    return OSINTGenerateOut(
        source_name=payload.source_name,
        original_title=payload.original_title,
        original_url=payload.original_url,
        language=payload.language,
        generated_article=text,
    )


# =====================================================================
# 3) GENERATE STRUCTURED → SAVE AS DRAFT
# =====================================================================
@router.post(
    "/generate-article-structured",
    response_model=OSINTArticleResponse,
    summary="Generate CTI structured article + save to DB"
)
async def generate_article_structured(
    payload: OSINTArticleGenerateRequest,
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_admin),
    tenant=Depends(get_active_tenant),
):
    try:
        data = await generate_structured_cti_article_from_source_text(
            source_name=payload.source_name,
            original_title=payload.original_title,
            original_url=payload.original_url,
            source_text=payload.source_text,
            language=payload.language,
        )
    except LLMError as exc:
        raise HTTPException(502, str(exc))

    article = OsintArticle(
        tenant_slug=getattr(tenant, "slug", "default"),
        created_by=str(getattr(current_user, "id", None)),
        source_name=payload.source_name,
        original_title=payload.original_title,
        original_url=payload.original_url,
        language=payload.language,
        article=data["article"],
        risk_level=data.get("risk_level"),
        impacts=data.get("impacts", []),
        mitigations=data.get("mitigations", []),
        stats=data.get("stats", []),
        glossary=data.get("glossary", []),
    )

    session.add(article)
    await session.commit()
    await session.refresh(article)

    return OSINTArticleResponse.model_validate(article, from_attributes=True)


# =====================================================================
# 4) SCHEDULER (background auto-scrape)
# =====================================================================
async def periodic_scrape_task(app, every_minutes: int = 30):
    every_env = os.getenv("OSINT_SCRAPER_EVERY_MINUTES")
    if every_env and every_env.isdigit():
        every_minutes = max(1, int(every_env))

    tenant_slug = os.getenv("OSINT_SCRAPER_TENANT_SLUG", "default")
    sources_env = os.getenv("OSINT_SCRAPER_SOURCES", "")
    src_list = _parse_sources_param(sources_env)

    limit_env = os.getenv("OSINT_SCRAPER_LIMIT_PER_SOURCE", "10")
    try:
        limit_per_source = max(1, min(50, int(limit_env)))
    except Exception:
        limit_per_source = 10

    # session factory
    session_factory = async_sessionmaker(bind=engine, expire_on_commit=False)

    print(f"[SCRAPER] Started every {every_minutes} min, tenant={tenant_slug}")

    await asyncio.sleep(5)

    while True:
        try:
            items = await scrape_all_sources(src_list, limit_per_source=limit_per_source)

            prepared = []
            for it in items:
                prepared.append(
                    {
                        "source": it.source,
                        "title": it.title,
                        "url": it.url,
                        "summary": None,
                        "normalized_description": build_cti_description(it),
                    }
                )

            async with session_factory() as session:
                inserted = await _upsert_drafts(session, tenant_slug, prepared)

            print(f"[SCRAPER] {datetime.utcnow().isoformat()}Z "
                  f"scraped={len(items)} inserted={inserted}")
        except Exception as e:
            print("[SCRAPER] periodic error:", e)

        await asyncio.sleep(every_minutes * 60)
