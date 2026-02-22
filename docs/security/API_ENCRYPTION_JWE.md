# API Sensitive Data Protection (Asymmetric JWE v2)

## Overview

We no longer use browser-side shared-secret JWE decryption (`REACT_APP_SECRET_KEY`) for frontend APIs.

This redesign is required to address **Secret Key Disclosure** risk, because any secret embedded in frontend bundles can be extracted by users/attackers.

Current browser strategy:

- Transport protection via HTTPS/TLS.
- Strict server-side authorization (RBAC + tenant scoping).
- Response minimization/sanitization for sensitive fields.
- No frontend secret material for API decryption.
- Asymmetric JWE for selected sensitive endpoints using per-session client key registration.

## Security Decision

- Deprecated pattern: backend encrypts payload with JWE and frontend decrypts using shared secret.
- Active pattern: asymmetric JWE (client-generated RSA keypair) for selected sensitive endpoints.

Rationale:

- If a browser can decrypt, the user can also extract the key or plaintext.
- Security must rely on access control and data minimization, not client-held secrets.

## Endpoint Behavior (Browser-Facing)

1. Asymmetric JWE-protected (phase 1)

- `/api/auth/rbac-me`
- `/api/auth/me-tenants`

Flow:

- Frontend generates ephemeral RSA keypair (WebCrypto).
- Frontend sends public JWK to `/api/auth/jwe/register-key` (auth required).
- Backend encrypts response with registered public key.
- Frontend decrypts with in-memory private key.

2. Plaintext JSON (current)

- `/api/users/me` (GET/PATCH)
- `/api/users/me/settings` (GET/PATCH)

3. MFA management

- `/api/auth/mfa/setup`
- `/api/auth/mfa/enroll` (legacy alias)
- `/api/auth/mfa/verify`
- `/api/auth/mfa/backup-codes` (GET/POST)
- `/api/auth/mfa/backup-codes/regen` (POST)
- `/api/auth/mfa/challenge/totp`
- `/api/auth/mfa/challenge/backup-code`

4. Session/account metadata

- `/api/users/me/activity`
- `/api/users/me/sessions`
- `/api/system/features`

## Backend Notes

- `app/security.py::encrypt_jwe_with_public_jwk` is used for asymmetric browser JWE.
- Key registration state is session-bound and stored server-side with TTL.

## Frontend Notes

- `src/services/api.js::decryptResponse` decrypts `{ enc: ... }` using client private key.
- If key registration is missing, backend returns `428 Client JWE key is not registered`.

## Operational Guidance

1. Never store API decryption secrets in frontend env variables.
2. Enforce least-privilege permissions and tenant isolation on backend.
3. Log and audit access to high-sensitivity endpoints.
4. Apply field-level masking/redaction where full value visibility is unnecessary.
