# app/schemas/osint_article.py


from datetime import datetime
from typing import List, Optional
from uuid import UUID

from pydantic import BaseModel, Field, ConfigDict


# ============================================================================
#  BUILDING BLOCKS (STRUCTURED ARTICLE)
# ============================================================================

class OSINTStat(BaseModel):
    label: str = Field(..., description="Nama metrik/statistik.")
    value: str = Field(..., description="Nilai metrik/statistik.")

    model_config = ConfigDict(from_attributes=True)


class OSINTGlossaryItem(BaseModel):
    term: str = Field(..., description="Istilah teknis.")
    definition: str = Field(..., description="Definisi singkat istilah.")

    model_config = ConfigDict(from_attributes=True)


# ============================================================================
#  STRUCTURED ARTICLE CORE (MODE LAMA)
# ============================================================================

class OSINTArticleCore(BaseModel):
    language: str = Field("id", description="language code")
    article: str = Field(..., description="Isi artikel CTI (structured)")

    risk_level: str = Field(
        ...,
        description="Level risiko: Kritis / Tinggi / Sedang / Rendah.",
    )
    impacts: List[str] = Field(default_factory=list)
    mitigations: List[str] = Field(default_factory=list)
    stats: List[OSINTStat] = Field(default_factory=list)
    glossary: List[OSINTGlossaryItem] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)


# ============================================================================
#  HYBRID ARTICLE CORE (MODE BARU)
# ============================================================================

class HybridArticleCore(BaseModel):
    """
    Inti konten untuk Hybrid OSINT Article.
    Format wajib:
    - headline (judul)
    - markdown (versi markdown asli)
    - html (versi siap tampil)
    - word_count
    """

    headline: str = Field(..., description="Judul utama Hybrid OSINT.")
    markdown: str = Field(..., description="Konten markdown penuh.")
    html: str = Field(..., description="Konten HTML siap tampil.")
    word_count: int = Field(..., description="Jumlah kata artikel.")

    model_config = ConfigDict(from_attributes=True)


# ============================================================================
#  SCHEMAS UNTUK STRUCTURED CTI ARTICLE
# ============================================================================

class OSINTArticleGenerateRequest(BaseModel):
    source_name: str
    original_title: str
    original_url: str
    source_text: str
    language: str = "id"


class OSINTArticleResponse(OSINTArticleCore):
    source_name: str
    original_title: str
    original_url: str

    id: Optional[UUID] = None
    status: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    published_at: Optional[datetime] = None


class OSINTArticleListItem(BaseModel):
    id: UUID
    tenant_slug: str
    source_name: str
    original_title: str
    original_url: str
    language: str
    risk_level: str
    status: str
    created_at: datetime
    published_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class OSINTArticleDetail(OSINTArticleCore):
    id: UUID
    tenant_slug: str
    source_name: str
    original_title: str
    original_url: str
    status: str
    created_at: datetime
    updated_at: datetime
    published_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# ============================================================================
#  NEW — HYBRID OSINT ARTICLE SCHEMAS
# ============================================================================

class HybridArticleResponse(HybridArticleCore):
    """
    Response untuk endpoint:
    - /osint/generate-article-hybrid
    - /osint/drafts/{id}/generate-article-hybrid
    """

    source_name: str
    source_url: str
    created_at: datetime


class HybridArticleDetail(HybridArticleCore):
    """
    Detail untuk artikel Hybrid yang sudah tersimpan di DB.
    """

    id: UUID
    tenant_slug: str
    source_name: str
    original_title: str
    original_url: str
    status: str
    created_at: datetime
    updated_at: datetime
    published_at: Optional[datetime] = None


class HybridArticleListItem(BaseModel):
    """
    List item untuk halaman daftar artikel Hybrid di Admin/Portal.
    """
    id: UUID
    headline: str
    tenant_slug: str
    source_name: str
    created_at: datetime
    status: str

    model_config = ConfigDict(from_attributes=True)
