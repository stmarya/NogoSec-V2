# backend/app/routes/auth.py


from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy import select, or_, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError, ProgrammingError

from app.deps.rbac import get_current_user
from app.database import get_session
from app.database import get_async_session as get_db
from app.models.user import User
from app.schemas.user import ChangePasswordRequest, UserCreate, UserOut

# ✅ Use a single canonical security module to avoid shadowing/import conflicts
from app.security import (
    hash_password,
    verify_password,
    issue_token_pair,
    decode_access_token,
    decode_refresh_token,
    create_access_token,
    create_refresh_token,
    create_mfa_temp_token,
)

from app.services.sessions import touch_session, revoke_session
from app.core.limiter import limiter
from app.config import (
    REFRESH_COOKIE_SECURE,
    REFRESH_COOKIE_SAMESITE,
    REFRESH_COOKIE_PATH,
)

router = APIRouter(prefix="/auth", tags=["Auth"])
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login")

REFRESH_COOKIE_NAME = "rt"

# ===== RBAC HELPERS =====

FALLBACK_PERM_MAP = {
    1: "user.read",
    2: "user.write",
    3: "role.read",
    4: "role.write",
    5: "cve.read",
    6: "asset.read",
    7: "asset.write",
    8: "report.read",
}


def _cookie_samesite(value: str | None) -> str:
    v = (value or "lax").strip().lower()
    if v not in ("lax", "strict", "none"):
        return "lax"
    return v


def _cookie_path(value: str | None) -> str:
    v = (value or "").strip()
    return v if v else "/"


async def _load_all_permission_slugs(session: AsyncSession) -> list[str]:
    candidates = ["slug", "code", "key", "name", "permission"]
    for col in candidates:
        try:
            rows = await session.execute(text(f"SELECT {col} AS v FROM permissions"))
            vals = [getattr(r, "v", None) for r in rows.fetchall()]
            vals = [str(v).strip().lower() for v in vals if v]
            if vals:
                seen = set()
                return [x for x in vals if not (x in seen or seen.add(x))]
        except ProgrammingError as e:
            if "column" in str(e.orig):
                continue
            raise
        except Exception:
            continue

    try:
        rows = await session.execute(text("SELECT id FROM permissions"))
        ids = [int(r.id) for r in rows.fetchall() if getattr(r, "id", None) is not None]
        slugs = [FALLBACK_PERM_MAP[i] for i in ids if i in FALLBACK_PERM_MAP]
        seen = set()
        return [x for x in slugs if not (x in seen or seen.add(x))]
    except Exception:
        return list(FALLBACK_PERM_MAP.values())


async def _get_role_and_permissions(session: AsyncSession, user_id: int) -> tuple[str | None, list[str]]:
    role_name: str | None = None
    try:
        role_row = await session.execute(
            text(
                """
                SELECT r.name AS role
                FROM user_roles ur
                JOIN roles r ON r.id = ur.role_id
                WHERE ur.user_id = :uid
                ORDER BY r.name ASC
                LIMIT 1
                """
            ),
            {"uid": user_id},
        )
        rr = role_row.first()
        role_name = rr[0] if rr else None
    except Exception:
        role_name = None

    try_cols = ["slug", "code", "key", "name", "permission"]
    perms: list[str] = []
    for col in try_cols:
        try:
            res = await session.execute(
                text(
                    f"""
                    SELECT p.{col} AS v
                    FROM user_roles ur
                    JOIN role_permissions rp ON rp.role_id = ur.role_id
                    JOIN permissions p ON p.id = rp.permission_id
                    WHERE ur.user_id = :uid
                    """
                ),
                {"uid": user_id},
            )
            vals = [getattr(r, "v", None) for r in res.fetchall()]
            vals = [str(v).strip().lower() for v in vals if v]
            if vals:
                seen = set()
                perms = [x for x in vals if not (x in seen or seen.add(x))]
                break
        except ProgrammingError as e:
            if "column" in str(e.orig):
                continue
            raise
        except Exception:
            perms = []
            break

    if not perms:
        try:
            res = await session.execute(
                text(
                    """
                    SELECT p.id AS pid
                    FROM user_roles ur
                    JOIN role_permissions rp ON rp.role_id = ur.role_id
                    JOIN permissions p ON p.id = rp.permission_id
                    WHERE ur.user_id = :uid
                    """
                ),
                {"uid": user_id},
            )
            ids = [int(r.pid) for r in res.fetchall() if getattr(r, "pid", None) is not None]
            vals = [FALLBACK_PERM_MAP[i] for i in ids if i in FALLBACK_PERM_MAP]
            seen = set()
            perms = [x for x in vals if not (x in seen or seen.add(x))]
        except Exception:
            perms = []

    return role_name, perms


