# backend/app/models_report.py


import enum
import uuid
from sqlalchemy import (
    Column,
    Text,
    Integer,
    TIMESTAMP,
    ForeignKey,
    Enum,
    ARRAY,
    JSON,
    String,
    text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PG_UUID, JSONB
from sqlalchemy.orm import relationship

from app.database import Base  # ✅ single shared Base


# =========================
# Python Enums (names MUST match existing PG enum types)
# =========================
class ReportCategory(str, enum.Enum):
    web_attack = "web_attack"
    malware = "malware"
    malicious_url = "malicious_url"
    remoting = "remoting"
    other = "other"


class SeverityLevel(str, enum.Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class ActionKind(str, enum.Enum):
    alert = "alert"
    block = "block"
    drop = "drop"
    allow = "allow"
    quarantine = "quarantine"
    erase = "erase"
    other = "other"


class ChannelKind(str, enum.Enum):
    whatsapp = "whatsapp"
    telegram = "telegram"
    email = "email"


class JobStatus(str, enum.Enum):
    queued = "queued"
    running = "running"
    done = "done"
    error = "error"


# =========================
# Report + relations
# =========================
class Report(Base):
    __tablename__ = "report"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # Server defaults supaya INSERT minimal
    created_at = Column(
        TIMESTAMP(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at = Column(
        TIMESTAMP(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )

    reported_at = Column(TIMESTAMP(timezone=True))
    report_date_raw = Column(Text)

    reporter_name = Column(Text)
    client = Column(Text, nullable=False)

    category = Column(
        Enum(
            ReportCategory,
            name="report_category",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        ),
        nullable=False,
    )
    category_raw = Column(Text)

    ip = Column(Text)
    dest_ip_raw = Column(Text)
    url = Column(Text)
    hash_file = Column(Text)
    file_name = Column(Text)
    malware_name = Column(Text)
    target_host = Column(Text)
    url_request_raw = Column(Text)

    status_raw = Column(Text)
    provider = Column(Text)
    country = Column(Text)

    action_raw = Column(Text)
    action_primary = Column(
        Enum(
            ActionKind,
            name="action_kind",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        )
    )
    action_all = Column(ARRAY(Text))

    severity_raw = Column(Text)
    severity = Column(
        Enum(
            SeverityLevel,
            name="severity_level",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        )
    )

    total_activity = Column(Integer)
    comment = Column(Text)
    analysis = Column(Text)
    evidence = Column(Text)
    username = Column(Text)
    log_details = Column(Text)

    # Legacy compat (whatsapp/telegram langsung)
    sent_status = Column(Text)
    time_sent = Column(TIMESTAMP(timezone=True))
    passed = Column(Text)

    # Reputation / background jobs
    rep_status = Column(
        Enum(
            JobStatus,
            name="job_status",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        )
    )
    rep_updated_at = Column(TIMESTAMP(timezone=True))

    # Dedupe key (unique di DB)
    dedupe_key = Column(Text, unique=True)

    # Multi-tenant isolation
    tenant_id = Column(
        Integer,
        ForeignKey("tenants.id", ondelete="RESTRICT"),
        nullable=False,
    )

    # Soft-delete support (added via migration 003)
    deleted_at = Column(TIMESTAMP(timezone=True), nullable=True)

    # Ticket fields for recap functionality
    ticket_year = Column(Integer, nullable=True)
    ticket_seq = Column(Integer, nullable=True)
    ticket_code = Column(Text, nullable=True)
    
    # Telegram notification status (legacy field for recap)
    telegram_status = Column(Text, nullable=True)

    # Relationships
    indicators = relationship(
        "ReportIndicator",
        back_populates="report",
        cascade="all, delete-orphan",
    )
    outboxes = relationship(
        "NotificationOutbox",
        back_populates="report",
        cascade="all, delete-orphan",
    )


class ReportIndicator(Base):
    __tablename__ = "report_indicator"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("report.id", ondelete="CASCADE"),
        nullable=False,
    )

    kind = Column(Text)   # e.g., ip | dest_ip | url | hash
    value = Column(Text, nullable=False)
    role = Column(Text)

    report = relationship("Report", back_populates="indicators")


class IndicatorReputation(Base):
    __tablename__ = "indicator_reputation"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    indicator_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("report_indicator.id", ondelete="CASCADE"),
        nullable=False,
    )

    source = Column(Text, nullable=False)
    label = Column(Text)
    score = Column(String)  # keep flexible as text
    data = Column(JSON)
    checked_at = Column(TIMESTAMP(timezone=True))


class NotificationOutbox(Base):
    __tablename__ = "notification_outbox"

    id = Column(PG_UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)

    # Hubungan ke report (nullable=False sesuai tabel kamu)
    report_id = Column(
        PG_UUID(as_uuid=True),
        ForeignKey("report.id", ondelete="CASCADE"),
        nullable=False,
    )
    report = relationship("Report", back_populates="outboxes")

    # Channel + status (PG enum existing)
    channel = Column(
        Enum(
            ChannelKind,
            name="channel_kind",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        ),
        nullable=False,
    )
    status = Column(
        Enum(
            JobStatus,
            name="job_status",
            native_enum=True,
            create_type=False,
            validate_strings=True,
        ),
        nullable=False,
        server_default=text("'queued'::job_status"),
    )

    # Waktu & response
    requested_at = Column(
        TIMESTAMP(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    sent_at = Column(TIMESTAMP(timezone=True))
    response = Column(JSONB)

    # Event metadata (sesuai skema yang kamu kirim)
    event_type = Column(Text)           # contoh: 'report.created'
    aggregate_type = Column(Text)       # contoh: 'report'
    aggregate_id = Column(PG_UUID(as_uuid=True))
    dedupe_key = Column(Text)           # tidak dibuat unique agar fleksibel

    # Payload yang akan diformat menjadi message
    payload = Column(JSONB)

    # Retry mechanism
    attempts = Column(Integer, nullable=False, server_default=text("0"))
    next_attempt_at = Column(TIMESTAMP(timezone=True))
    last_error = Column(Text)

    # Audit
    created_at = Column(
        TIMESTAMP(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
    updated_at = Column(
        TIMESTAMP(timezone=True),
        nullable=False,
        server_default=text("now()"),
    )
