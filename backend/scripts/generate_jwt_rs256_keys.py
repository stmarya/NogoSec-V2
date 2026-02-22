"""Generate RS256 JWT keypair for CTI backend.

Usage:
  python backend/scripts/generate_jwt_rs256_keys.py

Output:
  - Prints PRIVATE and PUBLIC PEM
  - Prints .env-friendly single-line values using literal \n
Notes:
  - Requires `cryptography` (already a transitive dependency via python-jose[cryptography]).
  - Do NOT commit generated keys.
"""

from __future__ import annotations

import sys

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa


def _to_env_single_line(pem: str) -> str:
    return pem.replace("\n", "\\n")


def main() -> int:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    private_pem = key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8")

    public_pem = key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("utf-8")

    print("# === JWT RS256 keypair (DO NOT COMMIT) ===")
    print("\n# Private key (PEM)\n")
    print(private_pem)
    print("\n# Public key (PEM)\n")
    print(public_pem)

    print("\n# === .env single-line values (recommended for dotenv) ===")
    print('JWT_KID=default-2026-02')
    print(f'JWT_PRIVATE_KEY="{_to_env_single_line(private_pem).strip()}"')
    print(f'JWT_PUBLIC_KEY="{_to_env_single_line(public_pem).strip()}"')

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