async def _ensure_default_viewer_role(session: AsyncSession, user_id: int) -> None:
    viewer_id = await session.scalar(text("SELECT id FROM roles WHERE name = 'viewer' LIMIT 1"))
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


@router.post("/register", response_model=UserOut, status_code=201)
async def register(payload: UserCreate, session: AsyncSession = Depends(get_session)):
    q = await session.execute(
        select(User).where(or_(User.username == payload.username.lower(), User.email == payload.email.lower()))
    )
    exists = q.scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=400, detail="User already exists")

    user = User(
        username=payload.username.lower(),
        email=payload.email.lower(),
        name=payload.name,
        password_hash=hash_password(payload.password),
        is_active=True,
        is_superuser=False,
    )
    session.add(user)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        raise HTTPException(status_code=400, detail="User already exists")

    await _ensure_default_viewer_role(session, user.id)

    return UserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        name=user.name,
        is_active=user.is_active,
        is_superuser=user.is_superuser,
        created_at=user.created_at,
        updated_at=user.updated_at,
        last_login_at=user.last_login_at,
    )


# Helper untuk mencatat history + counter + notifikasi
async def _record_login_attempt(
    session: AsyncSession,
    user: User,
    request: Request,
    status: str,  # "success" | "failed" | "mfa_required"
    reason: str | None = None,
) -> None:
    import datetime

    now_utc = datetime.datetime.now(datetime.timezone.utc)

    if status == "success":
        user.failed_login_attempts = 0
        user.locked_until = None
        user.last_login_at = now_utc
        user.last_login_ip = request.client.host if request.client else None

    elif status == "failed":
        current = user.failed_login_attempts or 0
        user.failed_login_attempts = current + 1

        # Stage 1: Temp Lock (5x fail) -> Lock 15 mins
        if user.failed_login_attempts == 5:
            user.locked_until = now_utc + datetime.timedelta(minutes=15)
            # TODO: send admin notification / security event

        # Stage 2: Perm Lock (>=10x fail) -> Deactivate
        elif user.failed_login_attempts >= 10:
            if user.is_active:
                user.is_active = False
                user.locked_until = None
                # TODO: send admin notification / security event

    # status == "mfa_required": do not touch counters and last_login_* (not full auth)

    hist = user.login_history
    if not isinstance(hist, list):
        hist = []

    entry = {
        "ts": now_utc.isoformat(),
        "ip": request.client.host if request.client else "unknown",
        "device_ua": request.headers.get("user-agent") or "unknown",
        "status": status,
    }
    if reason:
        entry["reason"] = reason

    hist.append(entry)
    if len(hist) > 100:
        hist = hist[-100:]

    user.login_history = hist

    session.add(user)
    await session.commit()
    await session.refresh(user)


@router.post("/login")
@limiter.limit("5/minute")
async def login(
    request: Request,
    response: Response,
    form: OAuth2PasswordRequestForm = Depends(),
    session: AsyncSession = Depends(get_session),
):
    import datetime

    ident = form.username.strip().lower()
    q = await session.execute(select(User).where(or_(User.username == ident, User.email == ident)))
    user = q.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 1) Temp lock check
    if user.locked_until:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
        if user.locked_until > now_utc:
            remaining_seconds = (user.locked_until - now_utc).total_seconds()
            minutes = int(remaining_seconds // 60) + 1
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Account temporarily locked. Please try again in {minutes} minutes.",
            )

    # 2) Password check
    if not verify_password(form.password, user.password_hash):
        await _record_login_attempt(session, user, request, status="failed", reason="invalid_password")

        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is permanently locked. Contact administrator.",
            )

        if user.locked_until and user.locked_until > datetime.datetime.now(datetime.timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account temporarily locked due to repeated failures. Try again in 15 minutes.",
            )

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # 3) Active status check
    if not user.is_active:
        await _record_login_attempt(session, user, request, status="failed", reason="account_inactive")
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Inactive account")

    # Resolve RBAC
    if getattr(user, "is_superuser", False):
        perms = await _load_all_permission_slugs(session)
        role_name = "admin"
    else:
        role_name, perms = await _get_role_and_permissions(session, user.id)
        role_name = role_name or "viewer"

    # 4) MFA gate
    mfa_on = bool(getattr(user, "mfa_enabled", False))
    totp_ready = bool(getattr(user, "totp_secret_enc", None)) and bool(getattr(user, "totp_confirmed_at", None))

    if mfa_on and totp_ready:
        await _record_login_attempt(session, user, request, status="mfa_required", reason="totp")
        mfa_token = create_mfa_temp_token(sub=str(user.id))
        return {"mfa_required": True, "mfa_token": mfa_token, "methods": ["totp", "backup_code"]}

    # 5) Full login success (no MFA)
    await _record_login_attempt(session, user, request, status="success")

    # Create session + issue token pair
    import uuid

    sid = str(uuid.uuid4())
    await touch_session(
        session,
        user_id=user.id,
        session_id=sid,
        user_agent=request.headers.get("user-agent"),
        ip=request.client.host if request.client else None,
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
        httponly=True,
        secure=bool(REFRESH_COOKIE_SECURE),
        samesite=_cookie_samesite(REFRESH_COOKIE_SAMESITE),
        path=_cookie_path(REFRESH_COOKIE_PATH),
    )

    return {"access_token": access_token, "token_type": "bearer"}


