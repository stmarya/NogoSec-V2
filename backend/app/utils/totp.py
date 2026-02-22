# backend/app/utils/totp.py


import base64
import io
import os
import secrets
import hashlib
import hmac
from typing import List, Tuple, Optional

import pyotp
from cryptography.fernet import Fernet, InvalidToken

# === Config from ENV ===
FERNET_KEY = (os.getenv("FERNET_KEY") or "").strip()
TOTP_ISSUER = (os.getenv("TOTP_ISSUER") or "CTI App").strip()
TOTP_DIGITS = int(os.getenv("TOTP_DIGITS", "6"))
TOTP_INTERVAL = int(os.getenv("TOTP_INTERVAL", "30"))
TOTP_DRIFT_WINDOW = int(os.getenv("TOTP_DRIFT_WINDOW", "1"))

# Recommended pepper for hashing backup codes (prevents offline cracking if DB leaks)
BACKUP_CODE_PEPPER = (os.getenv("BACKUP_CODE_PEPPER") or "").strip()

# If you want to allow dev without pepper, keep this False.
# In production, set REQUIRE_BACKUP_CODE_PEPPER=true.
REQUIRE_BACKUP_CODE_PEPPER = (os.getenv("REQUIRE_BACKUP_CODE_PEPPER") or "").strip().lower() in {
    "1", "true", "yes", "y", "on"
}


def _validate_fernet_key(key: str) -> Fernet:
    if not key:
        raise RuntimeError(
            "FERNET_KEY is not set. Generate with: python -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\""
        )
    try:
        return Fernet(key)
    except Exception as e:
        raise RuntimeError("FERNET_KEY is invalid (must be a valid Fernet key)") from e


fernet = _validate_fernet_key(FERNET_KEY)

if REQUIRE_BACKUP_CODE_PEPPER and not BACKUP_CODE_PEPPER:
    raise RuntimeError("BACKUP_CODE_PEPPER is required but not set (REQUIRE_BACKUP_CODE_PEPPER=true)")


# ---------- TOTP Secret ----------
def new_base32_secret() -> str:
    # pyotp returns base32 compatible secret (no padding)
    return pyotp.random_base32()


def encrypt_secret(secret: str) -> str:
    if not secret:
        raise ValueError("secret is required")
    return fernet.encrypt(secret.encode("utf-8")).decode("utf-8")


def decrypt_secret(secret_enc: str) -> str:
    if not secret_enc:
        raise ValueError("secret_enc is required")
    try:
        return fernet.decrypt(secret_enc.encode("utf-8")).decode("utf-8")
    except InvalidToken as e:
        # Caller should treat as inconsistent/compromised state
        raise RuntimeError("Invalid encrypted TOTP secret") from e


def _build_totp(secret: str) -> pyotp.TOTP:
    return pyotp.TOTP(secret, digits=TOTP_DIGITS, interval=TOTP_INTERVAL)


def provisioning_uri(secret: str, account_name: str) -> str:
    if not account_name:
        raise ValueError("account_name is required")
    totp = _build_totp(secret)
    return totp.provisioning_uri(name=account_name, issuer_name=TOTP_ISSUER)


def qr_data_url(provisioning_uri: str) -> str:
    """
    Generate QR code PNG as data URL.

    Note:
    - If FE generates QR locally, you may not need this.
    - Kept for backward-compat and admin tooling.
    """
    if not provisioning_uri:
        raise ValueError("provisioning_uri is required")

    # Lazy import to avoid hard dependency at import time
    try:
        import qrcode  # type: ignore
    except Exception as e:
        raise RuntimeError("QR generation requires 'qrcode' package. pip install qrcode[pil]") from e

    # Preferred: Pillow
    try:
        from qrcode.image.pil import PilImage  # type: ignore

        img = qrcode.make(provisioning_uri, image_factory=PilImage)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("utf-8")
    except Exception:
        # Fallback: pypng (optional)
        qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M)
        qr.add_data(provisioning_uri)
        qr.make(fit=True)
        matrix = qr.get_matrix()

        try:
            import png  # type: ignore
        except Exception as e:
            raise RuntimeError(
                "QR generation requires Pillow or pypng. Install one of: pip install pillow  OR  pip install pypng"
            ) from e

        width = len(matrix[0])
        height = len(matrix)
        # 1=white, 0=black (greyscale)
        rows = ([0 if cell else 1 for cell in row] for row in matrix)

        buf = io.BytesIO()
        writer = png.Writer(width=width, height=height, greyscale=True, bitdepth=1)
        writer.write(buf, rows)
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("utf-8")


def _normalize_totp(code: str) -> str:
    # allow "123 456"
    return (code or "").replace(" ", "").strip()


def verify_totp(secret: str, code: str) -> bool:
    """
    Strict TOTP verification:
    - digits-only
    - length must match TOTP_DIGITS
    - allow drift window via TOTP_DRIFT_WINDOW
    """
    try:
        c = _normalize_totp(code)
        if not c:
            return False
        if not c.isdigit():
            return False
        if len(c) != int(TOTP_DIGITS):
            return False

        totp = _build_totp(secret)
        return bool(totp.verify(c, valid_window=int(TOTP_DRIFT_WINDOW)))
    except Exception:
        return False


# ---------- Backup Codes ----------
def _normalize_backup_code(v: str) -> str:
    # Accept "abcde-fghij", "ABCDE F GHIJ", etc.
    return (v or "").replace(" ", "").strip().upper()


def _hash_backup_code(plain: str) -> str:
    """
    Hash backup code.
    Recommended: HMAC with server pepper.
    Backward-compat: if no pepper, fallback to sha256(code).

    IMPORTANT:
    - Pepper should be kept secret (env/secret manager).
    - Hashes are safe to store in DB.
    """
    code = _normalize_backup_code(plain)
    if not code:
        return hashlib.sha256(b"").hexdigest()

    if BACKUP_CODE_PEPPER:
        return hmac.new(BACKUP_CODE_PEPPER.encode("utf-8"), code.encode("utf-8"), hashlib.sha256).hexdigest()

    # fallback (dev / legacy)
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


def generate_backup_codes(n: int = 10) -> Tuple[List[str], List[str]]:
    """
    Return (list_plaintext, list_hashes).
    Plaintext must be shown only once.
    """
    plains: List[str] = []
    hashes: List[str] = []

    count = int(n)
    if count <= 0:
        count = 10

    for _ in range(count):
        # token_urlsafe may include '-' '_' ; we normalize to A-Z0-9 with upper()
        raw = secrets.token_urlsafe(8)[:10].upper()
        code = f"{raw[:5]}-{raw[5:]}"
        plains.append(code)
        hashes.append(_hash_backup_code(code))

    return plains, hashes


def match_and_consume_backup_code(input_code: str, stored_hashes: List[str]) -> Tuple[bool, List[str]]:
    """
    Check whether input matches one of stored hashes; if yes, consume it (remove from list).
    """
    hashes = stored_hashes or []
    if not hashes:
        return False, hashes

    h = _hash_backup_code(input_code)
    # Using membership is fine here; hashes are fixed-length hex strings.
    if h in hashes:
        new_list = [x for x in hashes if x != h]
        return True, new_list

    return False, hashes
