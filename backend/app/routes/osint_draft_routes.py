# app/routes/osint_draft_routes.py


from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.deps.rbac import get_current_user, require_perms
from app.deps.tenant import get_active_tenant

from app.models.osint_draft import OsintDraft
from app.models.osint_article import OsintArticle
from app.schemas.osint_draft import (
    OsintDraftCreate,
    OsintDraftListItem,
    OsintDraftDetail,
    OsintDraftStatusUpdate,
)
from app.schemas.osint_article import OSINTArticleResponse

router = APIRouter(prefix="/api/osint/drafts", tags=["osint-drafts"])


# ===================================================================
# 1. CREATE NEW DRAFT (require osint.write)
# ===================================================================
@router.post(
    "",
    response_model=OsintDraftDetail,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_perms("osint.write"))],
)
async def create_osint_draft(
    payload: OsintDraftCreate,
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"
    created_by = str(getattr(current_user, "id", "")) or None

    draft = OsintDraft(
        tenant_slug=tenant_slug,
        created_by=created_by,
        source_name=payload.source_name,
        original_title=payload.original_title,
        original_url=payload.original_url,
        source_text=payload.source_text,
        status="pending",
    )

    session.add(draft)
    await session.commit()
    await session.refresh(draft)

    return OsintDraftDetail.model_validate(draft, from_attributes=True)


# ===================================================================
# 2. LIST DRAFTS (require osint.read)
# ===================================================================
@router.get(
    "",
    response_model=List[OsintDraftListItem],
    dependencies=[Depends(require_perms("osint.read"))],
)
async def list_osint_drafts(
    status_filter: Optional[str] = Query(None, alias="status"),
    q: Optional[str] = Query(None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"

    stmt = select(OsintDraft).where(OsintDraft.tenant_slug == tenant_slug)

    if status_filter:
        stmt = stmt.where(OsintDraft.status == status_filter)

    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                OsintDraft.original_title.ilike(like),
                OsintDraft.source_name.ilike(like),
            )
        )

    stmt = stmt.order_by(OsintDraft.created_at.desc()).limit(limit).offset(offset)
    rows = (await session.execute(stmt)).scalars().all()
    return [OsintDraftListItem.model_validate(r, from_attributes=True) for r in rows]


# ===================================================================
# 3. DRAFT DETAIL (require osint.read)
# ===================================================================
@router.get(
    "/{draft_id}",
    response_model=OsintDraftDetail,
    dependencies=[Depends(require_perms("osint.read"))],
)
async def get_osint_draft_detail(
    draft_id: UUID,
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"

    stmt = select(OsintDraft).where(
        OsintDraft.id == draft_id,
        OsintDraft.tenant_slug == tenant_slug,
    )
    draft = (await session.execute(stmt)).scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=404, detail="Draft OSINT tidak ditemukan.")

    return OsintDraftDetail.model_validate(draft, from_attributes=True)


# ===================================================================
# 4. UPDATE STATUS (require osint.write)
# ===================================================================
@router.patch(
    "/{draft_id}/status",
    response_model=OsintDraftDetail,
    dependencies=[Depends(require_perms("osint.write"))],
)
async def update_osint_draft_status(
    draft_id: UUID,
    payload: OsintDraftStatusUpdate,
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"

    stmt = select(OsintDraft).where(
        OsintDraft.id == draft_id,
        OsintDraft.tenant_slug == tenant_slug,
    )
    draft = (await session.execute(stmt)).scalar_one_or_none()
    if not draft:
        raise HTTPException(status_code=404, detail="Draft OSINT tidak ditemukan.")

    draft.status = payload.status
    session.add(draft)
    await session.commit()
    await session.refresh(draft)

    return OsintDraftDetail.model_validate(draft, from_attributes=True)


# ===================================================================
# 5. GENERATE STRUCTURED ARTICLE (require osint.write)
#    Lazy import llm_client to prevent router ImportError -> 404
# ===================================================================
@router.post(
    "/{draft_id}/generate-article-structured",
    response_model=OSINTArticleResponse,
    dependencies=[Depends(require_perms("osint.write"))],
)
async def generate_article_from_draft(
    draft_id: UUID,
    language: str = Query("id"),
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"
    created_by = str(getattr(current_user, "id", "")) or None

    draft = (
        await session.execute(
            select(OsintDraft).where(
                OsintDraft.id == draft_id,
                OsintDraft.tenant_slug == tenant_slug,
            )
        )
    ).scalar_one_or_none()

    if not draft:
        raise HTTPException(status_code=404, detail="Draft OSINT tidak ditemukan.")

    try:
        from app.services.llm_client import (
            generate_structured_cti_article_from_source_text,
            LLMError,
        )
    except Exception as e:
        raise HTTPException(
            status_code=501,
            detail=f"LLM service belum tersedia/konfigurasi bermasalah: {e}",
        )

    try:
        data = await generate_structured_cti_article_from_source_text(
            source_name=draft.source_name,
            original_title=draft.original_title,
            original_url=draft.original_url,
            source_text=draft.source_text,
            language=language,
        )
    except LLMError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM error: {exc}")

    article_row = OsintArticle(
        tenant_slug=tenant_slug,
        created_by=created_by,
        source_name=draft.source_name,
        original_title=draft.original_title,
        original_url=draft.original_url,
        language=language,
        article=data.get("article"),
        html=data.get("article"),  # FE expects html
        risk_level=data.get("risk_level"),
        impacts=data.get("impacts"),
        mitigations=data.get("mitigations"),
        stats=data.get("stats"),
        glossary=data.get("glossary"),
        status="draft",
    )

    session.add(article_row)
    await session.commit()
    await session.refresh(article_row)

    return OSINTArticleResponse.model_validate(article_row, from_attributes=True)


# ===================================================================
# 6. GENERATE HYBRID ARTICLE (require osint.write)
# ===================================================================
@router.post(
    "/{draft_id}/generate-article-hybrid",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_perms("osint.write"))],
)
async def generate_hybrid_article_from_draft(
    draft_id: UUID,
    language: str = Query("id"),
    session: AsyncSession = Depends(get_async_session),
    current_user=Depends(get_current_user),
    active_tenant=Depends(get_active_tenant),
):
    tenant_slug = getattr(active_tenant, "slug", None) or "default"
    created_by = str(getattr(current_user, "id", "")) or None

    draft = (
        await session.execute(
            select(OsintDraft).where(
                OsintDraft.id == draft_id,
                OsintDraft.tenant_slug == tenant_slug,
            )
        )
    ).scalar_one_or_none()

    if not draft:
        raise HTTPException(status_code=404, detail="Draft OSINT tidak ditemukan.")

    try:
        from app.services.llm_client import generate_osint_hybrid_article, LLMError
    except Exception as e:
        raise HTTPException(
            status_code=501,
            detail=f"LLM service belum tersedia/konfigurasi bermasalah: {e}",
        )

    try:
        hybrid = await generate_osint_hybrid_article(
            source_name=draft.source_name,
            original_title=draft.original_title,
            original_url=draft.original_url,
            source_text=draft.source_text,
            language=language,
        )
    except LLMError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"LLM error: {exc}")

    article_row = OsintArticle(
        tenant_slug=tenant_slug,
        created_by=created_by,
        source_name=draft.source_name,
        original_title=draft.original_title,
        original_url=draft.original_url,
        language=language,
        headline=hybrid.get("headline"),
        markdown=hybrid.get("markdown"),
        html=hybrid.get("html"),
        word_count=hybrid.get("word_count"),
        status="draft",
    )

    session.add(article_row)
    await session.commit()
    await session.refresh(article_row)

    return {
        "id": str(article_row.id),
        "headline": article_row.headline,
        "markdown": article_row.markdown,
        "html": article_row.html,
        "word_count": article_row.word_count,
        "source_name": draft.source_name,
        "source_url": draft.original_url,
        "created_at": article_row.created_at,
    }