@router.post("/refresh")
@limiter.limit("20/minute")
async def refresh(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    """
    Rotate refresh token and mint a new access token.
    Production-grade: validate session (sid) is still active if present.
    """
    rt = request.cookies.get(REFRESH_COOKIE_NAME)
    if not rt:
        raise HTTPException(status_code=401, detail="Missing refresh token")

    try:
        payload = decode_refresh_token(rt)
        sub = payload.get("sub")
        sid = payload.get("sid") or payload.get("session_id")
        if not sub:
            raise ValueError("missing sub")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    # ✅ Validate session still active if we have sid
    if sid:
        try:
            from app.services.sessions import assert_session_active

            await assert_session_active(session, user_id=int(sub), session_id=str(sid))
        except Exception:
            raise HTTPException(status_code=401, detail="Session invalid or revoked")

    claims = {k: v for k, v in payload.items() if k in {"email", "name"}}
    if sid:
        claims["sid"] = sid

    new_access = create_access_token(sub=sub, **claims)
    new_refresh = create_refresh_token(sub=sub, **claims)

    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=new_refresh,
        httponly=True,
        secure=bool(REFRESH_COOKIE_SECURE),
        samesite=_cookie_samesite(REFRESH_COOKIE_SAMESITE),
        path=_cookie_path(REFRESH_COOKIE_PATH),
    )

    return {"access_token": new_access, "token_type": "bearer"}


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    rt = request.cookies.get(REFRESH_COOKIE_NAME)
    if rt:
        try:
            payload = decode_refresh_token(rt)
            sid = payload.get("sid") or payload.get("session_id")
            uid = payload.get("sub")
            if sid and uid:
                await revoke_session(session, user_id=int(uid), session_id=str(sid))
        except Exception:
            pass

    response.delete_cookie(key=REFRESH_COOKIE_NAME, path=_cookie_path(REFRESH_COOKIE_PATH))
    return {"detail": "logged_out"}


@router.get("/me")
async def me(user=Depends(get_current_user)):
    return user


@router.get("/me-tenants")
async def me_tenants(
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    rows = (
        await session.execute(
            text(
                """
                SELECT t.id, t.slug, t.name, tm.role
                FROM tenant_memberships tm
                JOIN tenants t ON t.id = tm.tenant_id
                WHERE tm.user_id = :uid
                ORDER BY t.name
                """
            ),
            {"uid": int(getattr(user, "id", 0) or 0)},
        )
    ).mappings().all()

    tenants = [dict(r) for r in rows]
    selected = (tenants[0]["slug"] if tenants else None)
    return {"tenants": tenants, "selected_tenant": selected}


@router.post("/change-password")
@limiter.limit("5/minute")
async def change_password(
    request: Request,
    payload: ChangePasswordRequest,
    user=Depends(get_current_user),
    session: AsyncSession = Depends(get_db),
):
    """
    Keep this endpoint’s hashing aligned with app.security.hash_password.
    """
    row = (
        await session.execute(
            text("SELECT id, password_hash FROM users WHERE id=:id"),
            {"id": int(user.id)},
        )
    ).mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="User not found")

    if not verify_password(payload.current_password, row["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    if len(payload.new_password or "") < 12:
        raise HTTPException(status_code=400, detail="New password must be at least 12 characters")

    new_hash = hash_password(payload.new_password)
    await session.execute(
        text("UPDATE users SET password_hash=:ph WHERE id=:id"),
        {"ph": new_hash, "id": int(user.id)},
    )
    await session.commit()
    return {"ok": True}


@router.get("/rbac-me", summary="Role & permissions of current user")
async def rbac_me(
    token: str = Depends(oauth2_scheme),
    session: AsyncSession = Depends(get_session),
):
    try:
        payload = decode_access_token(token)
        uid = int(payload.get("sub"))
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")

    uq = await session.execute(select(User).where(User.id == uid))
    user = uq.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if getattr(user, "is_superuser", False):
        permissions = await _load_all_permission_slugs(session)
        role = "admin"
    else:
        role, permissions = await _get_role_and_permissions(session, uid)
        role = role or "viewer"

    return {
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "is_superuser": user.is_superuser,
        },
        "role": role,
        "permissions": permissions,
    }
