# app/schemas/osint_draft.py


from datetime import datetime
from typing import Optional
from uuid import UUID

from pydantic import BaseModel, Field, ConfigDict


class OsintDraftCreate(BaseModel):
    """
    Payload untuk membuat draft OSINT baru dari hasil scraping.
    Bisa dikirim dari scraper service atau dari UI internal.
    """

    source_name: str = Field(..., description="Nama sumber OSINT, misal 'thehackernews'.")
    original_title: str = Field(..., description="Judul asli artikel sumber.")
    original_url: str = Field(..., description="URL artikel sumber.")
    source_text: str = Field(..., description="Teks mentah hasil scraping dari artikel sumber.")


class OsintDraftListItem(BaseModel):
    """
    Representasi ringkas draft OSINT untuk tampilan list.
    """

    id: UUID
    tenant_slug: str
    source_name: str
    original_title: str
    original_url: str
    status: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class OsintDraftDetail(BaseModel):
    """
    Representasi detail lengkap draft OSINT, termasuk source_text.
    Dipakai saat tim melakukan review sebelum generate artikel.
    """

    id: UUID
    tenant_slug: str
    created_by: Optional[str]
    source_name: str
    original_title: str
    original_url: str
    source_text: str
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class OsintDraftStatusUpdate(BaseModel):
    """
    Payload sederhana untuk mengubah status draft.
    Misal: pending -> approved, pending -> rejected.
    """

    status: str = Field(
        ...,
        description="Status baru draft, misal: 'pending', 'approved', 'rejected'.",
    )
