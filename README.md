# CTIAPP — Comprehensive Documentation

## 1. Overview

CTIAPP is a fullstack platform for asset inventory, vulnerability (CVE) monitoring, OSINT leak management, and secure user management. Built for security teams, it combines a FastAPI backend and a React frontend for robust, scalable, and secure operations.

---

## 2. Architecture & Structure

### Backend (`backend/`)

- FastAPI, SQLAlchemy, Alembic, PostgreSQL
- Modular REST API: assets, CVEs, leaks, notifications, users
- Alembic migrations for schema evolution
- RBAC, MFA, Google OAuth, bulk user actions

### Frontend (`cti-frontend/`)

- React, Tailwind, CRACO
- Dashboard, Asset, CVE, Leak, Notification, User Management
- Table components: pagination, sorting, filtering, accessibility
- Global error handling, skeleton loading, responsive design

---

## 3. Key Features

- Asset inventory: environment, criticality, CVE stats, actions
- OSINT leak monitoring: table, pagination, best practices
- Notification system: vulnerabilities, patch, KEV alerts
- CVE Updates Page: filter NEW/UPDATED, severity, date range, pagination, detail drawer
- User Management: add/edit/delete, activate/deactivate, reset password, reset 2FA/TOTP, resend invite, bulk actions
- Saved Views, slide-over settings, consistent UI/UX

---

## 4. Setup & Usage

### Backend

1. Install dependencies:

```bash
pip install -r backend/requirements.txt
```

2. Run migrations:

```bash
alembic upgrade head
```

3. Start server:

```bash
python -m uvicorn main:app --reload
```

### Frontend

1. Install dependencies:

```bash
cd cti-frontend
npm install
```

2. Start dev server:

```bash
npm start
```

