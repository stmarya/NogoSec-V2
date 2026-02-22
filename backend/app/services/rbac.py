# app/services/rbac.py

from dataclasses import dataclass
from typing import List, Optional

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

# === Fallback: mapping ID -> slug FE (sinkron dengan isi tabel permissions kamu) ===
# DB kamu berisi:
# 1 user.read, 2 user.write, 3 role.read, 4 role.write,
# 5 cve.read, 6 asset.read, 7 asset.write, 8 report.read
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

# Urutan prioritas kolom string yang dicoba di tabel permissions
# (disesuaikan dengan skema kamu: ada slug & code)
PERM_COL_CANDIDATES = ["slug", "code", "key", "name", "permission"]


@dataclass
class UserRBAC:
    """Hasil resolusi RBAC untuk satu user."""
    user_id: int
    role: Optional[str]
    permissions: List[str]  # slug FE (user.write, asset.read, ...)


# ---------- Helpers ----------

def _normalize_slugs(values: List[object]) -> List[str]:
    out: List[str] = []
    for v in values:
        if v is None:
            continue
        s = str(v).strip().lower()
        if s:
            out.append(s)
    # uniq sambil pertahankan urutan
    seen = set()
    return [x for x in out if not (x in seen or seen.add(x))]


async def _load_all_permission_slugs(session: AsyncSession) -> List[str]:
    """
    Ambil seluruh permission sebagai slug.
    Prefer kolom string (slug/code/key/name/permission).
    Jika tidak ada kolom string, fallback dari id -> FALLBACK_PERM_MAP.
    """
    for col in PERM_COL_CANDIDATES:
        try:
            rows = await session.execute(text(f"SELECT {col} AS v FROM permissions"))
            vals = [getattr(r, "v", None) for r in rows.fetchall()]
            slugs = _normalize_slugs(vals)
            if slugs:
                return slugs
        except ProgrammingError as e:
            # kolom tidak ada → lanjut kandidat berikutnya
            if "column" in str(e.orig):
                continue
            raise
        except Exception:
            continue

    # Fallback: dari id (terutama untuk lingkungan lama / migrasi)
    try:
        rows = await session.execute(text("SELECT id FROM permissions"))
        ids = [int(getattr(r, "id")) for r in rows.fetchall() if getattr(r, "id", None) is not None]
        return [FALLBACK_PERM_MAP[i] for i in ids if i in FALLBACK_PERM_MAP]
    except Exception:
        return list(FALLBACK_PERM_MAP.values())


# ---------- Public API ----------

async def get_user_role_and_permissions(
    session: AsyncSession,
    user_id: int,
    *,
    is_superuser: bool = False,
) -> UserRBAC:
    """
    Ambil role utama (single) & daftar permissions user sebagai slug FE.
    - Admin (is_superuser=True) → dapat semua permission.
    - Tahan-banting terhadap variasi kolom di tabel permissions.
    """
    # Admin → semua izin
    if is_superuser:
        all_perms = await _load_all_permission_slugs(session)
        return UserRBAC(user_id=user_id, role="admin", permissions=all_perms)

    # Role utama user (ambil yang pertama by name ASC)
    role_row = (await session.execute(
        text("""
            SELECT r.name AS role
            FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = :uid
            ORDER BY r.name ASC
            LIMIT 1
        """),
        {"uid": user_id},
    )).first()
    role_name: Optional[str] = role_row[0] if role_row else None

    perms: List[str] = []
    if role_name:
        # Coba ambil nilai string dari beberapa kolom kandidat
        for col in PERM_COL_CANDIDATES:
            try:
                res = await session.execute(
                    text(f"""
                        SELECT p.{col} AS v
                        FROM user_roles ur
                        JOIN role_permissions rp ON rp.role_id = ur.role_id
                        JOIN permissions p ON p.id = rp.permission_id
                        WHERE ur.user_id = :uid
                    """),
                    {"uid": user_id},
                )
                vals = [getattr(r, "v", None) for r in res.fetchall()]
                perms = _normalize_slugs(vals)
                if perms:
                    break
            except ProgrammingError as e:
                if "column" in str(e.orig):
                    continue
                raise
            except Exception:
                perms = []
                break

    # Fallback: mapping dari id → slug jika string kosong
        if not perms:
            try:
                res = await session.execute(
                    text("""
                        SELECT p.id AS pid
                        FROM user_roles ur
                        JOIN role_permissions rp ON rp.role_id = ur.role_id
                        JOIN permissions p ON p.id = rp.permission_id
                        WHERE ur.user_id = :uid
                    """),
                    {"uid": user_id},
                )
                ids = [int(getattr(r, "pid")) for r in res.fetchall() if getattr(r, "pid", None) is not None]
                perms = [FALLBACK_PERM_MAP[i] for i in ids if i in FALLBACK_PERM_MAP]
            except Exception:
                perms = []

    # --- MANUAL INJECTION (Fix for missing DB perms) ---
    role_lower = (role_name or "").lower()
    
    # 1. Admin/Owner (Read + Write)
    if is_superuser or role_lower in ("admin", "owner"):
        if "intel.read" not in perms: perms.append("intel.read")
        if "intel.write" not in perms: perms.append("intel.write")

    # 2. Manager/Analyst (Read only)
    elif role_lower in ("manager", "analyst"):
        if "intel.read" not in perms: perms.append("intel.read")
    
    # DEBUG: Log RBAC resolution
    import logging
    logging.getLogger(__name__).info(f"RBAC resolve user={user_id} role={role_name} perms={perms} is_superuser={is_superuser}")

    return UserRBAC(user_id=user_id, role=role_name, permissions=perms)
