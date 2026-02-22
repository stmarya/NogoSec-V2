# app/models/ransomware_victim.py


from datetime import datetime, date
from typing import Any, Dict, Optional

from sqlalchemy import JSON, Integer, String, Date, DateTime
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class RansomwareVictim(Base):
    __tablename__ = "ransomware_victims"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    victim_uid: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)

    group_name: Mapped[str] = mapped_column(String(255), index=True)
    victim_name: Mapped[Optional[str]] = mapped_column(String(512))
    website: Mapped[Optional[str]] = mapped_column(String(512))
    sector: Mapped[Optional[str]] = mapped_column(String(255), index=True)
    country: Mapped[Optional[str]] = mapped_column(String(10), index=True)

    discovered_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), index=True
    )
    attacked_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), index=True
    )

    source_url: Mapped[Optional[str]] = mapped_column(String(1024))
    snapshot_date: Mapped[date] = mapped_column(Date, index=True)

    raw: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=datetime.utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow
    )
