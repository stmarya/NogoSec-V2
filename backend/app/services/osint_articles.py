# backend/app/services/osint_articles.py


from datetime import datetime
from typing import Optional, Sequence
from uuid import UUID

from sqlalchemy import select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.osint_article import OsintArticle
from app.services.thumbnails_ai import (
    generate_ai_thumbnail,
    ThumbnailRequest,
    PUBLIC_BASE,
    OUTPUT_FORMAT,
)


# =====================================================================
# COMPAT: thumbnail aliases
# =====================================================================

_THUMB_ATTRS = (
    "thumbnail_url",
    "thumbnail",
    "cover_url",
    "image_url",
    "cover_image",
    "banner_url",
)


def _set_thumb(article: OsintArticle, url: str):
    """Set URL thumbnail to all known alias columns."""
    for attr in _THUMB_ATTRS:
        if hasattr(article, attr):
            try:
                setattr(article, attr, url)
            except Exception:
                pass


# =====================================================================
# TITLE PICKER
# =====================================================================

def _pick_title(a: OsintArticle) -> str:
    return (
        getattr(a, "headline", None)
        or getattr(a, "title", None)
        or getattr(a, "original_title", None)
        or "(Untitled)"
    )


def _article_basename(article_id: UUID | int | str) -> str:
    return f"article-{article_id}.{OUTPUT_FORMAT}"


def _versioned_public_url(basename: str) -> str:
    """Cache-busted public URL for thumbnails."""
    ts = int(datetime.utcnow().timestamp())
    return f"{PUBLIC_BASE}/thumbnails/{basename}?v={ts}"


# =====================================================================
# LEGACY: PUBLISH DRAFT (KEPT FOR COMPATIBILITY)
# =====================================================================

async def publish_draft_to_article(
    db: AsyncSession,
    *,
    draft_id: Optional[UUID],
    title: str,
    category: Optional[str],
    summary: Optional[str],
    body: Optional[str],
    keywords: Optional[list[str]] = None,
    is_top: bool = False,
) -> OsintArticle:

    article = OsintArticle(
        draft_id=draft_id if hasattr(OsintArticle, "draft_id") else None,
        title=title,
        category=category,
        summary=summary,
        body=body,
        article=body,
        mode="structured",
        is_top=is_top,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow(),
    )

    db.add(article)
    await db.commit()
    await db.refresh(article, raise_on_pending=False)

    basename = _article_basename(article.id)

    _ = generate_ai_thumbnail(
        ThumbnailRequest(
            title=title,
            category=category,
            summary=summary or "",
            keywords=keywords,
            seed=f"article::{article.id}",
        ),
        filename=basename,
    )

    thumb_url = _versioned_public_url(basename)
    _set_thumb(article, thumb_url)

    article.updated_at = datetime.utcnow()
    db.add(article)
    await db.commit()
    await db.refresh(article, raise_on_pending=False)

    return article


# =====================================================================
# LIST ARTICLES — SAFE SEARCH
# =====================================================================

async def list_articles(
    db: AsyncSession,
    *,
    category: Optional[str] = None,
    top_only: bool = False,
    search: Optional[str] = None,
    limit: int = 20,
    offset: int = 0,
) -> Sequence[OsintArticle]:

    q = select(OsintArticle).order_by(OsintArticle.created_at.desc())

    if category:
        q = q.where(OsintArticle.category == category)

    if top_only:
        q = q.where(OsintArticle.is_top.is_(True))

    # === SAFE SEARCH (fallback to columns that exist) ===
    if search:
        like = f"%{search}%"
        clauses = []

        # HEADLINE
        if hasattr(OsintArticle, "headline"):
            clauses.append(OsintArticle.headline.ilike(like))

        # TITLE
        if hasattr(OsintArticle, "title"):
            clauses.append(OsintArticle.title.ilike(like))

        # ORIGINAL TITLE
        if hasattr(OsintArticle, "original_title"):
            clauses.append(OsintArticle.original_title.ilike(like))

        if clauses:
            q = q.where(or_(*clauses))

    q = q.limit(limit).offset(offset)

    rows = await db.execute(q)
    return rows.scalars().all()


# =====================================================================
# GET ARTICLE
# =====================================================================

async def get_article(db: AsyncSession, article_id: UUID) -> Optional[OsintArticle]:
    res = await db.execute(select(OsintArticle).where(OsintArticle.id == article_id))
    return res.scalars().first()


# =====================================================================
# REGENERATE THUMBNAIL — DETERMINISTIC
# =====================================================================

async def regenerate_article_thumbnail(
    db: AsyncSession,
    *,
    article_id: UUID,
    category_override: Optional[str] = None,
    custom_prompt: Optional[str] = None,
    seed_override: Optional[str] = None,
) -> Optional[OsintArticle]:

    article = await get_article(db, article_id)
    if not article:
        return None

    title = _pick_title(article)
    category = category_override or getattr(article, "category", None)
    summary = getattr(article, "summary", "") or ""

    req = ThumbnailRequest(
        title=title,
        category=category,
        summary=summary,
        custom_prompt=custom_prompt,
        seed=seed_override or f"article::{article.id}",
    )

    basename = _article_basename(article.id)
    _ = generate_ai_thumbnail(req, filename=basename)

    thumb_url = _versioned_public_url(basename)
    _set_thumb(article, thumb_url)

    article.updated_at = datetime.utcnow()
    db.add(article)
    await db.commit()
    await db.refresh(article, raise_on_pending=False)

    return article
