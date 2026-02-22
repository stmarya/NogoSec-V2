# Change Password

**Status**: Stable
**Last Updated**: 2026-02-13

## 1. Executive Summary
The **Change Password** feature allows users to update their account credentials. It includes strict validation rules and security measures, such as automatic session revocation for other devices, to ensure account integrity.

## 2. Architecture & Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend (SecurityCard)
    participant API as API (Auth Routes)
    participant DB as Database (Users)
    participant S as Sessions (Active)

    U->>FE: Enters Current & New Password
    FE->>API: POST /change-password
    API->>DB: Fetch User & Password Hash
    DB-->>API: User Data
    API->>API: Verify Current Password
    alt Password Invalid
        API-->>FE: 401 Unauthorized
        FE-->>U: Show Error
    else Password Valid
        API->>API: Hash New Password (Argon2)
        API->>DB: Update password_hash
        API->>S: Revoke Other Sessions (sid != current)
        API-->>FE: 200 OK
        FE-->>U: Success Message
    end
```

-   **Data Source**: User input (Current Password, New Password, Confirm Password).
-   **Processing**: 
    1.  Validate `new_password` length (min 12 chars).
    2.  Verify `current_password` matches the stored hash.
    3.  Hash `new_password` (using Argon2/BCrypt via `passlib`).
    4.  Revoke all *other* active sessions to force re-login on other devices.
-   **Storage**: Updates the `password_hash` column in the `users` table.

## 3. Technical Implementation

### Backend
*   **API Endpoint**:
    *   `POST /api/auth/change-password`
*   **Key Files**:
    *   `app/routes/auth_routes.py` (Endpoint logic)
    *   `app/core/security.py` (`verify_password`, `hash_password`)

### Database Schema
```sql
-- Updates this column
UPDATE users SET password_hash = :new_hash WHERE id = :uid;
```

### Frontend
*   **Components**: `SecurityCard.jsx`.
*   **Validation**:
    *   Minimum 12 characters.
    *   New password must match Confirm password.
    *   Strength meter visualization.

## 4. Security Considerations
*   **Session Revocation**: Upon successful password change, **all other sessions are revoked**. This prevents an attacker with a stolen session cookie from maintaining access.
*   **Rate Limiting**: The endpoint is rate-limited (e.g., `20/minute`) to prevent brute-force attacks on the current password.
*   **Complexity Enforcement**: 
    *   Backend: Min 12 characters.
    *   Frontend: Visual strength meter (Capital, Number, Symbol).
*   **OAuth Restrictions**: Users authenticated via Google (OAuth) **cannot** change their password within this system, as it is managed by the provider.

## 5. Configuration & Deployment
*   **Env Vars**: None specific.
*   **Dependencies**: `passlib[bcrypt]`.

## 6. Observability & Troubleshooting
*   **Logs**:
    *   Success: No specific "password changed" audit log is currently generated in `auth_routes.py` (identified gap).
    *   Failure: `401 Unauthorized` (Current password incorrect), `400 Bad Request` (Complexity/Mismatch).

## 7. Future Roadmap / Recommendations
*   [ ] **Audit Logging**: Add `audit_log` entry for `user.password.changed` event.
*   [ ] **Email Notification**: Send a "Password Changed" email alert to the user.
*   [ ] **Password History**: Prevent reuse of the last 3 passwords.
