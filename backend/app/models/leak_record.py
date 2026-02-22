from sqlalchemy import BigInteger, Boolean, Column, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB, TIMESTAMP
from sqlalchemy.orm import declarative_base
from sqlalchemy.sql import text

from app.models import Base

class LeakRecord(Base):
    __tablename__ = "leak_records"
    id = Column(BigInteger, primary_key=True, autoincrement=True)
    resource_kind = Column(Text, nullable=False)
    platform = Column(Text, nullable=False, server_default=text("'unknown'"))
    domain = Column(Text, nullable=False, server_default=text("''"))
    url = Column(Text, nullable=False, server_default=text("''"))
    app_package = Column(Text, nullable=False, server_default=text("''"))
    identity_type = Column(Text, nullable=False, server_default=text("'unknown'"))
    identity_masked = Column(Text, nullable=False, server_default=text("''"))
    identity_hash = Column(Text, nullable=False, server_default=text("''"))
    password_present = Column(Boolean, nullable=False, server_default=text("false"))
    password_exposure = Column(Text, nullable=False, server_default=text("'unknown'"))
    confidence = Column(Integer, nullable=False, server_default=text("80"))
    severity = Column(Text, nullable=False, server_default=text("'High'"))
    status = Column(Text, nullable=False, server_default=text("'New'"))
    evidence_url = Column(Text, nullable=False, server_default=text("''"))
    source = Column(Text, nullable=False, server_default=text("'manual'"))
    found_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    created_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    updated_at = Column(TIMESTAMP(timezone=True), nullable=False, server_default=text("now()"))
    attributes = Column(JSONB, nullable=False, server_default=text("'{}'::jsonb"))
