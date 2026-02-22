# app/routes/osint_generate_routes.py


from datetime import datetime, timezone
from typing import Optional

import httpx
from bs4 import BeautifulSoup
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, HttpUrl, Field, validator

from app.deps.rbac import get_current_user, get_current_admin
from app.deps.tenant import get_active_tenant

from app.services.llm_client import (
    generate_cti_article_from_source_text,
    generate_osint_hybrid_article,
    LLMError,
)

# =============================================================================
# FIX: Prefix harus selaras dengan FE → /api/osint
# =============================================================================

router = APIRouter(prefix="/api/osint", tags=["osint-generate"])


# =============================================================================
# INPUT MODEL
# =============================================================================

class GenerateArticleIn(BaseModel):
    source: str = Field(..., description="Nama sumber: thehackernews, socradar, hackingarticles, dll")
    title: str = Field(..., description="Judul artikel asli")
    url: HttpUrl = Field(..., description="URL artikel asli")
    normalized_description: Optional[str] = Field(None, description="Deskripsi singkat (opsional)")
    language: str = Field("id", description="Bahasa: id / en")

    @validator("language")
    def validate_lang(cls, v):
        v = v.lower().strip()
        if v not in ("id", "en"):
            return "id"
        return v


# =============================================================================
# OUTPUT MODELS
# =============================================================================

class GeneratedArticleOut(BaseModel):
    original_source: str
    original_title: str
    original_url: HttpUrl
    generated_title: str
    generated_article: str
    created_at: datetime


class HybridArticleOut(BaseModel):
    headline: str
    markdown: str
    html: str
    word_count: int
    source_name: str
    source_url: HttpUrl
    created_at: datetime


# =============================================================================
# INTERNAL: Fetch & Extract Article Text
# =============================================================================

async def _fetch_article_text(url: str) -> str:
    """
    Ambil HTML → extract main article text.
    Dipakai oleh mode CTI & Hybrid.
    """
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.get(url)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gagal mengambil konten artikel: {exc}"
        )

    if resp.status_code >= 400:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Gagal mengambil konten artikel (HTTP {resp.status_code})."
        )

    html = resp.text
    soup = BeautifulSoup(html, "lxml")

    # Additional selectors for compatibility
    selectors = [
        "article",
        "div.entry-content",
        "div.post-content",
        "div.single-post-content",
        "div.blog-post-content",
        "section.article-body",
        "div.content",
        "div.post-body",
        "div#content",
        "div#main",
    ]

    texts: list[str] = []

    for selector in selectors:
        node = soup.select_one(selector)
        if not node:
            continue

        blocks = node.find_all(["p", "li"])
        for blk in blocks:
            text = blk.get_text(" ", strip=True)
            if text and len(text) > 40:
                texts.append(text)

        if texts:
            break

    # ultimate fallback
    if not texts:
        for p in soup.find_all("p"):
            t = p.get_text(" ", strip=True)
            if t and len(t) > 40:
                texts.append(t)

    article_text = "\n\n".join(texts).strip()

    MAX_LEN = 12000
    if len(article_text) > MAX_LEN:
        article_text = article_text[:MAX_LEN]

    if len(article_text) < 200:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Konten artikel terlalu sedikit untuk diproses."
        )

    return article_text


# =============================================================================
# ENDPOINT 1 — LEGACY CTI (masih disediakan)
# =============================================================================

@router.post(
    "/generate-article",
    response_model=GeneratedArticleOut,
    status_code=status.HTTP_200_OK,
    summary="Generate CTI article (mode lama / legacy)"
)
async def generate_article_from_osint(
    payload: GenerateArticleIn,
    _user=Depends(get_current_admin),
    _tenant=Depends(get_active_tenant),
):
    source_text = await _fetch_article_text(str(payload.url))

    try:
        body = await generate_cti_article_from_source_text(
            source_name=payload.source,
            original_title=payload.title,
            original_url=str(payload.url),
            source_text=source_text,
            language=payload.language,
        )
    except LLMError as exc:
        import traceback
        print("\n======= OSINT GENERATE STRUCTURED ERROR =======")
        traceback.print_exc()
        print("===============================================\n")
        raise HTTPException(502, detail=str(exc))
    except Exception as exc:
        import traceback
        print("\n======= UNEXPECTED ERROR (STRUCTURED) =======")
        traceback.print_exc()
        print("==============================================\n")
        raise HTTPException(502, detail=f"Unexpected error: {exc}")

    return GeneratedArticleOut(
        original_source=payload.source,
        original_title=payload.title,
        original_url=payload.url,
        generated_title=f"Analisis CTI: {payload.title}",
        generated_article=body,
        created_at=datetime.now(timezone.utc),
    )


# =============================================================================
# ENDPOINT 2 — NEW HYBRID OSINT ARTICLE
# =============================================================================

@router.post(
    "/generate-article-hybrid",
    response_model=HybridArticleOut,
    status_code=status.HTTP_200_OK,
    summary="Generate artikel OSINT dengan Hybrid Style (headline + markdown + html)"
)
async def generate_hybrid_article_from_osint(
    payload: GenerateArticleIn,
    _user=Depends(get_current_admin),
    _tenant=Depends(get_active_tenant),
):

    # 1. Fetch article content
    source_text = await _fetch_article_text(str(payload.url))

    # 2. Generate Hybrid OSINT Style
    try:
        hybrid = await generate_osint_hybrid_article(
            source_name=payload.source,
            original_title=payload.title,
            original_url=str(payload.url),
            source_text=source_text,
            language=payload.language,
        )
    except LLMError as exc:
        import traceback
        print("\n======= OSINT HYBRID LLM ERROR =======")
        traceback.print_exc()
        print("======================================\n")
        raise HTTPException(502, detail=str(exc))
    except Exception as exc:
        import traceback
        print("\n======= UNEXPECTED ERROR (HYBRID) =======")
        traceback.print_exc()
        print("=========================================\n")
        raise HTTPException(502, detail=f"Unexpected error: {exc}")

    # 3. Return standardized output
    return HybridArticleOut(
        headline=hybrid["headline"],
        markdown=hybrid["markdown"],
        html=hybrid["html"],
        word_count=hybrid["word_count"],
        source_name=payload.source,
        source_url=payload.url,
        created_at=datetime.now(timezone.utc),
    )
