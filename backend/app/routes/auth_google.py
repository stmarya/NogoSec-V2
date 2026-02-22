

from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, or_, text
from sqlalchemy.exc import IntegrityError

from app.database import get_session
from app.models.user import User
from app.security import hash_password, issue_token_pair
from app import config as settings
from app.services.sessions import touch_session
from app.core.limiter import limiter

# ---------- Konfigurasi ----------
# Ambil dari app.config bila ada; fallback ke nilai default yang aman
REFRESH_COOKIE_NAME = getattr(settings, "REFRESH_COOKIE_NAME", "rt")
REFRESH_COOKIE_PATH = getattr(settings, "REFRESH_COOKIE_PATH", "/auth")
REFRESH_HTTPONLY   = bool(getattr(settings, "REFRESH_COOKIE_HTTPONLY", True))
REFRESH_SAMESITE   = getattr(settings, "REFRESH_COOKIE_SAMESITE", "lax")
REFRESH_SECURE     = bool(getattr(settings, "REFRESH_COOKIE_SECURE", False))

GOOGLE_CLIENT_ID: str = getattr(settings, "GOOGLE_CLIENT_ID", "")  # wajib di-set

# Google verifier (server-side verify ID token)
try:
    from google.oauth2 import id_token as google_id_token
    from google.auth.transport import requests as google_requests
except Exception:
    google_id_token = None
    google_requests = None

router = APIRouter(prefix="/api/auth/google", tags=["Auth: Google"])


# ---------- Helpers ----------
async def _ensure_default_viewer_role(session: AsyncSession, user_id: int) -> None:
    """Pastikan user punya role 'viewer' jika tersedia (idempotent)."""
    viewer_id = await session.scalar(
        text("SELECT id FROM roles WHERE name = 'viewer' LIMIT 1")
    )
    if viewer_id is None:
        return
    await session.execute(
        text(
            """
            INSERT INTO user_roles (user_id, role_id)
            VALUES (:uid, :rid)
            ON CONFLICT DO NOTHING
            """
        ),
        {"uid": user_id, "rid": viewer_id},
    )
    await session.commit()


def _require_google_libs():
    if not google_id_token or not google_requests:
        raise HTTPException(
            status_code=500,
            detail="Google auth library not installed (pip install google-auth).",
        )
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(
            status_code=500,
            detail="Server misconfigured: GOOGLE_CLIENT_ID not set.",
        )


# ---------- Route ----------
@router.post("")
@limiter.limit("10/minute")
async def login_with_google(
    payload: dict,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    """
    Terima {credential: <Google ID token>} / {id_token: <Google ID token>},
    verifikasi ke Google, buat user jika belum ada, lalu keluarkan access+refresh token.
    """
    _require_google_libs()

    raw_token: Optional[str] = (
        (payload or {}).get("credential")
        or (payload or {}).get("id_token")
        or (payload or {}).get("token")
        or (payload or {}).get("jwt")
    )
    if not raw_token:
        raise HTTPException(status_code=400, detail="Missing Google ID token")

    try:
        idinfo = google_id_token.verify_oauth2_token(
            raw_token, google_requests.Request(), GOOGLE_CLIENT_ID
        )
    except Exception:
        # Termasuk Audience mismatch/expired/malformed otomatis jadi 401
        raise HTTPException(status_code=401, detail="Invalid Google ID token")

    email = (idinfo.get("email") or "").strip().lower()
    email_verified = bool(idinfo.get("email_verified"))
    sub = (idinfo.get("sub") or "").strip()
    name = (idinfo.get("name") or "").strip()

    if not email or not email_verified:
        raise HTTPException(status_code=403, detail="Google email not verified")
    if not sub:
        raise HTTPException(status_code=401, detail="Google token missing 'sub'")

    # Cari user by email (+ google_sub jika ada kolomnya)
    conditions: List = [User.email == email]
    if hasattr(User, "google_sub"):
        conditions.append(User.google_sub == sub)

    q = await session.execute(select(User).where(or_(*conditions)))
    user = q.scalar_one_or_none()

    if not user:
        # Buat user baru; password dummy (tidak digunakan untuk SSO)
        import secrets

        new_user_kwargs = dict(
            username=email.split("@")[0],
            email=email,
            name=name or email.split("@")[0],
            password_hash=hash_password(secrets.token_urlsafe(24)),
            is_active=True,
            is_superuser=False,
        )
        if hasattr(User, "provider"):
            new_user_kwargs["provider"] = "google"
        if hasattr(User, "google_sub"):
            new_user_kwargs["google_sub"] = sub

        user = User(**new_user_kwargs)
        session.add(user)
        try:
            await session.commit()
        except IntegrityError:
            await session.rollback()
            # Race condition: user dibuat di tempat lain; ambil ulang by email
            q = await session.execute(select(User).where(User.email == email))
            user = q.scalar_one_or_none()
            if not user:
                raise HTTPException(status_code=500, detail="User creation failed")

        await _ensure_default_viewer_role(session, user.id)
    else:
        # Lengkapi metadata opsional bila kosong
        updated = False
        if hasattr(User, "google_sub") and not (getattr(user, "google_sub", "") or "").strip():
            user.google_sub = sub
            updated = True
        if hasattr(User, "provider") and not (getattr(user, "provider", "") or "").strip():
            user.provider = "google"
            updated = True
        if updated:
            await session.commit()

    if not user.is_active:
        raise HTTPException(status_code=403, detail="User is inactive")

    # Keluarkan token pair + set refresh cookie (konsisten dengan /auth/login)
    import uuid
    sid = str(uuid.uuid4())
    
    await touch_session(
        session,
        user_id=user.id,
        session_id=sid,
        user_agent=request.headers.get("user-agent"),
        ip=request.client.host if request.client else None
    )

    access_token, refresh_token = issue_token_pair(
        sub=str(user.id),
        sid=sid,
        email=user.email,
        name=user.name,
    )

    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=REFRESH_HTTPONLY,
        secure=REFRESH_SECURE,
        samesite=REFRESH_SAMESITE,
        path=REFRESH_COOKIE_PATH,
    )
    return {"access_token": access_token, "token_type": "bearer"}
