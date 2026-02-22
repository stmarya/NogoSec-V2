# app/routes/osint_articles.py — FULL FINAL VERSION (global, no-tenant filter)


from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_user, get_current_admin
from app.models.osint_article import OsintArticle
from app.schemas.osint_article import OSINTArticleResponse

router = APIRouter(prefix="/api/osint/articles", tags=["osint-articles"])


# =============================================================================
# Helpers
# =============================================================================

def _to_out(a: OsintArticle) -> OSINTArticleResponse:
    """Serialize ORM -> response schema yang dipakai FE."""
    return OSINTArticleResponse(
        id=str(a.id),
        source_name=a.source_name,
        original_title=a.original_title,
        original_url=a.original_url,
        language=a.language,
        # Structured
        article=a.article,
        risk_level=a.risk_level,
        impacts=a.impacts,
        mitigations=a.mitigations,
        stats=a.stats,
        glossary=a.glossary,
        # Hybrid
        headline=a.headline,
        markdown=a.markdown,
        html=a.html,
        word_count=a.word_count,
        # Meta
        status=a.status,
        created_at=a.created_at,
        updated_at=a.updated_at,
        published_at=a.published_at,
    )


def _is_admin_or_editor(user) -> bool:
    """RBAC sederhana: izinkan admin/editor untuk operasi tulis."""
    for flag in ("is_superuser", "is_admin", "is_owner", "is_staff"):
        if getattr(user, flag, False):
            return True
    roles = {str(r).strip().lower() for r in getattr(user, "roles", []) or []}
    if roles & {"admin", "editor", "owner"}:
        return True
    perms = {str(p).strip().lower() for p in getattr(user, "permissions", []) or []}
    return bool(perms & {"osint.write", "article.write", "admin"})


# =============================================================================
# LIST (GLOBAL)
# =============================================================================

@router.get("", response_model=List[OSINTArticleResponse])
async def list_osint_articles(
    q: Optional[str] = Query(None, description="Cari di original_title"),
    mode: Optional[str] = Query(None, description="structured | hybrid"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0),
    session: AsyncSession = Depends(get_async_session),
    _user=Depends(get_current_admin),  # Admin only requested by user
):
    stmt = select(OsintArticle)

    if q:
        like = f"%{q}%"
        stmt = stmt.where(OsintArticle.original_title.ilike(like))

    if mode == "structured":
        stmt = stmt.where(OsintArticle.article.isnot(None))
    elif mode == "hybrid":
        stmt = stmt.where(OsintArticle.markdown.isnot(None))

    stmt = stmt.order_by(OsintArticle.created_at.desc()).limit(limit).offset(offset)
    rows = (await session.execute(stmt)).scalars().all()
    return [_to_out(r) for r in rows]


# =============================================================================
# DETAIL (GLOBAL)
# =============================================================================

@router.get("/{article_id}", response_model=OSINTArticleResponse)
async def get_osint_article(
    article_id: UUID,
    session: AsyncSession = Depends(get_async_session),
    _user=Depends(get_current_admin),
):
    stmt = select(OsintArticle).where(OsintArticle.id == article_id)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if not row:
        raise HTTPException(404, "Artikel OSINT tidak ditemukan.")
    return _to_out(row)


# =============================================================================
# PATCH / UPDATE (GLOBAL)
# =============================================================================

@router.patch("/{article_id}", response_model=OSINTArticleResponse)
async def update_osint_article(
    article_id: UUID,
    payload: dict,  # payload fleksibel; kita filter field yang diizinkan
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_admin),
):
    if not _is_admin_or_editor(current_user):
        raise HTTPException(403, "Insufficient permissions")

    stmt = select(OsintArticle).where(OsintArticle.id == article_id)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if not row:
        raise HTTPException(404, "Artikel OSINT tidak ditemukan.")

    # bila sebelumnya published -> kembali ke draft saat diubah
    if row.status == "published":
        row.status = "draft"

    data = dict(payload or {})
    editable_fields = {
        # Hybrid
        "headline", "markdown", "html", "word_count",
        # Structured
        "article", "risk_level", "impacts", "mitigations", "stats", "glossary",
        # Meta
        "status", "language",
    }
    # buang field yang tidak diizinkan
    for key in list(data.keys()):
        if key not in editable_fields:
            data.pop(key, None)

    # normalisasi opsional
    if "stats" in data and isinstance(data["stats"], list):
        data["stats"] = [
            {"label": str(s.get("label", "")).strip(), "value": str(s.get("value", "")).strip()}
            for s in data["stats"]
            if isinstance(s, dict) and (s.get("label") or s.get("value"))
        ]
    if "glossary" in data and isinstance(data["glossary"], list):
        data["glossary"] = [
            {"term": str(g.get("term", "")).strip(), "definition": str(g.get("definition", "")).strip()}
            for g in data["glossary"]
            if isinstance(g, dict) and g.get("term") and g.get("definition")
        ]

    for k, v in data.items():
        setattr(row, k, v)

    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _to_out(row)


# =============================================================================
# PUBLISH (GLOBAL)
# =============================================================================

@router.post("/{article_id}/publish", status_code=status.HTTP_200_OK, response_model=OSINTArticleResponse)
async def publish_osint_article(
    article_id: UUID,
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_admin),
):
    if not _is_admin_or_editor(current_user):
        raise HTTPException(403, "Insufficient permissions")

    stmt = select(OsintArticle).where(OsintArticle.id == article_id)
    row = (await session.execute(stmt)).scalar_one_or_none()
    if not row:
        raise HTTPException(404, "Artikel OSINT tidak ditemukan.")

    row.status = "published"
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _to_out(row)
