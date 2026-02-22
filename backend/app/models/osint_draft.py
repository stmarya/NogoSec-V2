# app/models/osint_draft.py


import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Column, String, Text, DateTime, func
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class OsintDraft(Base):
    """
    Model database untuk menyimpan draft hasil scraping OSINT
    sebelum di-generate menjadi artikel final.

    Kolom ini harus sesuai dengan struktur tabel:
      - osint_drafts
    yang sudah dibuat langsung di database.
    """

    __tablename__ = "osint_drafts"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # Multi-tenant
    tenant_slug = Column(String(255), nullable=False, index=True)
    created_by = Column(String(255), nullable=True, index=True)

    # Metadata sumber
    source_name = Column(String(255), nullable=False)
    original_title = Column(Text, nullable=False)
    original_url = Column(Text, nullable=False)

    # Teks mentah hasil scraping
    source_text = Column(Text, nullable=False)

    # Status draft: "pending" (default), "approved", "rejected", dll.
    status = Column(String(32), nullable=False, default="pending", index=True)

    # Timestamps
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    def __repr__(self) -> str:
        return (
            f"<OsintDraft id={self.id} tenant={self.tenant_slug!r} "
            f"source={self.source_name!r} status={self.status!r}>"
        )
