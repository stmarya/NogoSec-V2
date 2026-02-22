# app/models/osint_article.py


import uuid
from datetime import datetime
from typing import Any, Optional

from sqlalchemy import (
    Column,
    String,
    Text,
    DateTime,
    Integer,
    func,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB

from app.database import Base


class OsintArticle(Base):
    """
    Model OSINT Article FINAL VERSION
    --------------------------------
    Mendukung 2 mode artikel:

    1. Structured CTI Article
       - article (text)
       - risk_level
       - impacts
       - mitigations
       - stats
       - glossary

    2. Hybrid OSINT Article (NEW)
       - headline
       - markdown
       - html
       - word_count

    Catatan:
    - Semua field bersifat opsional karena artikel bisa salah satu mode.
    - Tidak merusak existing data.
    """

    __tablename__ = "osint_articles"

    # Primary Key
    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )

    # Multi-tenant support
    tenant_slug = Column(String(255), nullable=False, index=True)

    # Created by user
    created_by = Column(String(255), nullable=True, index=True)

    # Sumber OSINT
    source_name = Column(String(255), nullable=False)
    original_title = Column(Text, nullable=False)
    original_url = Column(Text, nullable=False)

    # Bahasa artikel
    language = Column(String(16), nullable=False, default="id")

    # ================================================================
    # MODE 1: STRUCTURED CTI ARTICLE
    # ================================================================
    # Artikel naratif structured
    article = Column(Text, nullable=True)

    # Level risiko
    risk_level = Column(String(32), nullable=True)

    # Result structured fields
    impacts = Column(JSONB, nullable=True, default=list)
    mitigations = Column(JSONB, nullable=True, default=list)
    stats = Column(JSONB, nullable=True, default=list)
    glossary = Column(JSONB, nullable=True, default=list)

    # ================================================================
    # MODE 2: HYBRID OSINT ARTICLE (NEW)
    # ================================================================
    headline = Column(Text, nullable=True)
    markdown = Column(Text, nullable=True)
    html = Column(Text, nullable=True)
    word_count = Column(Integer, nullable=True)

    # ================================================================
    # Metadata umum
    # ================================================================
    status = Column(
        String(32),
        nullable=False,
        default="draft",
        index=True,
    )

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
    published_at = Column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:
        return (
            f"<OsintArticle id={self.id} "
            f"tenant={self.tenant_slug!r} "
            f"source={self.source_name!r} "
            f"status={self.status!r}>"
        )
