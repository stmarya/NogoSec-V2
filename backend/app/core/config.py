# backend/app/core/config.py

from typing import Optional
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
import base64


def _b64_pad(s: str) -> str:
    return s + "=" * ((4 - len(s) % 4) % 4)


class Settings(BaseSettings):
    """
    Konfigurasi utama aplikasi (Pydantic v2).
    Semua nilai dapat di-override via environment variables atau file .env.
    """
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ===== Environment =====
    ENV: str = Field(default="development")  # development|production|test
    DEBUG: bool = Field(default=False)

    @property
    def IS_PROD(self) -> bool:
        return self.ENV.lower() in {"prod", "production"}

    @property
    def IS_TEST(self) -> bool:
        return self.ENV.lower() in {"test", "testing"}

    # ===== App / Server =====
    PROJECT_NAME: str = Field(default="CTI App")
    BACKEND_ORIGIN: Optional[str] = Field(default=None)
    FRONTEND_ORIGIN: Optional[str] = Field(default="http://localhost:3000")
    HOST: str = Field(default="0.0.0.0")
    PORT: int = Field(default=8000)

    # ===== API Docs Security =====
    DOCS_USERNAME: str = Field(default="admin")
    DOCS_PASSWORD: str = Field(default="ChangeMe!123")

    # ===== Database / Storage =====
    DATABASE_URL: Optional[str] = Field(default=None)
    DATABASE_URL_SYNC: Optional[str] = Field(default=None)
    ES_URL: Optional[str] = Field(default=None)
    ES_URL: Optional[str] = Field(default=None)

    # ===== CORS =====
    CORS_ORIGINS: Optional[str] = Field(default=None)  # comma-separated
    CORS_METHODS: Optional[str] = Field(default=None)  # comma-separated
    CORS_HEADERS: Optional[str] = Field(default=None)  # comma-separated
    CORS_CREDENTIALS: Optional[bool] = Field(default=True)

    def cors_origins_list(self) -> list[str]:
        raw = self.CORS_ORIGINS or ""
        return [x.strip() for x in raw.split(",") if x.strip()]

    def cors_methods_list(self) -> list[str]:
        raw = self.CORS_METHODS or ""
        return [x.strip() for x in raw.split(",") if x.strip()]

    def cors_headers_list(self) -> list[str]:
        raw = self.CORS_HEADERS or ""
        return [x.strip() for x in raw.split(",") if x.strip()]

    # ===== JWT / Security =====
    SECRET_KEY: str = Field(default="change-me")
    ALGORITHM: str = Field(default="HS256")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = Field(default=30)
    REFRESH_TOKEN_EXPIRE_DAYS: int = Field(default=7)
    RESET_TOKEN_TTL_MINUTES: int = Field(default=30)
    MFA_TOKEN_TTL_SECONDS: int = Field(default=300)
    JWT_ISSUER: Optional[str] = Field(default="cti-app")
    JWT_AUDIENCE: Optional[str] = Field(default="cti-frontend")

    # Optional asymmetric JWT (RS256) support
    # - If ALGORITHM starts with "RS" then JWT_PRIVATE_KEY is used for signing
    #   and JWT_PUBLIC_KEY (or JWT_PUBLIC_KEYS_JSON) is used for verification.
    # - Keys should be PEM strings.
    JWT_PRIVATE_KEY: Optional[str] = Field(default=None)
    JWT_PUBLIC_KEY: Optional[str] = Field(default=None)
    JWT_KID: Optional[str] = Field(default=None)
    JWT_PUBLIC_KEYS_JSON: Optional[str] = Field(default=None)

    @field_validator("JWT_PRIVATE_KEY", "JWT_PUBLIC_KEY")
    @classmethod
    def _normalize_pem_multiline(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = str(v)
        # Allow .env single-line values that contain literal "\n"
        # e.g. JWT_PRIVATE_KEY="-----BEGIN...-----\n...\n-----END...-----"
        s = s.strip().strip('"').strip("'")
        s = s.replace("\\n", "\n")
        return s.strip() or None

    @property
    def JWT_SIGNING_KEY(self) -> bytes | str:
        """
        Key untuk HS256.
        - Jika SECRET_KEY diawali "base64:" atau "b64:", decode.
        - Selain itu, kembalikan string.
        """
        key = self.SECRET_KEY or "change-me"
        if isinstance(key, str):
            low = key.lower()
            if low.startswith("base64:") or low.startswith("b64:"):
                raw = key.split(":", 1)[1].strip()
                try:
                    return base64.urlsafe_b64decode(_b64_pad(raw))
                except Exception:
                    return base64.b64decode(_b64_pad(raw))
        return key

    # ===== Refresh cookie settings =====
    REFRESH_COOKIE_SECURE: Optional[bool] = Field(default=None)
    REFRESH_COOKIE_SAMESITE: Optional[str] = Field(default=None)  # lax|none|strict
    REFRESH_COOKIE_PATH: Optional[str] = Field(default=None)      # e.g. "/api/auth"

    @field_validator("REFRESH_COOKIE_SAMESITE")
    @classmethod
    def _validate_samesite(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        s = str(v).strip().lower()
        if s not in {"lax", "none", "strict"}:
            return "lax"
        return s

    @property
    def refresh_cookie_secure(self) -> bool:
        # default: secure in prod, else false
        if self.REFRESH_COOKIE_SECURE is None:
            return bool(self.IS_PROD)
        return bool(self.REFRESH_COOKIE_SECURE)

    @property
    def refresh_cookie_samesite(self) -> str:
        # default: lax (safe)
        return (self.REFRESH_COOKIE_SAMESITE or "lax").strip().lower()

    @property
    def refresh_cookie_path(self) -> str:
        # ✅ FIX: auth endpoints kamu sudah /api/auth, jadi cookie path default harus match
        return (self.REFRESH_COOKIE_PATH or "/").strip() or "/"

    # ===== TOTP / MFA =====
    TOTP_ISSUER: Optional[str] = Field(default="CTI App")
    FERNET_KEY: Optional[str] = Field(default=None)
    TOTP_DIGITS: int = Field(default=6)
    TOTP_INTERVAL: int = Field(default=30)
    TOTP_DRIFT_WINDOW: int = Field(default=1)

    # Backup code pepper (recommended)
    BACKUP_CODE_PEPPER: Optional[str] = Field(default=None)
    REQUIRE_BACKUP_CODE_PEPPER: bool = Field(default=False)

    # ===== Rate Limiting (dipakai oleh limiter.py & main.py) =====
    RATE_LIMIT_ENABLED: bool = Field(default=False)
    RATE_LIMIT_REDIS_URL: Optional[str] = Field(default=None)

    # Global default limit (SlowAPI Limiter.default_limits)
    # Contoh: "200/minute" atau "100/minute"
    RATE_LIMIT_DEFAULT: Optional[str] = Field(default=None)

    # Limit khusus auth endpoints (dipakai via decorator di auth routes)
    # Contoh: "10/minute" atau "5/minute;30/hour"
    RATE_LIMIT_AUTH: Optional[str] = Field(default=None)

    # ===== Partner API (Machine-to-Machine / OpenAPI) =====
    PARTNER_API_ENABLED: bool = Field(default=False)
    PARTNER_API_TOKEN_EXPIRE_MINUTES: int = Field(default=10)
    PARTNER_API_CLIENTS_JSON: Optional[str] = Field(default=None)
    PARTNER_API_ADMIN_ONLY: bool = Field(default=False)


settings = Settings()
# reload trigger
