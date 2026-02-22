# models.py
from pydantic import BaseModel, Field
from typing import Optional, List, Literal
from datetime import date, datetime

Severity = Literal["CRITICAL","HIGH","MEDIUM","LOW","NONE"]

class Asset(BaseModel):
  id: int
  name: str
  vendor: Optional[str] = None
  product: Optional[str] = None
  version: Optional[str] = None
  os: Optional[str] = None
  environment: Optional[str] = None
  internet_facing: bool = False
  owner: Optional[str] = None
  criticality: Optional[Literal["Low","Medium","High"]] = None
  agent_status: Optional[str] = "Unknown"
  patch_status: Optional[str] = "Unknown"
  eol_date: Optional[date] = None
  status: str = "Active"
  created_at: datetime
  updated_at: datetime

class Identifier(BaseModel):
  cpe23: Optional[str] = None
  purl: Optional[str] = None
  swid: Optional[str] = None
  confidence: float = 1.0

class AssetVuln(BaseModel):
  cve_id: str
  severity: Optional[Severity]
  cvss: Optional[float]
  kev: bool = False
  epss: Optional[float] = None
  published: Optional[date] = None
  status: Literal["open","mitigated","fixed","excepted"] = "open"
  detected_at: datetime
  patch_available: bool = False
  fixed_version: Optional[str] = None
  kb: Optional[str] = None
  description: Optional[str] = None

class RefreshSummary(BaseModel):
  asset_id: int
  open: int
  critical: int
  high: int
  has_kev: bool
  patch_available: bool
  priority: int  # 0..100

class CveFilter(BaseModel):
  severity: Optional[Severity] = None
  start: Optional[date] = None
  end: Optional[date] = None
  page: int = 1
  size: int = 10
