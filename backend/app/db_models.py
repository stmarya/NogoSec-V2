# backend/app/db_models.py
from datetime import datetime
import uuid
from sqlalchemy import (
    Column, Integer, Text, Date, JSON, ForeignKey, TIMESTAMP,
    String, Float, DateTime, Boolean
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

# ✅ Satu-satunya Base
from app.database import Base

# ⚠️ Penting: pastikan tabel tenants terdaftar pada Base.metadata
# (import side-effect; tidak digunakan langsung di file ini)
from app.tenant import Tenant, TenantMembership  # noqa: F401


class Asset(Base):
    __tablename__ = "assets"

    id = Column(Integer, primary_key=True)
    uuid = Column(String(36), unique=True, nullable=False, default=lambda: str(uuid.uuid4()))
    client = Column(String, nullable=False)
    category = Column(String, nullable=False)
    name = Column(String, nullable=False)
    version = Column(String, nullable=False)
    vendor = Column(String)
    product = Column(String)
    description = Column(Text)
    owner_id = Column(Integer, ForeignKey("users.id"))
    created_at = Column(TIMESTAMP, default=datetime.utcnow)
    
    # EOL Tracking
    eol_status = Column(String, nullable=True)  # 'Supported', 'EOL', 'Extended Support', 'Unknown'
    eol_date = Column(Date, nullable=True)      # The EOL date from API or Manual
    eol_manual = Column(Boolean, default=False) # If True, auto-checker won't overwrite

    # Agent link (optional — auto-matched by hostname or set manually)
    linked_agent_id = Column(
        UUID(as_uuid=True),
        ForeignKey("agents.agent_id", ondelete="SET NULL"),
        nullable=True,
    )

    # Watchlist / Monitor flag — user-controlled
    is_monitored = Column(Boolean, default=False, nullable=False, server_default="false")


    # Multi-tenant isolation
    tenant_id = Column(
        Integer,
        ForeignKey("tenants.id", ondelete="RESTRICT"),
        nullable=False,
    )

    # Relationship to AssetCVE entries (Active Data -> asset_vulns)
    cves = relationship("AssetCVE", back_populates="asset", cascade="all, delete-orphan")

    # Relationship to Legacy AssetCVE entries (Old Data -> asset_cve)
    # This ensures cascade delete works for assets that still have rows in the old table
    legacy_cves = relationship("LegacyAssetCVE", cascade="all, delete-orphan")


class CVE(Base):
    __tablename__ = "cves"
    id = Column(Text, primary_key=True)
    description = Column(Text)
    severity = Column(Text)
    published_date = Column(Date)
    last_modified = Column(Date)
    cvss = Column(Float)
    intel = Column(JSON)

    # Relationship for AssetCVE
    asset_cves = relationship("AssetCVE", back_populates="cvedata")


class AssetCVE(Base):
    __tablename__ = "asset_vulns"  # Fixed: map to the actual table used by refresh_vulns
    asset_id = Column(Integer, ForeignKey("assets.id"), primary_key=True)
    cve_id = Column(Text, ForeignKey("cves.id"), primary_key=True)
    detected_at = Column(TIMESTAMP, default=datetime.utcnow)
    status = Column(String, default='open')  # Added missing column present in table

    # Relationships
    asset = relationship("Asset", back_populates="cves")
    cvedata = relationship("CVE", back_populates="asset_cves")


class LegacyAssetCVE(Base):
    """
    Legacy model mapping to 'asset_cve' table.
    Retained to allow CASCADE DELETE to clean up old data when an Asset is deleted.
    """
    __tablename__ = "asset_cve"
    asset_id = Column(Integer, ForeignKey("assets.id"), primary_key=True)
    cve_id = Column(Text, ForeignKey("cves.id"), primary_key=True)
    detected_at = Column(TIMESTAMP, default=datetime.utcnow)


class CVEData(Base):
    __tablename__ = "cve_data"

    id = Column(String, primary_key=True)
    published_date = Column(DateTime, nullable=False)
    last_modified = Column(DateTime, nullable=False)
    description = Column(Text)
    severity = Column(String(50))
    cvss_score = Column(Float)
    source = Column(String(50))
    
    # Extended fields
    cvss_version = Column(String(10))
    cvss_vector = Column(Text)
    exploitability_score = Column(Float)
    impact_score = Column(Float)
    
    cwe_ids = Column(JSONB, default=list)
    cpe_matches = Column(JSONB, default=list)
    references = Column(JSONB, default=list)
    
    has_poc = Column(Boolean, default=False)
    status = Column(String(20), default='active')  # 'active', 'rejected', 'withdrawn'


class CVECPE(Base):
    __tablename__ = "cve_cpes"

    id = Column(Integer, primary_key=True)
    cve_id = Column(String(20), ForeignKey("cve_data.id"), nullable=False)
    cpe23 = Column(Text, nullable=False)
    version_start_including = Column(String(100))
    version_start_excluding = Column(String(100))
    version_end_including = Column(String(100))
    version_end_excluding = Column(String(100))
    
    # Computed columns - represented as normal columns in ORM for read
    vendor_key = Column(Text)
    product_key = Column(Text)



class ProductIndex(Base):
    __tablename__ = "product_index"

    id = Column(Integer, primary_key=True)
    part = Column(String(1))  # 'a', 'h', 'o'
    vendor_key = Column(String, index=True)
    product_key = Column(String, index=True)
    vendor_display = Column(String)
    product_display = Column(String)
    cve_count = Column(Integer, default=0)
    last_seen = Column(Date)

    # Unique constraint for upsert
    __table_args__ = (
        {"postgresql_partition_by": None}  # Avoid potential confusion, standard table
    )


class ProductVersion(Base):
    __tablename__ = "product_versions"

    product_id = Column(Integer, ForeignKey("product_index.id"), primary_key=True)
    version = Column(String, primary_key=True)
    vuln_count = Column(Integer, default=0)


class MonitoredSoftware(Base):
    __tablename__ = "monitored_software"

    id = Column(Integer, primary_key=True)
    vendor = Column(String, nullable=False) # Normalized vendor
    product = Column(String, nullable=False) # Normalized product
    created_at = Column(TIMESTAMP, default=datetime.utcnow)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True) # Optional tracking
    
    # Validation/Normalization handled in API logic


class CPEAliasMapping(Base):
    """
    Caches the mapping between raw software strings (from OS Register)
    and their official NVD CPE Vendor/Product names.
    """
    __tablename__ = "cpe_alias_mapping"

    id = Column(Integer, primary_key=True)
    raw_vendor = Column(String, index=True)
    raw_product = Column(String, index=True)
    cpe_vendor = Column(String, nullable=True)
    cpe_product = Column(String, nullable=True)
    confidence = Column(Float, default=0.0)
    status = Column(String, default="pending") # pending, mapped, not_found, error
    last_checked_at = Column(TIMESTAMP, default=datetime.utcnow)
