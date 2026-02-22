# Google OAuth Integration Documentation

**[DOKUMENTASI INI TELAH DIPINDAHKAN KE FOLDER /docs/GOOGLE_OAUTH.md]**

## Overview

This backend now supports Google OAuth for user registration and login, restricted to users with the same organization domain.

## Environment Configuration

Ensure the following variables are set in your `.env` file:

```
DATABASE_URL=postgresql+asyncpg://ctI_user:secret@localhost:5432/cti_db
GOOGLE_CLIENT_ID=<YOUR_GOOGLE_CLIENT_ID>
GOOGLE_CLIENT_SECRET=<YOUR_GOOGLE_CLIENT_SECRET>
GOOGLE_REDIRECT_URI=<YOUR_GOOGLE_REDIRECT_URI>
```

## Database Schema

Ensure the following columns exist in the `users` table:

- `google_sub` (VARCHAR)
- `provider` (VARCHAR, default 'local')
- `updated_at`, `last_login_at`, `deleted_at`, `failed_login_attempts` (TIMESTAMPTZ/INTEGER)

## Registration & Login Flow

- Only users with the same organization domain (e.g., `@yourcompany.com`) can register/login via Google.
- On first login, a new user is created if not found, with `provider='google'` and `is_active=True`.
- Existing users with matching email can login via Google.
- JWT token is returned for successful login.

## API Endpoints

- `POST /api/auth/google` — Login/Register with Google OAuth
  - Request body: `{ "id_token": "..." }` or `{ "credential": "..." }`
  - Response: `{ "access_token": "...", "token_type": "bearer" }`

## Frontend Integration

- Use Google Identity Services to obtain `id_token` or `credential`.
- Send token to backend endpoint `/api/auth/google`.
- Handle JWT response for session management.

## Notes

- Only organization domain emails are accepted for Google OAuth registration/login.
- All other domains will be rejected.
- Make sure Google Cloud Console OAuth client is configured for your frontend origin (e.g., `http://localhost:3000`).

## Troubleshooting

- If endpoint `/api/auth/google` is not available, ensure all dependencies are installed and backend is restarted.
- Check database schema for required columns.
- Review backend logs for import or database errors.

---

_Last updated: 2025-10-03_
