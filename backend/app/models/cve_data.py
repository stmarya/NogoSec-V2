# app/models/cve_data.py


import datetime as dt

from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy import String, Text, DateTime, Float, Boolean
from sqlalchemy.dialects.postgresql import JSONB


class Base(DeclarativeBase):
    pass


class CVEData(Base):
    __tablename__ = "cve_data"

    id: Mapped[str] = mapped_column(String, primary_key=True)

    # ✅ FIX: pakai Python datetime, bukan SQLAlchemy DateTime sebagai type hint
    # dan konsisten "timezone-naive" (DateTime() tanpa timezone=True)
    published_date: Mapped[dt.datetime] = mapped_column(DateTime(), nullable=False)
    last_modified: Mapped[dt.datetime] = mapped_column(DateTime(), nullable=False)

    description: Mapped[str | None] = mapped_column(Text)
    severity: Mapped[str | None] = mapped_column(String)
    cvss_score: Mapped[float | None] = mapped_column(Float)
    source: Mapped[str | None] = mapped_column(String)

    cvss_version: Mapped[str | None] = mapped_column(String(10))
    cvss_vector: Mapped[str | None] = mapped_column(Text)

    exploitability_score: Mapped[float | None] = mapped_column(Float)
    impact_score: Mapped[float | None] = mapped_column(Float)

    # JSONB untuk Postgres
    cwe_ids: Mapped[list] = mapped_column(JSONB, default=list)
    cpe_matches: Mapped[list] = mapped_column(JSONB, default=list)
    references: Mapped[list] = mapped_column(JSONB, default=list)

    has_poc: Mapped[bool] = mapped_column(Boolean, default=False)
