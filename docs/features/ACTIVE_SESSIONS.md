# Active Sessions Management

**Status**: Stable
**Last Updated**: 2026-02-18

## 1. Executive Summary

The **Active Sessions** feature allows users to inspect and manage devices that are currently logged into their account. This is a critical security control, enabling users to identify unauthorized access and remotely sign out compromised or forgotten sessions.

## 2. Architecture & Data Flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as Frontend (Settings)
    participant API as API (Auth Routes)
    participant DB as Database (Sessions)

    U->>FE: View Active Sessions
    FE->>API: GET /api/users/me/sessions
    API->>DB: Query active sessions (where revoked_at is NULL)
    DB-->>API: List of Sessions
    API-->>FE: JSON Response
    FE-->>U: Render Session List

    U->>FE: Click "Sign out other sessions"
    FE->>API: POST /revoke-others
    API->>DB: Update user_sessions SET revoked_at=NOW() WHERE id != current_sid
    API-->>FE: 200 OK
    FE-->>U: "Sessions Revoked" Toast
```

- **Data Source**: Session data is automatically created upon login and updated ("touched") on every authorized request.
- **Processing**: The backend calculates `current` status by comparing the request's Session ID (SID) with the database records.
- **Storage**: Sessions are stored in the `user_sessions` PostgreSQL table.

## 3. Technical Implementation

### Backend

- **API Endpoints**:
  - `GET /api/users/me/sessions` - List all valid sessions for the user.
  - `POST /api/users/me/sessions/revoke-others` - Revokes all sessions except the current one.
  - `DELETE /api/users/me/sessions/{session_id}` - Revoke one specific session (except current session).
  - `DELETE /api/auth/sessions/{session_id}` - Revokes a specific session (Admin/API use).
- **Key Files**:
  - `app/routes/auth_sessions.py` (API Controllers)
  - `app/services/sessions.py` (Raw SQL Queries)
  - `app/deps/session_guard.py` (Middleware Enforcement)

### Database Schema

The system uses a raw SQL approach for the `user_sessions` table for performance optimization.

```sql
TABLE user_sessions (
    session_id TEXT PRIMARY KEY, -- Matches JWT 'sid' claim
    user_id INTEGER REFERENCES users(id),
    user_agent TEXT,
    ip TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    revoked_at TIMESTAMP WITH TIME ZONE -- NULL = Active
);
```

### Frontend

- **Components**: `Settings.jsx` (displays the list + per-session revoke action).
- **Service**: `src/services/account.js` (`getSessions`, `revokeOtherSessions`, `revokeSession`).
- **Display Logic**:
  - **Current**: Identified if `session_id` matches the current browser's session.
  - **Revoked**: Identified if `revoked_at` is not null.
  - **Device Classification**: User-Agent is normalized into Browser + Device Type (`Desktop`, `Mobile`, `Tablet`, `Bot`, `Unknown`).

## 4. Security Considerations

- **Fail-Closed**: If the database is unreachable, the system denies access rather than failing open.
- **Session Binding**: Sessions are bound to the `user_id`. One user cannot revoke another user's sessions (except Admins).
- **Token Usage**: The standard JWT `sid` claim is used to map the stateless token to the stateful database record.
- **PII Protection**: IP addresses are pseudonymized (last octet masked) before being sent to the frontend.
- **No-Store Caching**: Sensitive identity/session endpoints (`/api/auth*`, `/api/sessions*`, `/api/users/me*`) return `Cache-Control: no-store`, `Pragma: no-cache`, and `Expires: 0` to reduce private data exposure via browser/proxy cache.

## 5. Configuration & Deployment

- **Env Vars**:
  - `ALLOW_JTI_AS_SESSION_ID` (Optional flag for legacy token compatibility).
  - `WORKER_ENABLE_SESSION_CLEANUP` (Default: true).
  - `SESSION_CLEANUP_EVERY_HOURS` (Default: 24).
  - `SESSION_RETENTION_DAYS` (Default: 30).
- **Dependencies**: Requires `sqlalchemy` for async execution.

## 6. Observability & Troubleshooting

- **Logs**: Search for `session_list`, `session_revoke`, or `logout_others` in the `auth_audit` logs.
- **Common Errors**:
  - `401 Unauthorized`: "Session revoked" - checks `revoked_at` column.
  - `401 Unauthorized`: "Invalid session" - session ID missing from DB.

## 7. Future Roadmap / Recommendations

- [x] **Individual Revocation UI**: "Revoke" button added next to each non-current active session in `Settings.jsx`.
- [ ] **Geo-Location**: Enhance `ip` field to store and display City/Country for easier identification.
- [x] **Device Classification**: Parse User-Agent more granularly to show Browser and Device Type in Active Sessions.
- [x] **Auto-Cleanup**: Background worker task implemented to delete revoked sessions older than retention window (default 30 days).

## 8. 2026-02 Logout Hardening Update

### Summary of Fix

During security re-validation, logout could return `401 Invalid token` in some cases, while refresh still succeeded. This allowed the browser to obtain a new access token after user-initiated logout.

Fixes implemented:

- Backend logout is now **idempotent** and still clears refresh-cookie even when access token is expired/invalid.
- Backend logout now falls back to refresh-cookie claims (`sub`/`sid`) to revoke session when possible.
- Frontend now has an **auth shutdown guard** to prevent refresh/retry loops during logout.
- Notification SSE reconnect/refresh path is stopped immediately when logout starts.

### Files Involved in This Change Set

- `backend/app/routes/auth_routes.py`
  - Added missing `decode_access_token` import.
  - Hardened `POST /api/auth/logout` (idempotent + fallback identity source + always clear refresh-cookie).
- `cti-frontend/src/services/api.js`
  - Added auth shutdown primitives (`AUTH_SHUTDOWN_EVENT`, `beginAuthShutdown`).
  - Blocked refresh-on-401 and auth header injection while shutdown is active.
- `cti-frontend/src/services/auth.js`
  - `logout()` now triggers `beginAuthShutdown("logout")` before calling API.
- `cti-frontend/src/services/notifications.js`
  - SSE stream now listens to auth shutdown event and stops refresh/reconnect timers on logout.

## 9. Professional Security QA Checklist (Active Sessions)

Use this checklist for regression testing after auth/session changes.

### A. Logout Integrity

- [ ] Login, then call logout from normal app flow.
- [ ] Verify `POST /api/auth/logout` returns `200` (not `401`) in browser network panel.
- [ ] Verify refresh cookie (`rt`) is removed after logout.
- [ ] Verify no successful `POST /api/auth/refresh` occurs after logout action.

### B. Session Revocation Enforcement

- [ ] After logout, open protected route/API (`/api/auth/rbac-me`) and confirm `401 Unauthorized`.
- [ ] Confirm revoked session cannot be resurrected by background polling/SSE reconnect.
- [ ] Confirm `GET /api/users/me/sessions` marks revoked sessions correctly.

### C. Multi-Session Security

- [ ] Login on device A and B with same user.
- [ ] Revoke device B from device A (`revoke session`), then verify device B receives `401` on next protected request.
- [ ] Test `revoke others` keeps only current SID active.

### D. Failure-Mode Behavior

- [ ] Simulate invalid/expired access token at logout; ensure logout still clears local auth + refresh cookie.
- [ ] Simulate invalid refresh cookie; ensure app does not auto-recover session unexpectedly.
- [ ] Verify fail-closed behavior: if session lookup fails, protected endpoints deny access.

### E. Observability

- [ ] Confirm audit logs contain `session_revoke`, `logout_others`, and `session_list` where expected.
- [ ] Confirm no sensitive token values are logged.
