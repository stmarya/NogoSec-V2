# backend/app/config.py


from app.core.config import settings

# Environment
ENV = settings.ENV.lower()
IS_PROD = settings.IS_PROD
IS_TEST = settings.IS_TEST

# JWT / Security
SECRET_KEY = settings.SECRET_KEY
ALGORITHM = settings.ALGORITHM

ACCESS_TOKEN_EXPIRE_MINUTES = settings.ACCESS_TOKEN_EXPIRE_MINUTES
REFRESH_TOKEN_EXPIRE_DAYS = settings.REFRESH_TOKEN_EXPIRE_DAYS
RESET_TOKEN_TTL_MINUTES = settings.RESET_TOKEN_TTL_MINUTES
MFA_TOKEN_TTL_SECONDS = settings.MFA_TOKEN_TTL_SECONDS

JWT_ISSUER = settings.JWT_ISSUER or "cti-app"
JWT_AUDIENCE = settings.JWT_AUDIENCE or "cti-frontend"

# Refresh cookie settings (canonical)
REFRESH_COOKIE_SECURE = settings.refresh_cookie_secure
REFRESH_COOKIE_SAMESITE = settings.refresh_cookie_samesite
REFRESH_COOKIE_PATH = settings.refresh_cookie_path

# Database / Services (if still needed elsewhere)
DATABASE_URL = settings.DATABASE_URL
DATABASE_URL_SYNC = settings.DATABASE_URL_SYNC
ES_URL = settings.ES_URL

# CORS
CORS_ORIGINS = settings.cors_origins_list()
CORS_ALLOW_CREDENTIALS = bool(settings.CORS_CREDENTIALS)
CORS_ALLOW_METHODS = settings.CORS_METHODS or "GET,POST,PUT,DELETE,OPTIONS"
CORS_ALLOW_HEADERS = settings.CORS_HEADERS or "Content-Type,Authorization"

# 2FA/TOTP (proxy)
FERNET_KEY = settings.FERNET_KEY or ""
TOTP_ISSUER = settings.TOTP_ISSUER or "CTI App"
TOTP_DIGITS = settings.TOTP_DIGITS
TOTP_INTERVAL = settings.TOTP_INTERVAL
TOTP_DRIFT_WINDOW = settings.TOTP_DRIFT_WINDOW

BACKUP_CODE_PEPPER = settings.BACKUP_CODE_PEPPER or ""
REQUIRE_BACKUP_CODE_PEPPER = bool(settings.REQUIRE_BACKUP_CODE_PEPPER)
