# backend/app/routes/system_features_routes.py


from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings

router = APIRouter(prefix="/api/system", tags=["System"])


class FeaturesOut(BaseModel):
    EMAIL_ENABLED: bool
    TOTP_ENABLED: bool
    OAUTH_ONLY: bool


@router.get("/features")
async def get_features():
    """
    Dikonsumsi oleh FE (/settings) untuk mengatur visibilitas/disable komponen:
    - EMAIL_ENABLED: true jika konfigurasi SMTP memadai (minimal host dan user terisi)
    - TOTP_ENABLED: true jika TOTP/MFA diaktifkan (fallback True bila tidak ada flag khusus)
    - OAUTH_ONLY:  true jika login password dimatikan (fallback False bila tidak ada flag)
    """
    # EMAIL_ENABLED: aktif jika SMTP terset secara bermakna
    smtp_host = getattr(settings, "SMTP_HOST", "") or ""
    smtp_user = getattr(settings, "SMTP_USER", "") or ""
    email_enabled = bool(smtp_host.strip() and smtp_user.strip())

    # TOTP_ENABLED: baca dari settings bila ada, default True
    totp_enabled = bool(getattr(settings, "TOTP_ENABLED", True))

    # OAUTH_ONLY: baca dari beberapa kemungkinan flag di config, default False
    oauth_only = bool(
        getattr(settings, "OAUTH_ONLY", False)
        or getattr(settings, "AUTH_PASSWORD_DISABLED", False)
        or getattr(settings, "DISABLE_PASSWORD_LOGIN", False)
    )

    return FeaturesOut(
        EMAIL_ENABLED=email_enabled,
        TOTP_ENABLED=totp_enabled,
        OAUTH_ONLY=oauth_only,
    ).model_dump()
