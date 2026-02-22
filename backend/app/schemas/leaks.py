from typing import List, Optional, Any
from pydantic import BaseModel

class IdentityOut(BaseModel):
    type: str
    masked: str

class EvidenceOut(BaseModel):
    has_preview: bool = False

class LeakItemOut(BaseModel):
    id: int
    breach_title: str
    source: str
    found_at: str
    identities: List[IdentityOut]
    data_types: List[str] = []
    password_exposure: str = "unknown"
    hash_type: Optional[str] = None
    confidence: int = 0
    severity: str
    status: str
    evidence: EvidenceOut = EvidenceOut()

class LeakListOut(BaseModel):
    items: List[LeakItemOut]
    page: int
    size: int
    total: int

class SummaryOut(BaseModel):
    total: int
    newThisWeek: int
    exposedAccounts: int
    highSeverity: int
    sources: int
    trend: Optional[list] = None

class TrendPoint(BaseModel):
    date: str
    count: int

class TrendOut(BaseModel):
    items: List[TrendPoint]

class BreakdownBucket(BaseModel):
    type: Optional[str] = None
    source: Optional[str] = None
    severity: Optional[str] = None
    count: int

class BreakdownOut(BaseModel):
    byType: List[BreakdownBucket]
    bySource: List[BreakdownBucket]
    bySeverity: List[BreakdownBucket]
