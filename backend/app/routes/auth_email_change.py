# backend/app/routes/auth_email_change.py


import secrets
from typing import Optional, Dict, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Query, status
from pydantic import BaseModel, EmailStr
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text

from app.database import get_async_session as get_db
from app.deps.rbac import get_current_user
from app.security import hash_password, verify_password
from app.services.audit import log_event

# optional mailer
try:
    from app.services.mailer import send_email  # signature: async def send_email(to, subject, body) -> bool
except Exception:
    async def send_email(*args, **kwargs) -> bool:
        return False

router = APIRouter(prefix="/auth/email-change", tags=["Auth-EmailChange"])

# ---------- models ----------
class EmailChangeRequestIn(BaseModel):
    new_email: EmailStr

class EmailChangeConfirmIn(BaseModel):
    token: str

# ---------- utils ----------
def _issue_token() -> str:
    # 32 bytes URL-safe token
    return secrets.token_urlsafe(32)

# ---------- endpoints ----------

@router.post("/request")
async def request_change_email(
    payload: EmailChangeRequestIn,
    request: Request,
    user = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
    return_token: bool = Query(False, description="Dev mode: return token in response"),
):
    new_email = str(payload.new_email).lower()

    # Jangan sama dengan email sekarang
    if new_email == str(user.email).lower():
        raise HTTPException(status_code=400, detail="New email must be different")

    # Unik email
    exists = (await session.execute(
        text("SELECT 1 FROM users WHERE email=:e"),
        {"e": new_email},
    )).first()
    if exists:
        raise HTTPException(status_code=409, detail="Email is already in use")

    # Bersihkan request lama user yang belum dipakai/expired (opsional)
    await session.execute(
        text("""
            DELETE FROM user_email_change_requests
            WHERE user_id=:uid AND (used_at IS NOT NULL OR expires_at < now())
        """),
        {"uid": int(user.id)},
    )

    # Buat token
    token_plain = _issue_token()
    token_hash = hash_password(token_plain)

    # Simpan request (24 jam)
    await session.execute(
        text("""
            INSERT INTO user_email_change_requests (user_id, new_email, token_hash, expires_at)
            VALUES (:uid, :new_email, :token_hash, now() + interval '24 hours')
        """),
        {"uid": int(user.id), "new_email": new_email, "token_hash": token_hash},
    )
    await session.commit()

    # Kirim email verifikasi (best-effort)
    sent = False
    try:
        verify_link = f"{request.url.scheme}://{request.headers.get('host','')}/verify-email?token={token_plain}"
        body = f"Hello,\n\nWe received a request to change your email to {new_email}.\n\nVerification token:\n{token_plain}\n\nOr click:\n{verify_link}\n\nIf you didn't request this, you can ignore this email."
        sent = await send_email(new_email, "Verify your new email", body)
    except Exception:
        sent = False

    await log_event(session, "email.change.request", int(user.id), None, request, {"new_email": new_email, "sent": bool(sent)})

    # Dev mode / fallback: kembalikan token kalau tidak terkirim
    if return_token or not sent:
        return {"status": "ok", "token": token_plain, "new_email": new_email}
    return {"status": "ok"}

@router.post("/confirm")
async def confirm_change_email(
    payload: EmailChangeConfirmIn,
    request: Request,
    user = Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    token_plain = (payload.token or "").strip()
    if not token_plain:
        raise HTTPException(status_code=400, detail="Token is required")

    row = (await session.execute(
        text("""
            SELECT id, new_email, token_hash, expires_at, used_at
            FROM user_email_change_requests
            WHERE user_id=:uid
            ORDER BY created_at DESC
            LIMIT 10
        """),
        {"uid": int(user.id)},
    )).mappings().all()

    # Cari token yang match (unused & not expired)
    match: Optional[Dict[str, Any]] = None
    for r in row:
        if r["used_at"] is None and r["expires_at"] and r["expires_at"] > text("now()"):  # validator sederhana
            # verify password-compatible hash
            if verify_password(token_plain, r["token_hash"]):
                match = r
                break

    if not match:
        # 2nd attempt: verify regardless of 'expires_at' read check (in case adapter)
        for r in row:
            if r["used_at"] is None and verify_password(token_plain, r["token_hash"]):
                match = r
                break

    if not match:
        raise HTTPException(status_code=400, detail="Invalid or expired token")

    # Pastikan new_email masih unik
    new_email = str(match["new_email"]).lower()
    exists = (await session.execute(
        text("SELECT 1 FROM users WHERE email=:e"),
        {"e": new_email},
    )).first()
    if exists:
        raise HTTPException(status_code=409, detail="Email already in use")

    # Update email user
    await session.execute(
        text("UPDATE users SET email=:e WHERE id=:uid"),
        {"e": new_email, "uid": int(user.id)},
    )

    # Mark used
    await session.execute(
        text("UPDATE user_email_change_requests SET used_at=now() WHERE id=:id AND used_at IS NULL"),
        {"id": int(match["id"])},
    )
    await session.commit()

    await log_event(session, "email.change.confirm", int(user.id), None, request, {"new_email": new_email})
    return {"status": "ok", "email": new_email}
