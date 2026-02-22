# backend/app/models/user.py


from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Integer,
    String,
    Text,
)
from sqlalchemy.sql import func
from sqlalchemy import text as sql_text
from sqlalchemy.dialects.postgresql import JSONB

from app.database import Base


class User(Base):
    __tablename__ = "users"

    # Primary key
    id = Column(Integer, primary_key=True, index=True)

    # Identity
    username = Column(String(64), nullable=False, unique=True, index=True)
    email = Column(String(255), nullable=False, unique=True, index=True)
    name = Column(String(120), nullable=False)

    # Auth
    password_hash = Column(String(255), nullable=False)
    failed_login_attempts = Column(Integer, nullable=False, server_default="0")
    locked_until = Column(DateTime(timezone=True), nullable=True)

    # Status & roles flags
    is_active = Column(Boolean, nullable=False, server_default="true")
    is_superuser = Column(Boolean, nullable=False, server_default="false")

    # Timestamps
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
    last_login_at = Column(DateTime(timezone=True), nullable=True)
    deleted_at = Column(DateTime(timezone=True), nullable=True)

    # Profile
    avatar_url = Column(Text, nullable=True)
    provider = Column(String(32), nullable=True, server_default="local")
    google_sub = Column(String(255), nullable=True, index=True, unique=True)
    country = Column(String(4), nullable=True)  # ISO 3166-1 alpha-2

    # Login tracking
    last_login_ip = Column(String(45), nullable=True)  # IPv6 max length

    # === 2FA / TOTP columns ===
    # Canonical flag used across auth.py + auth_mfa.py + users_routes.py
    mfa_enabled = Column(Boolean, nullable=False, server_default="false")

    # Fernet encrypted token can exceed 255 chars -> use Text to avoid truncation
    totp_secret_enc = Column(Text, nullable=True)

    totp_confirmed_at = Column(DateTime(timezone=True), nullable=True)

    # Always store list (hashes). Avoid NULL for simpler logic.
    totp_backup_codes_hash = Column(
        JSONB,
        nullable=False,
        default=list,
        server_default=sql_text("'[]'::jsonb"),
    )

    # Login History (JSON list)
    login_history = Column(
        JSONB,
        nullable=False,
        default=list,
        server_default=sql_text("'[]'::jsonb"),
    )
