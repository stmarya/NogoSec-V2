# app/models/__init__.py


"""
Aggregator untuk model-model utama.

Catatan:
- Asset, AssetCVE, CVE, CVEData sekarang didefinisikan di app.db_models
- User tetap di app.models.user
- RansomwareGroup & RansomwareVictim ada di app.models.ransomware_*
"""

# Model DB utama yang sekarang ada di app.db_models
from app.db_models import Base, Asset, AssetCVE, CVE, CVEData, CVECPE  # type: ignore

# Model lain yang masih di package app.models
from .user import User  # type: ignore

# LeakRecord sifatnya opsional (kalau memang ada file-nya)
try:
    from .leak_record import LeakRecord  # type: ignore
except Exception:  # pragma: no cover
    LeakRecord = None  # type: ignore

# Ransomware models (opsional, tapi kita coba import)
try:
    from .ransomware_group import RansomwareGroup  # type: ignore
    from .ransomware_victim import RansomwareVictim  # type: ignore
except Exception:  # pragma: no cover
    RansomwareGroup = None  # type: ignore
    RansomwareVictim = None  # type: ignore


__all__ = [
    "Base",
    "User",
    "Asset",
    "AssetCVE",
    "CVE",
    "CVEData",
    "CVECPE",
    "LeakRecord",
    "RansomwareGroup",
    "RansomwareVictim",
]
