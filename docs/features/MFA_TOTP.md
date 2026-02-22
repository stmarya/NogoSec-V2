# Two-Factor Authentication (TOTP)

**Status**: Stable
**Last Updated**: 2026-02-13

## 1. Executive Summary
Two-Factor Authentication (2FA) adds an extra layer of security to user accounts by requiring a Time-based One-Time Password (TOTP) in addition to the password. This feature strictly adheres to RFC 6238 and includes a backup code recovery mechanism.

## 2. Architecture & Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend (SecurityCard)
    participant API as API (MFA Routes)
    participant DB as Database (Users)

    Note over U, DB: Enrollment Phase
    U->>FE: Click "Enable MFA"
    FE->>API: POST /mfa/enroll
    API-->>FE: Return Secret + QR URL
    FE-->>U: Show QR Code
    U->>FE: Scan QR & Enter Code
    FE->>API: POST /mfa/verify (code)
    API->>API: Validate TOTP Code
    API->>DB: Set mfa_enabled=True
    API-->>FE: Return Backup Codes
    FE-->>U: Show Backup Codes

    Note over U, DB: Login Phase
    U->>API: Login (User/Pass)
    API-->>U: 200 OK (mfa_required=True)
    U->>API: POST /mfa/challenge (code)
    API-->>U: Return Access Token
```

-   **Data Source**: User scans a QR code using an Authenticator App (Google Authenticator, Authy, etc.).
-   **Processing**: The backend verifies the 6-digit code against the secret stored in the database.
-   **Storage**: 
    -   `totp_secret_enc`: Encrypted Base32 secret.
    -   `totp_backup_codes_hash`: Hashed list of 10 one-time use backup codes.

## 3. Technical Implementation

### Backend
*   **API Endpoints**:
    *   `POST /api/auth/mfa/enroll` - Initiates setup, returns encrypted secret & QR data.
    *   `POST /api/auth/mfa/verify` - Finalizes setup, enables MFA, returns backup codes.
    *   `POST /api/auth/mfa/challenge/totp` - Verifies TOTP during login (Step 2).
    *   `POST /api/auth/mfa/challenge/backup-code` - Verifies backup code during login.
*   **Key Files**:
    *   `app/routes/auth_mfa.py` - Main logic.
    *   `app/utils/totp.py` - Wrapper for `pyotp` (assumed).
    *   `app/models/user.py` - Schema definitions.

### Database Schema
The `users` table was extended to support MFA:

```sql
ALTER TABLE users ADD COLUMN mfa_enabled BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN totp_secret_enc TEXT; -- Encrypted using Fernet
ALTER TABLE users ADD COLUMN totp_confirmed_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE users ADD COLUMN totp_backup_codes_hash JSONB DEFAULT '[]';
```

### Frontend
*   **Components**: `SecurityCard.jsx` handles the setup, verification, and disable flows.
*   **QR Generation**: Currently uses `api.qrserver.com` to render the QR code for the `otpauth://` URI.
*   **Access Control**: The "Change Password" and "MFA" sections are toggled via feature flags (`OAUTH_ONLY`, `TOTP_ENABLED`).

## 4. Security Considerations
*   **Secret Encryption**: secrets are **never** stored in plain text. They are encrypted using Fernet (symmetric encryption) before strorage.
*   **Backup Codes**: Stored as **hashes** (bcrypt/argon2), not plain text. The backend only returns the plain (unhashed) codes ONCE upon generation.
*   **Rate Limiting**: All MFA endpoints are strictly rate-limited (e.g., `5/minute`) to prevent brute-force attacks.
*   **Fail-Secure**: If the MFA service is down, login defaults to "deny" for MFA-enabled users.

## 5. Configuration & Deployment
*   **Env Vars**: `TOTP_ENABLED=true`.
*   **Dependencies**: `cryptography`, `pyotp` (Python).

## 6. Observability & Troubleshooting
*   **Logs**: Audit logs capture `mfa.enroll.started`, `mfa.enabled`, `mfa.verify.failed`.
*   **Common Issues**:
    *   *Time Drift*: Users' devices must have correct time. Small window drift is allowed (usually +/- 30s).
    *   *Loss of Access*: If a user loses their authenticator and backup codes, an Admin must manually reset `mfa_enabled` to `false` via DB or Admin API.

## 7. Future Roadmap / Recommendations
*   [ ] **Switch to Local QR Generation**: Replace `api.qrserver.com` with a local JS library (`qrcode.react`) to prevent leaking the `otpauth` URI (which contains the secret) to a third party.
*   [ ] **WebAuthn / Passkeys**: Support hardware keys (YubiKey) for Phishing-Resistant MFA.
*   [ ] **Admin Reset UI**: Add a button in the Admin User Detail view to reset MFA for a locked-out user.
