# Login History & Session Management

The **Login History** feature provides users with transparency regarding their account access, allowing them to detect unauthorized activity. It is accessible via the **Profile & Settings** page.

## 1. Feature Overview

The system tracks all authentication attempts (both successful and failed) and maintains a secure log accessible to the user.

### Key Capabilities
-   **View History**: Users can see their last 50 login attempts.
-   **Clear History**: Users can voluntarily clear their local history (soft-delete).
-   **Session Management**: Users can view and revoke active sessions.

## 2. Architecture & Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant API as API (Auth Routes)
    participant DB as Database (Users)
    participant L as Logs (History)

    U->>API: Login Request (Credentials)
    API->>DB: Verify Credentials
    alt Success
        API->>L: Log "success" (IP, UA, Timestamp)
        API->>DB: Update last_login_at
        API-->>U: Return Token
    else Failure
        API->>L: Log "failed" (IP, Timestamp, Reason)
        API-->>U: 401 Unauthorized
    end
```

## 3. Data Collection

The following data points are captured during the login process (`auth_routes.py`):

| Field | Description | Privacy Measure |
| :--- | :--- | :--- |
| `ts` | UTC Timestamp of the event. | - |
| `ip` | Client IP address. | **Pseudonymized** (last oktet masked, e.g., `192.168.1.x`) |
| `device_ua` | User Agent string. | Parsed to show only Browser name (e.g., "Chrome") on UI. |
| `status` | "success" or "failed". | - |
| `country` | Geo-IP based country code (if available). | - |

> **Privacy Note**: To protect user privacy, IP addresses are pseudonymized before being sent to the frontend. The full IP may be retained in backend logs for audit purposes but is masked in the user-facing API.

## 4. Technical Implementation

### Backend (`app/routes/users_routes.py`)
The `User` model (`app/models/user.py`) stores history in a `JSONB` column named `login_history`.

-   **GET /api/users/me/activity**:
    -   Fetches the `login_history` JSON array.
    -   Filters out items marked as `deleted_at`.
    -   Applies pseudonymization to IPs (`_pseudonymize_ip`).
    -   Returns the last 50 items.
-   **DELETE /api/users/me/activity**:
    -   Performs a "soft delete" by updating items with a `deleted_at` timestamp.
    -   Does not physically remove data from the database (for compliance/audit).

### Frontend (`src/pages/Settings.jsx`)
-   **Component**: `Settings.jsx` renders the "Login History" card.
-   **Service**: `src/services/account.js` handles API calls.
-   **Normalization**: The frontend normalizes the raw API response (handling various legacy field names like `ua` vs `user_agent`) via `normalizeActivityItem()`.

## 5. Session Control
In addition to history, the system tracks **Active Sessions** (`user_sessions` table).

-   **Revoke Others**: The "Sign out other sessions" button calls `POST /api/users/me/sessions/revoke-others`.
-   **Implementation**: This updates the `revoked_at` timestamp in the database for all sessions except the current one (identified by the JWT `sid` claim).

## 6. Security Best Practices
1.  **Fail-Closed**: If the session cannot be written to the DB (e.g., DB down), the login is rejected to prevent unmonitored access.
2.  **Rate Limiting**: All sensitive endpoints (`/login`, `/me/activity`) are rate-limited to prevent enumeration attacks.
3.  **Encrypted Response**: The API response for activity data is JWE-encrypted to prevent interception by intermediaries.

## 7. Recommendations for Implementation

### A. Data Retention Policy
*   **Current Limit**: 50 items (FIFO).
*   **Recommendation**: For compliance (SOC2/ISO 27001), implement a **Time-Based Retention** (e.g., 90 days) alongside the count limit. Archive older logs to cold storage (S3/Blob) instead of deleting them.

### B. Enterprise Integration (SIEM)
*   **Log Forwarding**: Forward all `auth_event` logs to a centralized SIEM (Splunk, Datadog, Elastic) for correlation.
*   **Format**: Use structured JSON logging (`{"event": "login_failed", "user": "u1", "ip": "1.2.3.4", "reason": "bad_password"}`).

### C. Advanced Detection
*   **Impossible Travel**: Flag logins from two different countries within a short timeframe (e.g., US to SG in 1 hour).
*   **New Device Fingerprinting**: Use a more robust fingerprint (Canvas/AudioContext) combined with IP to detect truly new devices, rather than just User-Agent changes.

### D. User Notifications
*   **Proactive Alerts**: Ensure the "New Device Sign-in" email notification is enabled by default. This is the single most effective way for users to self-police their account security.

