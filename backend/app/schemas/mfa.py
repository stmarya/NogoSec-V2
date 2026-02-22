# backend/app/schemas/mfa.py
# FINAL — Pydantic v2-safe MFA schemas
# - Adds from_attributes (v2 replacement for orm_mode)
# - Avoids ForwardRef issues that can cause: "TypeAdapter[...] is not fully defined"
# - Keeps backward-compatible field names & responses
# - Normalizes challenge requests to tolerate spaces / hyphens (backend should still sanitize)



from typing import List, Optional

from pydantic import BaseModel, Field, ConfigDict


# -------------------------
# Enroll / Setup
# -------------------------
class MfaEnrollResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    secret_preview: str
    otpauth_url: str
    qr_png_data_url: str


# -------------------------
# Verify / Enable
# -------------------------
class MfaVerifyRequest(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Accept common TOTP inputs (6 digits), allow spaces
    code: str = Field(
        ...,
        min_length=6,
        max_length=12,
        description="TOTP code (usually 6 digits)",
    )


class MfaVerifyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    enabled: bool = True
    # Only returned on initial enable or when (re)generating codes
    backup_codes: List[str] = Field(default_factory=list)


# -------------------------
# Login step-2 challenge (after password)
# -------------------------
class MfaChallengeRequest(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    mfa_token: Optional[str] = Field(
        default=None,
        min_length=8,
        description="Temporary MFA token from login step-1",
    )

    # TOTP is typically 6 digits; allow spaces just in case user copies with spaces
    code: str = Field(
        ...,
        min_length=6,
        max_length=12,
        description="TOTP code (usually 6 digits)",
    )


class MfaChallengeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    access_token: str
    token_type: str = "bearer"


class BackupCodeChallengeRequest(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    mfa_token: Optional[str] = Field(
        default=None,
        min_length=8,
        description="Temporary MFA token from login step-1",
    )

    # Allow formats like "ABCDE-FGHIJ" or "ABCDE FGHIJ"
    code: str = Field(
        ...,
        min_length=8,
        max_length=32,
        description="Backup code (e.g., ABCDE-FGHIJ)",
    )


class BackupCodeChallengeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    access_token: str
    token_type: str = "bearer"


# -------------------------
# Backup codes
# -------------------------
class BackupCodeStatus(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    total: int = 10
    remaining: int
    last_generated_at: Optional[str] = None


class BackupCodesResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # always return list of plaintext codes, shown once
    backup_codes: List[str] = Field(default_factory=list)


# -------------------------
# Disable MFA
# -------------------------
class MfaDisableRequest(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    # Can be either TOTP or backup code; backend will decide
    code: str = Field(..., min_length=6, max_length=32)


# -------------------------
# Optional: MFA status (recommended for FE Settings card)
# -------------------------
class MfaStatusResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    enabled: bool
    totp_enrolled: bool
    confirmed_at: Optional[str] = None
    backup_codes_remaining: int = 0


# ✅ Pydantic v2: ensure models are fully built (prevents ForwardRef / TypeAdapter errors)
MfaEnrollResponse.model_rebuild()
MfaVerifyRequest.model_rebuild()
MfaVerifyResponse.model_rebuild()
MfaChallengeRequest.model_rebuild()
MfaChallengeResponse.model_rebuild()
BackupCodeChallengeRequest.model_rebuild()
BackupCodeChallengeResponse.model_rebuild()
BackupCodeStatus.model_rebuild()
BackupCodesResponse.model_rebuild()
MfaDisableRequest.model_rebuild()
MfaStatusResponse.model_rebuild()
