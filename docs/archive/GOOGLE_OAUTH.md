# Google OAuth Integration Documentation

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
