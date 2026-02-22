# backend/app/schemas/user.py


from typing import Optional
from datetime import datetime

from pydantic import BaseModel, EmailStr, Field
from typing import Optional
# Tambahan schema untuk ganti password
class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

# Tambahan schema untuk preferensi notifikasi
class NotificationPrefs(BaseModel):
    email_enabled: bool = True
    telegram_enabled: bool = False
    whatsapp_enabled: bool = False
    telegram_chat_id: Optional[str] = None
    whatsapp_number: Optional[str] = None

# Token schemas
class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


class TokenPayload(BaseModel):
    sub: Optional[str] = None
    exp: Optional[int] = None


# User schemas
USERNAME_PATTERN = r"^[A-Za-z0-9_.-]{3,64}$"

class UserBase(BaseModel):
    username: str = Field(..., min_length=3, max_length=64, pattern=USERNAME_PATTERN)
    email: EmailStr
    name: str = Field(..., min_length=1, max_length=120)

    is_active: Optional[bool] = True
    is_superuser: Optional[bool] = False


class UserCreate(UserBase):
    password: str = Field(..., min_length=8, max_length=128)


class UserUpdate(BaseModel):
    username: Optional[str] = Field(None, min_length=3, max_length=64, pattern=USERNAME_PATTERN)
    email: Optional[EmailStr] = None
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    password: Optional[str] = Field(None, min_length=8, max_length=128)
    is_active: Optional[bool] = None
    is_superuser: Optional[bool] = None


class UserOut(BaseModel):
    id: int
    username: str
    email: EmailStr
    name: str
    is_active: Optional[bool] = True
    is_superuser: Optional[bool] = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    # === 2FA flag untuk FE ===
    is_totp_enabled: Optional[bool] = False

    class Config:
        from_attributes = True


class UserOutSafe(BaseModel):
    id: int
    username: str
    email: EmailStr
    name: str
    is_active: Optional[bool] = True
    # is_superuser EXCLUDED intentionally to prevent response manipulation/spoofing
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    last_login_at: Optional[datetime] = None
    is_totp_enabled: Optional[bool] = False

    class Config:
        from_attributes = True
