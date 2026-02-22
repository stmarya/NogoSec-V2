# backend/app/routes/auth_extra.py


from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.core.config import settings
from app.database import get_async_session  # konsisten dengan file routes lain
from app.security import hash_password       # konsisten dengan users_routes.py
from app.services.mailer import send_email
from app.services.tokens import (
    create_token,
    consume_token,
    RESET_TABLE,
    ACTIVATION_TABLE,
)

router = APIRouter(prefix="/auth", tags=["auth-extra"])


# ========= Schemas =========
class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(..., min_length=10)
    new_password: str = Field(..., min_length=12, max_length=128)


class ActivateIn(BaseModel):
    token: str = Field(..., min_length=10)


class ResendActivationIn(BaseModel):
    email: EmailStr


# ========= Helpers =========
def _reset_link(token: str) -> str:
    fe = str(settings.FRONTEND_ORIGIN).rstrip("/")
    return f"{fe}/reset-password?token={token}"


def _activation_link(token: str) -> str:
    fe = str(settings.FRONTEND_ORIGIN).rstrip("/")
    return f"{fe}/activate?token={token}"


async def _get_user_by_email(session: AsyncSession, email: str):
    q = await session.execute(
        text(
            """
            SELECT id, email, is_active
            FROM users
            WHERE lower(email) = lower(:email)
              AND deleted_at IS NULL
            LIMIT 1
            """
        ),
        {"email": email},
    )
    return q.mappings().first()


# ========= Endpoints =========

@router.post("/password/forgot", status_code=200)
async def password_forgot(
    payload: ForgotPasswordIn,
    session: AsyncSession = Depends(get_async_session),
):
    """
    Selalu 200; tidak membocorkan apakah email terdaftar.
    Jika user ada → buat token reset dan kirim email berisi link.
    """
    user = await _get_user_by_email(session, payload.email)
    if user:
        raw = await create_token(session, user_id=int(user["id"]), table=RESET_TABLE)
        link = _reset_link(raw)
        html = f"""
        <p>Hai,</p>
        <p>Kami menerima permintaan reset password untuk akun <b>{payload.email}</b>.</p>
        <p>Silakan klik tautan berikut untuk mengatur password baru (berlaku 60 menit):</p>
        <p><a href="{link}">{link}</a></p>
        <p>Abaikan email ini jika kamu tidak meminta reset.</p>
        """
        try:
            await send_email(payload.email, "Reset Password - CTI App", html)
        except Exception:
            # Tetap kembalikan 200 demi keamanan
            pass

    return {"message": "If the email exists, a reset link has been sent."}


@router.post("/password/reset", status_code=200)
async def password_reset(
    payload: ResetPasswordIn,
    session: AsyncSession = Depends(get_async_session),
):
    """
    Validasi token; update password_hash user; tandai token used.
    """
    user_id = await consume_token(
        session, raw_token=payload.token, table=RESET_TABLE, mark_used=True
    )
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired token"
        )

    # Update password
    new_hash = hash_password(payload.new_password)
    await session.execute(
        text(
            """
            UPDATE users
            SET password_hash = :ph, updated_at = now()
            WHERE id = :uid
            """
        ),
        {"ph": new_hash, "uid": user_id},
    )
    await session.commit()
    return {"message": "Password updated"}


@router.post("/activate", status_code=200)
async def activate_account(
    payload: ActivateIn,
    session: AsyncSession = Depends(get_async_session),
):
    """
    Aktivasi akun: validasi token; set is_active=true; tandai token used.
    """
    user_id = await consume_token(
        session, raw_token=payload.token, table=ACTIVATION_TABLE, mark_used=True
    )
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired token"
        )

    await session.execute(
        text(
            """
            UPDATE users
            SET is_active = TRUE, updated_at = now()
            WHERE id = :uid
            """
        ),
        {"uid": user_id},
    )
    await session.commit()
    return {"message": "Account activated"}


@router.post("/activate/resend", status_code=200)
async def resend_activation_email(
    payload: ResendActivationIn,
    session: AsyncSession = Depends(get_async_session),
):
    """
    Kirim ulang email aktivasi jika account ada & belum aktif.
    Selalu 200; tidak membocorkan status akun.
    """
    user = await _get_user_by_email(session, payload.email)
    if user and not bool(user["is_active"]):
        raw = await create_token(session, user_id=int(user["id"]), table=ACTIVATION_TABLE)
        link = _activation_link(raw)
        html = f"""
        <p>Hai,</p>
        <p>Akun <b>{payload.email}</b> membutuhkan aktivasi.</p>
        <p>Silakan klik tautan berikut untuk mengaktifkan (berlaku 60 menit):</p>
        <p><a href="{link}">{link}</a></p>
        """
        try:
            await send_email(payload.email, "Aktivasi Akun - CTI App", html)
        except Exception:
            pass

    return {"message": "If the account exists and is inactive, an activation email has been sent."}
