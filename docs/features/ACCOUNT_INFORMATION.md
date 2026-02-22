# Account Information & Profile

**Status**: Stable
**Last Updated**: 2026-02-13

## 1. Executive Summary
The **Account Information** feature provides users with a comprehensive view of their identity, security status, and tenant association. It serves as the "Home" of the user's profile, handling data retrieval with strict privacy controls (PII protection) and transport security (JWE).

## 2. Architecture & Data Flow

```mermaid
classDiagram
    class UserProfile {
        +int id
        +string email
        +string name
        +string username
        +string country
        +boolean mfa_enabled
        +string provider
        +datetime last_login_at
        +string last_login_ip
        +string status
    }

    class API {
        +GET /api/users/me
        +PATCH /api/users/me
    }

    User -- API : Requests Profile
    API -- Database : Queries User Table
    API -- User : Returns Encrypted JWE(UserProfile)
```

-   **Data Source**: The `users` table is the single source of truth.
-   **Processing**:
    -   **Pseudonymization**: The `last_login_ip` is masked (e.g., `192.168.x.x`) before being sent to the client.
    -   **Encryption**: The entire JSON response is encrypted using JWE (JSON Web Encryption) to prevent intermediate proxies from scraping PII.
-   **Storage**: Core identity data is stored in PostgreSQL.

## 3. Technical Implementation

### Backend
*   **API Endpoints**:
    *   `GET /api/users/me` - Fetches the current user's profile.
    *   `PATCH /api/users/me` - Updates mutable fields (Name, Email).
*   **Key Files**:
    *   `app/routes/users_routes.py` (Endpoint logic).
    *   `app/models/user.py` (Database model).

### Security Filters
The backend explicitly filters out sensitive administrative fields to effectively prevent "Privilege Escalation planning" by malicious actors:
*   `is_superuser` (Removed)
*   `failed_login_attempts` (Removed)
*   `locked_until` (Removed)

### Frontend
*   **Components**: `Settings.jsx` (Account Tab).
*   **Service**: `src/services/account.js` (`getMe`, `patchSettings`).
*   **State**: The app bootstraps by calling `getMe()` to hydrate the global Auth Context.

## 4. Security Considerations
*   **JWE Encryption**: All PII (Personally Identifiable Information) is encrypted in transit using the server's public key (JWE), ensuring that even if SSL is terminated at a load balancer, the payload remains opaque.
*   **Input Validation**: The `PATCH` endpoint verifies that `email` and `username` changes do not conflict with existing records (Uniqueness Constraint).
*   **Least Privilege**: The endpoint only returns data *owned* by the requesting user.

## 5. Configuration & Deployment
*   **Env Vars**: None specific to this feature.
*   **Dependencies**: `python-jose` or `jwcrypto` for JWE handling.

## 6. Observability & Troubleshooting
*   **Logs**: Access logs will show `GET /api/users/me 200`.
*   **Common Issues**:
    *   `404 Not Found`: User was deleted or soft-deleted (`deleted_at` is not null) mid-session.
    *   `409 Conflict`: Attempting to change email to one that is already taken.

## 7. Future Roadmap / Recommendations
*   [ ] **Avatar Upload**: Add support for profile picture uploads (currently uses Gravatar/Google or placeholder).
*   [ ] **Email Verification**: Trigger a verification flow when the user changes their email address.
*   [ ] **Activity Log Link**: Direct link from "Last Login" timestamp to the full Login History page.