3. Access at [https://platform.nogo.id](https://platform.nogo.id)

### Runtime Control: API vs Worker Profiles

Background jobs (CVE/Ransom/Outbox/OSINT) can be switched without editing compose files.

```bash
# API only (no background jobs)
./ops/run-prod-profile.sh api-only up

# Worker all jobs
./ops/run-prod-profile.sh worker-all restart

# Worker CVE only
./ops/run-prod-profile.sh worker-cve-only restart
```

Detail profiles: [ops/WORKER_PROFILES.md](ops/WORKER_PROFILES.md)

---

## 5. Role-Based Access Control (RBAC)

### Roles & Permissions

| Role    | Description | Permissions                                                |
| ------- | ----------- | ---------------------------------------------------------- |
| Viewer  | Read-only   | asset.read, cve.read, report.read                          |
| Analyst | Create/edit | All Viewer + asset.write, cve.write, report.write          |
| Admin   | Full access | All Analyst + user.read, user.write, role.read, role.write |

### RBAC Flow

1. Login → Save token → Fetch RBAC → Render menu/routes
2. Logout → Clear token → Refresh RBAC → Render as viewer
3. Google Login → POST `/api/auth/google` → Save token → Fetch RBAC

### RBAC Implementation

- Global context (`RBACContext.jsx`): atomic state, strict permission check
- No fallback/bypass: all access validated by context
- Token & RBAC refresh: atomic after login/logout

---

## 6. Authentication & MFA (TOTP)

### JWT Signing (RS256)

Backend sekarang mendukung (dan `.env` contoh mengarah ke) `ALGORITHM=RS256`.

Catatan:

- RS256 = tanda tangan (sign/verify), **bukan** enkripsi. Payload JWT tetap bisa di-decode Base64URL.
- Anda harus menyediakan keypair:
  - `JWT_PRIVATE_KEY` (PEM, untuk sign)
  - `JWT_PUBLIC_KEY` (PEM, untuk verify)
  - `JWT_KID` (opsional, disarankan untuk rotasi)

Generate keypair (tanpa OpenSSL):

```bash
python backend/scripts/generate_jwt_rs256_keys.py
```

Salin output `JWT_PRIVATE_KEY="..."` dan `JWT_PUBLIC_KEY="..."` ke `backend/.env`.

Penting: jangan commit `.env` atau keypair ke repo.

### .env Configuration (Backend)

```
TOTP_ISSUER=CTI App
FERNET_KEY=...
TOTP_DIGITS=6
TOTP_INTERVAL=30
TOTP_DRIFT_WINDOW=1
```

### MFA Flow

1. Enroll TOTP: `POST /mfa/enroll` → Scan QR/enter secret
2. Verify TOTP: `POST /mfa/verify` → Validate code
3. Reset MFA: `POST /users/{id}/reset-totp` or SQL update

---

## 7. Google OAuth Integration

### Setup

- Match client ID backend/frontend
- Whitelist frontend origin in Google Cloud Console
- Add redirect URI backend/frontend
- Endpoint: `POST /api/auth/google` (id_token/credential)

### .env Example

```
GOOGLE_CLIENT_ID=<YOUR_GOOGLE_CLIENT_ID>
GOOGLE_CLIENT_SECRET=<YOUR_GOOGLE_CLIENT_SECRET>
GOOGLE_REDIRECT_URI=<YOUR_GOOGLE_REDIRECT_URI>
```

---

## 8. User Management

### Features

- List/search/sort/paginate users
- Add/edit/delete, activate/deactivate
- Reset password, reset 2FA/TOTP, resend invite, bulk actions

### Backend Endpoints

- `GET /users` — List users (pagination, search, sort, filter)
- `GET /users/{id}` — Get user detail
- `POST /users` — Create user
- `PATCH /users/{id}` — Update user
- `DELETE /users/{id}` — Delete user
- `POST /users/{id}/reset-password` — Reset password
- `POST /users/{id}/reset-totp` — Reset 2FA/TOTP
- `POST /users/{id}/resend-invite` — Resend invite
- `POST /users/bulk` — Bulk actions

### Data Model

- id, email, full_name, role, provider, is_active, is_totp_enabled, last_login_at, created_at

---

## 9. Troubleshooting & Best Practices

- If login fails, check backend logs and API response
- Sync server/phone time for MFA
- Never commit `.env` to repo
- Use backup codes, store securely
- Whitelist frontend origin for Google OAuth
- All RBAC logic centralized in context, atomic fetch, strict permission check

---

## 10. Folder Reference

- `backend/app/`: Core backend logic, models, routes, services
- `cti-frontend/src/`: Main React app, context, components, pages

---

## 11. Contributing

- Follow code style and linting rules
- See inline code comments and module-level README for details

## 12. License

MIT

---

## 13. Maintainer & Contact

- Owner: kres-dev
- Team: CTIAPP Dev

---

For further details, see inline code comments and each module's README if available.

- Bulk actions (activate, deactivate, delete)

### Endpoint Backend (User Management)

Total **9 endpoint aktif** untuk UI:

#### CRUD & Query

- `GET /users` — List users (pagination, search, sort, filter)
- `GET /users/{id}` — Get user detail
- `POST /users` — Create user (auto-generate password jika kosong)
- `PATCH /users/{id}` — Update user
- `DELETE /users/{id}` — Delete user
- (Opsional) `POST /users/{id}/restore` — Restore user (soft delete)

#### 4 Endpoint Aksi Baru

1. `POST /users/{id}/reset-password` — Reset password user, generate password baru (FE bisa tampilkan notifikasi sukses)
2. `POST /users/{id}/reset-totp` — Reset 2FA/TOTP user, secret dihapus, user wajib re-enroll
3. `POST /users/{id}/resend-invite` — Kirim ulang email undangan/onboarding ke user
4. `POST /users/bulk` — Bulk action (activate, deactivate, delete) untuk banyak user sekaligus

#### Penjelasan Endpoint

- **GET /users**: Mendukung pagination, search (email/nama), sort, filter role/status. Response: `{ items: [...], total: n }`
- **GET /users/{id}**: Ambil detail user by ID.
- **POST /users**: Tambah user baru. Jika provider=password dan password kosong, backend auto-generate password.
- **PATCH /users/{id}**: Update data user (email, nama, role, status, dsb).
- **DELETE /users/{id}**: Hapus user (hard delete, atau soft delete jika ada kolom deleted_at).
- **POST /users/{id}/reset-password**: Reset password user, backend generate password baru (hash/simpan sesuai model). FE bisa tampilkan notifikasi sukses.
- **POST /users/{id}/reset-totp**: Reset 2FA/TOTP user, secret dihapus, user wajib re-enroll saat login berikutnya.
- **POST /users/{id}/resend-invite**: Kirim ulang email undangan/onboarding ke user. Jika SMTP aktif, email dikirim; jika tidak, response sukses.
- **POST /users/bulk**: Bulk action untuk activate, deactivate, atau delete banyak user sekaligus. Payload: `{ action: "activate"|"deactivate"|"delete", ids: [id1, id2, ...] }`
- **POST /users/{id}/restore**: (Opsional) Restore user yang di-soft delete.

### Frontend Features

- React + Tailwind, no external UI libs
- Tabel user: search, sort, filter, pagination
- Modal forms untuk add/edit
- Drawer untuk detail user
- Row actions: edit, reset password, reset 2FA, activate/deactivate, resend invite, delete
- Bulk select dan action button

### Data Model (User)

- id, email, full_name, role, provider, is_active, is_totp_enabled, last_login_at, created_at

### API Auth

- JWT Bearer token required untuk semua endpoint user management
- Token disimpan di localStorage/sessionStorage

## 6. MFA TOTP (Two-Factor Authentication)

### .env Configuration

Add these variables to `backend/.env`:

```
TOTP_ISSUER=CTI App
FERNET_KEY=...
TOTP_DIGITS=6
TOTP_INTERVAL=30
TOTP_DRIFT_WINDOW=1
```

### Setup & Validation

1. **Enable 2FA TOTP**
   - Login backend, get access token
   - Call `/mfa/enroll` to get QR code or secret base32
   - Scan QR or enter secret in Google Authenticator
2. **Validate Code**
   - Use backend Python snippet to verify code matches app
3. **Troubleshooting**
   - If code mismatch: re-enroll, sync server/phone time, adjust drift window
4. **Best Practice**
   - Never commit `.env` to repo
   - Use backup codes, store securely
   - Sync server/phone time regularly

### Test Flow

1. **Enroll TOTP**: `POST /mfa/enroll`
2. **Verify TOTP**: `POST /mfa/verify`
3. **Reset MFA User**: SQL update or endpoint

## 7. Google OAuth Integration

Refer to `backend/GOOGLE_OAUTH.md` for setup and troubleshooting.

### Checklist

- Match client ID backend/frontend
- Whitelist frontend origin in Google Cloud Console
- Add redirect URI backend/frontend
- Endpoint: `/api/auth/google` (POST id_token/credential)
- Check backend logs for errors

### .env

```
GOOGLE_CLIENT_ID=<YOUR_GOOGLE_CLIENT_ID>
GOOGLE_CLIENT_SECRET=<YOUR_GOOGLE_CLIENT_SECRET>
GOOGLE_REDIRECT_URI=<YOUR_GOOGLE_REDIRECT_URI>
```

## 8. Role-Based Access Control (RBAC)

### Roles & Permissions

- Viewer: read-only
- Analyst: create/edit
- Admin: full access, manage users/roles

### Test Accounts

| Role    | Username                 | Password  |
| ------- | ------------------------ | --------- |
| Viewer  | rbac.viewer@example.com  | Passw0rd! |
| Analyst | rbac.analyst@example.com | Passw0rd! |
| Admin   | rbac.admin@example.com   | Passw0rd! |

## 9. Troubleshooting

- If login fails, check backend logs and API response
- Check for import/dependency errors
- Sync server/phone time for MFA

## 10. Folder Reference

- `backend/app/`: Core backend logic, models, routes, services

## 11. Contributing

- Follow code style and linting rules

## 12. License

MIT

For further details, see inline code comments and each module's README if available.

- Pastikan FERNET_KEY sama dengan backend.
- Scan QR terbaru setiap enroll.
- Sinkronkan jam server dan HP.
- Jika kode tidak cocok, ulangi enroll dan scan QR.

4. **Reset MFA User**
   ```sql
   UPDATE users SET is_totp_enabled = false, totp_secret_enc = NULL, totp_confirmed_at = NULL, totp_backup_codes_hash = NULL WHERE email = 'rbac.analyst@example.com';
   ```

---

Fitur ini sudah teruji dan berjalan di branch `user-management`.

## 1. Overview

CTIAPP is a fullstack application for asset inventory, vulnerability (CVE) monitoring, and OSINT leak management. It consists of a FastAPI backend and a React frontend, designed for security teams to track assets, CVEs, notifications, and external leaks.

## 2. Structure

- **backend/**: FastAPI, SQLAlchemy, Alembic, PostgreSQL
  - Asset, CVE, notification, and leak data models
  - REST API endpoints for all domain objects
  - Database migrations (Alembic)
- **cti-frontend/**: React, Tailwind, CRACO
  - Dashboard, Asset Management, OSINT Leak, CVE, Notification pages
  - Table components with pagination, sorting, filtering, and accessibility
  - Global error handling, skeleton loading, and responsive design

## 3. Key Features

- Asset inventory with environment, criticality, CVE stats, and actions
- OSINT leak monitoring with table, pagination, and best practices
- Notification system for vulnerabilities, patch, and KEV alerts
- CVE tracking and patch management
- Saved Views for quick filter presets
- Slide-over Settings panel for all controls (Assets page)
- Consistent UI/UX, single source of truth for state

## 4. Usage

### Backend

- Install dependencies: `pip install -r backend/requirements.txt`
- Run migrations: `alembic upgrade head`
- Start server: `python -m uvicorn main:app --reload`

### Frontend

- Install dependencies: `npm install` in `cti-frontend/`
- Start dev server: `npm start`
- Access at `http://localhost:3000`

## 5. User Management

- User registration via frontend and backend API
- User authentication (login/logout, JWT)
- User status fields and management
- Dedicated user routes and registration logic

## 6. MFA TOTP (Two-Factor Authentication)

### Konfigurasi .env

Tambahkan variabel berikut ke file `backend/.env`:

```
TOTP_ISSUER=CTI App
FERNET_KEY=T205fb8hQ6dz1Jr5bbwOZS7YZkUGGSfqLMo2qDblHyo=
TOTP_DIGITS=6
TOTP_INTERVAL=30
TOTP_DRIFT_WINDOW=1
```

### Alur Pengujian MFA TOTP

1. **Enroll TOTP**
   - Endpoint: `POST /mfa/enroll`
   - Scan QR code ke aplikasi Authenticator (Google Authenticator, Authy, dsb).
   - Gunakan QR terbaru setiap kali enroll.
2. **Verifikasi Kode TOTP**
   - Endpoint: `POST /mfa/verify`
   - Login untuk access token:
     ```bash
     RESP=$(curl -s -X POST "https://platform.nogo.id/api/auth/login" \
       -H "Content-Type: application/x-www-form-urlencoded" \
       -d "username=rbac.analyst@example.com&password=Passw0rd!")
     ACCESS_TOKEN=$(echo "$RESP" | python -c "import sys, json; print(json.load(sys.stdin).get('access_token',''))")
     ```
   - Ambil kode 6 digit dari aplikasi Authenticator (harus sama dengan kode server).
   - Verifikasi:
     ```bash
     curl -s -X POST "https://platform.nogo.id/mfa/verify" \
       -H "Authorization: Bearer $ACCESS_TOKEN" \
       -H "Content-Type: application/json" \
       -d "{\"code\":\"509415\"}"
     ```
   - Response sukses:
     ```json
     {"enabled":true,"backup_codes":["U6INX-QST7J", ...]}
     ```
3. **Troubleshooting**
   - Pastikan FERNET_KEY sama dengan backend.
   - Scan QR terbaru setiap enroll.
   - Sinkronkan jam server dan HP.
   - Jika kode tidak cocok, ulangi enroll dan scan QR.
4. **Reset MFA User**
   ```sql
   UPDATE users SET is_totp_enabled = false, totp_secret_enc = NULL, totp_confirmed_at = NULL, totp_backup_codes_hash = NULL WHERE email = 'rbac.analyst@example.com';
   ```

---

Dokumentasi ini sudah diuji dan berhasil pada tanggal 8 Oktober 2025.

## 7. Google OAuth Integration

Refer to `backend/GOOGLE_OAUTH.md` for setup instructions and troubleshooting steps for Google OAuth login/register.

### Quick Checklist

- Pastikan client ID di backend dan frontend sama
- Whitelist frontend origin di Google Cloud Console
- Tambahkan redirect URI backend dan frontend
- Endpoint backend: `/api/auth/google` (POST id_token/credential)
- Cek log backend untuk error token/validasi

### Environment Variables (Google OAuth)

Tambahkan di `.env` backend:

```
GOOGLE_CLIENT_ID=<YOUR_GOOGLE_CLIENT_ID>
GOOGLE_CLIENT_SECRET=<YOUR_GOOGLE_CLIENT_SECRET>
GOOGLE_REDIRECT_URI=<YOUR_GOOGLE_REDIRECT_URI>
```

## 8. Role-Based Access Control (RBAC)

### Roles & Permissions

#### 1. Viewer

- Melihat asset, CVE, report
- Tidak bisa membuat/mengedit/menghapus data

#### 2. Analyst

- Semua hak Viewer
- Membuat/mengedit asset, CVE, report

#### 3. Admin

- Semua hak Analyst
- Menghapus asset
- Mengelola user dan role

### Akun Uji Coba

| Role    | Username                 | Password  |
| ------- | ------------------------ | --------- |
| Viewer  | rbac.viewer@example.com  | Passw0rd! |
| Analyst | rbac.analyst@example.com | Passw0rd! |
| Admin   | rbac.admin@example.com   | Passw0rd! |

## 9. Troubleshooting

- Jika login gagal, cek log backend dan response API
- Pastikan tidak ada error import/dependensi
- Sinkronkan jam server dan HP untuk MFA

## 10. Folder Reference

- `backend/app/`: Core backend logic, models, routes, services

## 11. Contributing

- Follow code style and linting rules

## 12. License

MIT

---

For further details, see inline code comments and each module's README if available.

CTIAPP is a fullstack application for asset inventory, vulnerability (CVE) monitoring, and OSINT leak management. It consists of a FastAPI backend and a React frontend, designed for security teams to track assets, CVEs, notifications, and external leaks.

## Structure

- **backend/**: FastAPI, SQLAlchemy, Alembic, PostgreSQL
  - Asset, CVE, notification, and leak data models
  - REST API endpoints for all domain objects
  - Database migrations (Alembic)
- **cti-frontend/**: React, Tailwind, CRACO
  - Dashboard, Asset Management, OSINT Leak, CVE, Notification pages
  - Table components with pagination, sorting, filtering, and accessibility
  - Global error handling, skeleton loading, and responsive design

## Key Features

- Asset inventory with environment, criticality, CVE stats, and actions
- OSINT leak monitoring with table, pagination, and best practices
- Notification system for vulnerabilities, patch, and KEV alerts
- CVE tracking and patch management
- Saved Views for quick filter presets
- Slide-over Settings panel for all controls (Assets page)
- Consistent UI/UX, single source of truth for state

## User Management (New Feature)

- User registration via frontend and backend API
- User authentication (login/logout, JWT)
- User status fields and management
- Dedicated user routes and registration logic

### Progress

- Branch `user-management` dibuat untuk pengembangan fitur user management
- Fungsi register sudah tersedia di frontend dan backend
- Semua perubahan sudah di-push ke branch tersebut

## Usage

1. **Backend**
   - Install dependencies: `pip install -r backend/requirements.txt`
   - Run migrations: `alembic upgrade head`
   - Start server: `python -m uvicorn main:app --reload`
2. **Frontend**
   - Install dependencies: `npm install` in `cti-frontend/`
   - Start dev server: `npm start`

- Access at `https://platform.nogo.id`

## Google OAuth Integration

Refer to `backend/GOOGLE_OAUTH.md` for setup instructions and troubleshooting steps for Google OAuth login/register.

### Quick Checklist

- Pastikan client ID di backend dan frontend sama
- Whitelist frontend origin di Google Cloud Console (Authorized JavaScript origins)
- Tambahkan redirect URI backend dan frontend di Google Cloud Console
- Endpoint backend: `/api/auth/google` (POST id_token/credential)
- Cek log backend untuk error token/validasi

### Router Reports

- Router utama: `app.include_router(reports_router)` untuk POST/DELETE
- Router GET-compat: `app.include_router(reports_get.router)` untuk GET

### Troubleshooting

- Jika login gagal, cek log backend dan response API
- Pastikan tidak ada error import/dependensi

---

- Register & login via Google hanya untuk email domain organisasi yang sama
- Kolom tambahan di tabel `users`: `google_sub`, `provider`, `updated_at`, `last_login_at`, `deleted_at`, `failed_login_attempts`
- Endpoint backend: `POST /api/auth/google` menerima `{ "id_token": "..." }` atau `{ "credential": "..." }`
- Hanya email domain organisasi yang diterima, lainnya akan ditolak
- Konfigurasi env:
  - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` di `.env`
- Frontend: gunakan Google Identity Services, kirim token ke backend
- Pastikan OAuth client di Google Cloud Console sudah mengizinkan origin frontend
- Troubleshooting: cek log backend, pastikan endpoint dan kolom database sudah benar

#### Environment Variables (Google OAuth)

Tambahkan di `.env` backend:

```
GOOGLE_CLIENT_ID=<YOUR_GOOGLE_CLIENT_ID>
GOOGLE_CLIENT_SECRET=<YOUR_GOOGLE_CLIENT_SECRET>
GOOGLE_REDIRECT_URI=<YOUR_GOOGLE_REDIRECT_URI>
```

Pastikan juga `DATABASE_URL` dan kolom database sudah sesuai.

## Development Best Practices

# Role-Based Access Control (RBAC)

Berikut adalah deskripsi masing-masing role beserta hak aksesnya:

## 1. Viewer

- **Deskripsi:** Pengguna dengan akses paling terbatas, hanya bisa melihat data.
- **Hak akses:**
  - Melihat daftar asset (`asset.read`)
  - Melihat detail asset
  - Melihat CVE (`cve.read`)
  - Melihat report (`report.read`)
  - Tidak bisa membuat, mengedit, atau menghapus data.

## 2. Analyst

- **Deskripsi:** Pengguna yang dapat melakukan analisis dan update data, tapi tidak memiliki hak administratif penuh.
- **Hak akses:**
  - Semua hak akses Viewer
  - Membuat asset baru (`asset.write`)
  - Mengedit asset
  - Melihat dan mengedit CVE
  - Melihat dan mengedit report

## 3. Admin

- **Deskripsi:** Pengguna dengan hak akses penuh, termasuk pengelolaan user dan role.
- **Hak akses:**
  - Semua hak akses Analyst
  - Menghapus asset
  - Mengelola user (`user.read`, `user.write`)
  - Mengelola role (`role.read`, `role.write`)
  - Hak akses penuh ke seluruh fitur aplikasi

### Akun Uji Coba

| Role    | Username                 | Password  |
| ------- | ------------------------ | --------- |
| Viewer  | rbac.viewer@example.com  | Passw0rd! |
| Analyst | rbac.analyst@example.com | Passw0rd! |
| Admin   | rbac.admin@example.com   | Passw0rd! |

Silakan gunakan akun di atas untuk menguji hak akses aplikasi.

## Folder Reference

- `backend/app/`: Core backend logic, models, routes, services

## Contributing

- Follow code style and linting rules

## License

MIT

---

For further details, see inline code comments and each module's README if available.
