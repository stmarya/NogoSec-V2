# backend/app/routes/auth_register.py


import uuid
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy import select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_async_session
from app.models.user import User
from app.schemas.user import UserCreate  # pastikan tersedia: username, email, name?, password
from app.utils.security import hash_password

# JWT + config + RBAC (versi baru)
from app.core.security import create_access_token, create_refresh_token
from app.core.config import settings
from app.services.rbac import get_user_role_and_permissions
from app.services.sessions import touch_session
from app.core.limiter import limiter

# ===== Optional features (guarded) =====
# Token untuk aktivasi user (opsional)
try:  # pragma: no cover
    from app.services.tokens import create_token, ACTIVATION_TABLE  # type: ignore
except Exception:  # pragma: no cover
    create_token = None
    ACTIVATION_TABLE = "user_activation"

# Link aktivasi (opsional) — toleran namespace lama/baru
try:  # pragma: no cover
    # prefer lokasi sekarang
    from app.routes.auth_extra import _activation_link  # type: ignore
except Exception:  # pragma: no cover
    try:
        # fallback kompat
        from app.api.routes.auth_extra import _activation_link  # type: ignore
    except Exception:
        def _activation_link(*_args, **_kwargs):
            return None

# Mailer (opsional)
try:  # pragma: no cover
    from app.services.mailer import send_email  # type: ignore
except Exception:  # pragma: no cover
    async def send_email(*_args, **_kwargs):
        # no-op jika mailer belum tersedia
        return None

router = APIRouter(prefix="/api/auth", tags=["Auth"])


@router.post("/register", status_code=status.HTTP_201_CREATED)
@limiter.limit("3/minute")
async def register(
    request: Request,
    payload: UserCreate,
    session: AsyncSession = Depends(get_async_session),
) -> dict:
    """
    Registrasi user baru dan langsung mengeluarkan ACCESS + REFRESH token
    dengan klaim yang konsisten dengan /api/auth/login.
    """

    # Validasi minimal password (opsional — boleh disesuaikan)
    if not getattr(payload, "password", None) or len(payload.password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 8 characters.",
        )

    # Normalisasi input
    username = payload.username.strip()
    email = payload.email.strip().lower()
    name = (getattr(payload, "name", None) or username).strip()

    # Cek duplikat username/email
    existing: Optional[User] = (
        await session.execute(
            select(User).where(or_(User.username == username, User.email == email))
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username or email already registered.",
        )

    # Buat user
    user = User(
        username=username,
        email=email,
        name=name,
        password_hash=hash_password(payload.password),
        is_active=True,      # jika butuh aktivasi, ubah False dan sesuaikan FE
        is_superuser=False,
    )
    session.add(user)
    await session.commit()
    await session.refresh(user)

    # Kirim email aktivasi jika komponen tersedia (best-effort; jangan gagalkan registrasi)
    try:
        if create_token is not None:
            raw_token = await create_token(session, user_id=user.id, table=ACTIVATION_TABLE)
            link = _activation_link(raw_token)
            if link:
                await send_email(
                    user.email,
                    "Aktivasi Akun - CTI App",
                    f"""
                    <p>Hai, {user.name}!</p>
                    <p>Terima kasih telah mendaftar. Jika diminta, aktivasi akun dengan tautan berikut (berlaku 60 menit):</p>
                    <p><a href="{link}">{link}</a></p>
                    """,
                )
    except Exception:
        pass

    # RBAC untuk klaim token (samakan dengan /api/auth/login)
    rbac = await get_user_role_and_permissions(
        session,
        user_id=user.id,
        is_superuser=getattr(user, "is_superuser", False),
    )
    role_name = rbac.role or "viewer"
    perm_slugs = rbac.permissions or []

    # JWT: sub = user.id (string) → kompatibel get_current_user
    sid = str(uuid.uuid4())
    
    # Server-side tracking
    await touch_session(
        session,
        user_id=user.id,
        session_id=sid,
        user_agent=request.headers.get("user-agent"),
        ip=request.client.host if request.client else None
    )

    access = create_access_token(
        subject=str(user.id),
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        extra_claims={
            "sid": sid,
            "jti": str(uuid.uuid4()),
            "email": user.email,
            "name": getattr(user, "name", None),
            # "role": role_name,      <-- REMOVED
            # "permissions": perm_slugs, <-- REMOVED
        },
    )
    refresh = create_refresh_token(subject=str(user.id), sid=sid)

    # FE mengharapkan struktur ini (sama seperti login)
    return {
        "access_token": access,
        "refresh_token": refresh,
        "token_type": "bearer",
    }
