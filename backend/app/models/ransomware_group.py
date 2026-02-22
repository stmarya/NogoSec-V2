# app/models/ransomware_group.py


from datetime import datetime
from typing import Any, Dict, Optional

from sqlalchemy import JSON, Integer, String, DateTime
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base  # sesuaikan dengan base model kamu


class RansomwareGroup(Base):
    __tablename__ = "ransomware_groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    display_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    victim_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    first_seen: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    last_seen: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True))
    primary_sector: Mapped[Optional[str]] = mapped_column(String(255))
    primary_country: Mapped[Optional[str]] = mapped_column(String(10))
    is_active: Mapped[Optional[bool]] = mapped_column(default=None)

    raw: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=datetime.utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=datetime.utcnow, onupdate=datetime.utcnow
    )
