# CTIAPP Backend Documentation

**[DOKUMENTASI INI TELAH DIPINDAHKAN KE FOLDER /docs/BACKEND_DOCUMENTATION.md]**

## Table of Contents

1. Overview
2. Architecture & Technology Stack
3. Project Structure
4. Configuration & Environment
5. Database & Migration
6. API Endpoints & Routing
7. Authentication, Authorization & RBAC
8. Notification System
9. Threat Intelligence Integrations
10. Utilities & Helpers
11. Workflow & Data Flow
12. Security Considerations
13. Development & Deployment
    This documentation not only describes the architecture and workflow, but also provides code snippets from key files to help you understand how each part works in practice.

## 15. Partner OpenAPI (Secure Machine-to-Machine)

Dokumen detail Partner API tersedia di `docs/backend/PARTNER_API.md`.
Runbook operasional praktis tersedia di `docs/backend/PARTNER_API_RUNBOOK.md`.

Backend sekarang menyediakan endpoint khusus integrasi partner di prefix `/api/partner` dengan pola OAuth2 `client_credentials`.

### 15.1 Security Model

- Token endpoint: `POST /api/partner/oauth/token`
- Grant type yang diterima: `client_credentials` saja
- Access token bertipe `partner_access` (bukan token user biasa)
- Scope granular: `cve:read`, `asset:read`, `report:read`
- Isolasi tenant untuk assets/reports via claim `tenant_ids` + header `X-Tenant-ID`
- Rate limiting aktif pada token endpoint dan endpoint data
- Audit access dicatat via structured app logs

### 15.2 Environment Variables

Tambahkan di `.env` backend:

```env
PARTNER_API_ENABLED=true
PARTNER_API_TOKEN_EXPIRE_MINUTES=10
PARTNER_API_ADMIN_ONLY=true
PARTNER_API_CLIENTS_JSON=[{"client_id":"team-alpha","client_secret_sha256":"<sha256-hex>","scopes":["cve:read","asset:read","report:read"],"tenant_ids":[12],"active":true}]
```

Catatan keamanan:

- Disarankan gunakan `client_secret_sha256` (bukan plaintext) pada config.
- Jika `tenant_ids` berisi lebih dari satu tenant, caller wajib kirim `X-Tenant-ID`.
- Jika `tenant_ids` kosong, akses `assets/reports` akan ditolak (fail-closed).
- Jika `PARTNER_API_ADMIN_ONLY=true`, endpoint partner hanya bisa diakses admin user.

### 15.3 Endpoints

- `GET /api/partner/cves` (scope: `cve:read`)
- `GET /api/partner/assets` (scope: `asset:read`, tenant-aware)
- `GET /api/partner/reports` (scope: `report:read`, tenant-aware)

Semua endpoint partner bersifat read-only.

### 15.4 Example Flow

1. Ambil token:

```bash
curl -X POST "http://localhost:8000/api/partner/oauth/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials" \
  -d "client_id=team-alpha" \
  -d "client_secret=<your-secret>" \
  -d "scope=cve:read asset:read report:read"
```

2. Panggil data assets tenant:

```bash
curl "http://localhost:8000/api/partner/assets?limit=100" \
  -H "Authorization: Bearer <access_token>" \
  -H "X-Tenant-ID: 12"
```

### 15.5 Generate Partner Credential (Recommended)

Gunakan helper script agar pembuatan secret + hash konsisten:

```bash
python backend/scripts/generate_partner_client.py \
  --client-id team-alpha \
  --scopes "cve:read asset:read report:read" \
  --tenant-ids "12"
```

Output script berisi:

- `client_secret` (simpan di vault/secret manager)
- `client_secret_sha256`
- Snippet `PARTNER_API_CLIENTS_JSON` siap tempel ke `.env`

Untuk multi-tenant partner:

```bash
python backend/scripts/generate_partner_client.py \
  --client-id team-beta \
  --tenant-ids "12,16" \
  --scopes "asset:read report:read"
```

Catatan operasional:

- Setelah update `.env`, restart backend service.
- Jangan commit `client_secret` plaintext ke repository.
- Rotasi credential berkala (misal per 90 hari) dan segera revoke jika terindikasi bocor.

### 15.6 Monitoring Tim Partner yang Aktif

Endpoint monitoring (admin-only):

- `GET /api/partner/admin/active-teams?active_within_minutes=60`
  - Menampilkan semua partner terkonfigurasi, status aktif saat ini, jumlah request pada window, dan `last_seen_at`.
- `GET /api/partner/admin/usage?since_hours=24&client_id=team-alpha`
  - Menampilkan histori akses partner (endpoint, tenant, jumlah data, timestamp).

Contoh:

```bash
curl "http://localhost:8000/api/partner/admin/active-teams?active_within_minutes=60" \
  -H "Authorization: Bearer <admin_access_token>"
```

```bash
curl "http://localhost:8000/api/partner/admin/usage?since_hours=24&client_id=team-alpha" \
  -H "Authorization: Bearer <admin_access_token>"
```

### 15.7 Menambahkan Tim Baru

Langkah aman onboarding tim baru:

1. Generate credential:

```bash
python backend/scripts/generate_partner_client.py \
  --client-id team-gamma \
  --tenant-ids "12" \
  --scopes "asset:read report:read"
```

2. Ambil output JSON dari script, lalu gabungkan ke array `PARTNER_API_CLIENTS_JSON` yang sudah ada di `.env`.
3. Restart backend.
4. Kirim ke tim partner hanya `client_id` + `client_secret` melalui channel aman (vault/secret manager).
5. Verifikasi akses dari endpoint monitoring pada section 15.6.

Jika ingin revoke tim:

- Set `"active": false` pada client terkait di `PARTNER_API_CLIENTS_JSON`.
- Restart backend untuk apply perubahan.

### 15.8 UI Page (Partner API Manager)

Untuk memudahkan operasional, tersedia halaman admin di frontend:

- Path: `/partner-api`
- Menu: **Settings → Partner API**

Fitur pada halaman:

- Monitor tim aktif (`active teams`) dan histori usage.
- Lihat daftar client yang terkonfigurasi.
- Generate preview onboarding tim baru (secret + hash + JSON next) tanpa menyusun JSON manual.
- Generate preview revoke (set `active=false`) untuk client tertentu.

Helper endpoint yang dipakai UI (admin-only):

- `GET /api/partner/admin/clients`
- `POST /api/partner/admin/clients/preview-add`
- `POST /api/partner/admin/clients/preview-revoke`

Catatan:

- Endpoint preview **tidak** menulis `.env` otomatis; hasilnya berupa JSON next siap copy.
- Setelah menempel `PARTNER_API_CLIENTS_JSON` baru ke environment, restart backend.

---

## 2. Architecture & Technology Stack

- **Language:** Python 3.11
- **Framework:** FastAPI (async)
- **ORM:** SQLAlchemy (async)
- **Migration:** Alembic
- **Database:** PostgreSQL
- **Auth:** JWT, Google OAuth, 2FA/TOTP, RBAC
- **Notification:** Telegram, WhatsApp, Google Sheets
- **Threat Intel:** VirusTotal, AbuseIPDB, VPNAPI, Opentip, Filescan, etc.
- **Testing & Quality:** SonarQube, coverage, linting (ESLint for frontend)
- **DevOps:** Docker Compose for dependencies, manual/CI integration ready

---

## 3. Project Structure

```
backend/
  main.py                # FastAPI entrypoint, router registration
  database.py            # DB connection, session factory
  config.py              # Env-based config
  app/
    routes/              # All API endpoints (auth, asset, cve, leaks, report, etc)
    models/              # SQLAlchemy models
    schemas/             # Pydantic schemas
    services/            # Business logic (RBAC, notify, mailer, etc)
    utils/               # Helpers (security, totp, etc)
    providers/           # External integrations (VirusTotal, AbuseIPDB, etc)
    core/                # Config, security helpers
    scripts/             # ETL, util scripts
    analyzers/           # Static file analysis
    notifications.py     # Notification logic
    notifications_api.py # Notification API
    ...
  alembic/               # DB migration scripts
  requirements.txt       # Python dependencies
  .env                   # Environment variables
```

---

## 4. Configuration & Environment

- All secrets, API keys, and config are loaded from `.env`.
- Key settings: `DATABASE_URL`, `SECRET_KEY`, `GOOGLE_CLIENT_ID`, `TELEGRAM_BOT_TOKEN`, etc.
- CORS, JWT, OAuth, and notification settings are all env-driven.

---

## 5. Database & Migration

- **ORM:** SQLAlchemy async, models in `app/models/`.
- **Migration:** Alembic, scripts in `alembic/versions/`.
- **Schema:**
  - Users, Assets, CVEs, AssetCVE, CVEData, etc.
  - RBAC: roles, permissions, user_roles, role_permissions.
- **Workflow:**
  - `alembic upgrade head` to apply migrations
  - `alembic revision --autogenerate -m "desc"` to create new migration

---

## 6. API Endpoints & Routing

- All endpoints are modular, grouped by resource in `app/routes/`.
- **Auth:** `/auth/*`, `/auth/mfa/*`, `/auth/google`, `/auth/register`
- **Assets:** `/assets/*` (CRUD, search, relate to CVE)
- **CVEs:** `/cves/*` (query, filter, trend, enrich)
- **Leaks:** `/leaks/*` (upload, list, analyze)
- **Reports:** `/reports/*` (CRUD, filter, notification)
- **Users:** `/users/*` (list, create, update, bulk, reset password/TOTP)
- **Intel:** `/intel/*` (threat intelligence enrichment)
- **Suggest, Tasks, Notification:** `/suggest/*`, `/tasks/*`, `/notifications/*`
- **ETL/Enrich:** `/cve/enrich/*`, `/fetch_nvd`, `/threat_feed`

---

## 7. Authentication, Authorization & RBAC

- **JWT:** All user endpoints require JWT Bearer token.
- **Google OAuth:** `/auth/google` endpoint, server-side verification, only allowed domains.
- **MFA/TOTP:** 2FA via TOTP, endpoints for enroll, verify, reset.
- **RBAC:**
  - Roles: Viewer, Analyst, Admin (plus custom roles possible)
  - Permissions: asset.read, cve.read, report.read, user.write, etc.
  - Mapping slug sinkron DB/FE, fallback mapping if DB incomplete.
  - All access validated by context, no fallback/bypass.
  - Superuser always bypasses permission check.
- **Dependency:**
  - `dep_current_user` for JWT validation
  - `require_perm("permission.slug")` for permission check

---

## 8. Notification System

- **Types:** Vulnerability, patch, KEV alerts, user actions, etc.
- **Channels:** Telegram, WhatsApp, Google Sheets
- **Config:** All API keys in `.env`
- **Logic:**
  - Build message (format for each channel)
  - Dedupe notification (hash key)
  - Send via async HTTP (httpx)
  - Triggered on asset/CVE/report events

---

## 9. Threat Intelligence Integrations

- **Providers:**
  - VirusTotal: IP/domain/url/hash lookup, normalized verdict/score
  - AbuseIPDB: IP reputation, normalized verdict/score
  - VPNAPI: VPN/proxy/tor/hosting detection, multi-key support
  - Others: Opentip, Filescan, etc.
- **Async:** All lookups use httpx AsyncClient
- **Normalization:** All results mapped to standard verdict/score for easy use

---

## 10. Utilities & Helpers

- **Security:** Password hash/verify (bcrypt), JWT encode/decode, token reset/activation
- **TOTP:** Generate/encrypt/decrypt secret, provisioning URI, QR code for onboarding
- **Normalizer:** Severity/action normalization, indicator extraction
- **RBAC:** Role/permission resolution, fallback mapping
- **Mailer:** Async SMTP email sender
- **Analyzer:** Static file analysis (string extraction, file type, PE/ELF/PDF detection)
- **ETL:** Script for NVD CVE import, batch insert/update

---

## 11. Workflow & Data Flow

- **User Auth:**
  1. Login (password/Google OAuth)
  2. JWT issued (access/refresh)
  3. RBAC fetched, context set
  4. All access checked by context/permission
  5. MFA enforced if enabled
- **Asset/CVE/Leak/Report:**
  1. CRUD via REST API
  2. Data validated by Pydantic schema
  3. DB session via async dependency
  4. Notification triggered on key events
- **Threat Intel:**
  1. Lookup via provider (async)
  2. Result normalized, returned to user or used in enrichment
- **ETL:**
  1. Script fetches CVE from NVD
  2. Data parsed, normalized, batch inserted/updated

---

## 12. Security Considerations

- All secrets/API keys in `.env`, never committed
- Passwords hashed with bcrypt
- JWT with issuer/audience/type claims
- TOTP secret encrypted with Fernet
- CORS strict, only allowed origins
- Superuser bypass, no fallback/bypass for RBAC
- All external API calls use HTTPS
- Notification deduplication to prevent spam

---

## 13. Development & Deployment

- **Dev:**
  - `uvicorn main:app --reload` for backend
  - `alembic upgrade head` for DB migration
  - `.env` required for all secrets/config
- **Testing:**
  - SonarQube for code quality/coverage
  - Linting via ESLint (frontend)
- **Deployment:**
  - Docker Compose for dependencies (Postgres, Elasticsearch, SonarQube)
  - No Dockerfile for app (manual or CI/CD integration possible)

---

## 14. Appendix: File-by-File Analysis

### Entry Points & Config

#### `main.py`: FastAPI Entrypoint, Router Registration, CORS, Env Load

This is the main entry for the backend. It loads environment variables, sets up CORS, and registers all routers for the API:

```python
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routes.auth import router as auth_router
# ...
load_dotenv()
app = FastAPI()
app.add_middleware(CORSMiddleware, ...)
app.include_router(auth_router)
# ...
```

#### `database.py`: DB Connection, Async Session Factory

Handles the async database engine and session creation:

```python
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker
engine = create_async_engine(DATABASE_URL, echo=True)
AsyncSessionLocal = sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)
```

#### `config.py`: All Config/Env Parsing

Centralizes configuration loading from `.env` and environment variables.

---

### Core Modules

- `routes/`: All API endpoints, modular per resource (see below for examples)
- `models/`: SQLAlchemy models (e.g., `CVEData`, see below)
- `schemas/`: Pydantic schemas for validation/response
- `services/`: Business logic (RBAC, notify, mailer, etc)
- `utils/`: Security, TOTP, etc
- `providers/`: External threat intel integrations
- `core/`: Config, security helpers
- `scripts/`: ETL, util scripts
- `analyzers/`: Static file analysis

---

### Notable Service/Helper Details (with Code Snippets)

#### `services/rbac.py`: Role/Permission Resolution, Fallback Mapping

Resolves user roles and permissions, with fallback mapping if DB is incomplete:

```python
FALLBACK_PERM_MAP = {
  1: "user.read",
  2: "user.write",
  # ...
}
@dataclass
class UserRBAC:
  user_id: int
  role: Optional[str]
  permissions: List[str]
```

#### `services/notify.py`: Build/Send Notification, Dedupe, Async HTTP

Builds formatted messages and sends notifications via Telegram/WhatsApp:

```python
def build_message_text(d: Dict[str, Any], for_telegram: bool = False) -> str:
  # ...
  if for_telegram:
    msg = "<b>SOC MONITORING - ALERT</b>\n\n"
  else:
    msg = "*SOC MONITORING - ALERT*\n\n"
  # ...
```

#### `utils/security.py`: Password Hash/Verify, OAuth2 Dependency

Handles password hashing and verification:

```python
from passlib.context import CryptContext
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
def hash_password(plain_password: str) -> str:
  return pwd_context.hash(plain_password)
```

#### `utils/totp.py`: TOTP Secret Generation, Encryption, QR Code

Manages TOTP secrets for MFA, including encryption and QR code generation:

```python
from cryptography.fernet import Fernet
fernet = Fernet(FERNET_KEY)
def encrypt_secret(secret: str) -> str:
  return fernet.encrypt(secret.encode()).decode()
def decrypt_secret(secret_enc: str) -> str:
  return fernet.decrypt(secret_enc.encode()).decode()
```

#### `analyzers/static.py`: File Type Detection, String Extraction

Extracts printable strings and detects file types (PE, ELF, PDF):

```python
def _extract_strings(data: bytes, limit: int = 300, maxlen: int = 200) -> List[str]:
  # ...
  for m in PRINTABLE_RE.finditer(data):
    s = m.group()[:maxlen]
    # ...
```

#### `scripts/etl_nvd.py`: ETL for NVD CVE Import

Fetches and parses CVE data from NVD, then batch inserts/updates to DB:

```python
def pick_severity_and_cvss(cve):
  metrics = cve.get("metrics") or {}
  for key in ("cvssMetricV31","cvssMetricV30","cvssMetricV2"):
    if key in metrics and metrics[key]:
      m = metrics[key][0]
      # ...
```

#### `providers/virustotal.py`: Async Threat Intel Lookups

Looks up IP/domain/hash verdicts from VirusTotal and normalizes the result:

```python
async def vt_lookup(value: str, typ: str, api_key: str, client: Optional[httpx.AsyncClient] = None, timeout: Optional[httpx.Timeout] = None) -> Dict[str, Any]:
  # ...
  r = await client.get(url, headers=headers, timeout=timeout)
  # ...
  return {
    "provider": "virustotal",
    "ok": ok,
    "score": score,
    "verdict": verdict,
    # ...
  }
```

#### `models/cve_data.py`: SQLAlchemy Model Example

Defines the structure for CVE data in the database:

```python
class CVEData(Base):
  __tablename__ = "cve_data"
  id: Mapped[str] = mapped_column(String, primary_key=True)
  published_date: Mapped[DateTime] = mapped_column(DateTime, nullable=False)
  # ...
```

---

### Example Route: `routes/asset_routes.py`

Handles CRUD for assets, including flexible schema imports and model fallbacks:

```python
from fastapi import APIRouter, Depends
router = APIRouter(prefix="/assets", tags=["assets"])
@router.post("/")
async def create_asset(...):
  # ...
```

### Example Route: `routes/auth.py`

Handles authentication, JWT issuance, and RBAC permission loading:

```python
from fastapi import APIRouter, Depends
router = APIRouter(prefix="/auth", tags=["auth"])
@router.post("/login")
async def login(...):
  # ...
```

---

### All Other Files

All other files (routes, models, schemas, etc) follow the same modular, async, and security-oriented design, with clear separation of concerns and robust error handling. If you need a code example for a specific file, please refer to the codebase or request it directly.

---

**This documentation is generated based on a full scan and analysis of the CTIAPP backend project as of October 2025. For further details, see the codebase or request specific file/function explanations.**

### ENV Variables Table

| Variable                    | Description                            | Example Value                                              |
| --------------------------- | -------------------------------------- | ---------------------------------------------------------- |
| DATABASE_URL                | PostgreSQL connection string           | postgresql+asyncpg://cti_user:secret@localhost:5432/cti_db |
| ES_URL                      | Elasticsearch URL                      | http://localhost:9200                                      |
| SECRET_KEY                  | JWT secret key                         | your-very-secret-key                                       |
| ALGORITHM                   | JWT algorithm                          | HS256                                                      |
| ACCESS_TOKEN_EXPIRE_MINUTES | JWT access token lifetime (minutes)    | 30                                                         |
| REFRESH_TOKEN_EXPIRE_DAYS   | JWT refresh token lifetime (days)      | 7                                                          |
| RESET_TOKEN_TTL_MINUTES     | Password reset token TTL (minutes)     | 30                                                         |
| MFA_TOKEN_TTL_SECONDS       | MFA temp token TTL (seconds)           | 300                                                        |
| JWT_ISSUER                  | JWT issuer claim                       | cti-app                                                    |
| JWT_AUDIENCE                | JWT audience claim                     | cti-frontend                                               |
| CORS_ORIGINS                | Allowed CORS origins (comma separated) | http://localhost:3000                                      |
| GOOGLE_CLIENT_ID            | Google OAuth client ID                 | ...apps.googleusercontent.com                              |
| GOOGLE_REDIRECT_URI         | Google OAuth redirect URI              | http://localhost:8000/auth/google/callback                 |
| VT_API_KEYS                 | VirusTotal API keys (comma separated)  | ...                                                        |
| ABUSEIPDB_API_KEY           | AbuseIPDB API key                      | ...                                                        |
| VPNAPI_KEYS                 | VPNAPI keys (comma separated)          | ...                                                        |
| CRIMINALIP_API_KEY          | CriminalIP API key                     | ...                                                        |
| OPENTIP_API_KEY             | Opentip API key                        | ...                                                        |
| FILESCAN_API_KEY            | Filescan API key                       | ...                                                        |
| URLSCAN_API_KEY             | URLScan API key                        | ...                                                        |
| ENABLE_LOCAL_PORT_SCAN      | Enable local port scan (true/false)    | true                                                       |
| TELEGRAM_BOT_TOKEN          | Telegram bot token                     | ...                                                        |
| TELEGRAM_CHAT_ID            | Telegram chat ID                       | ...                                                        |
| WA_API_URL                  | WhatsApp API URL                       | http://...                                                 |
| WA_API_KEY                  | WhatsApp API key                       | ...                                                        |
| WA_GROUP_ID                 | WhatsApp group ID                      | ...                                                        |
| SHEET_ID                    | Google Sheets ID                       | ...                                                        |
| SHEET_NAME                  | Google Sheets name                     | RAW                                                        |
| TOTP_ISSUER                 | TOTP issuer name                       | CTI App                                                    |
| FERNET_KEY                  | Fernet encryption key for TOTP secrets | ...                                                        |

---

## Example API Request/Response

### Login (POST /auth/login)

**Request:**

```json
{
  "username": "admin",
  "password": "yourpassword"
}
```

**Response:**

```json
{
  "access_token": "...",
  "refresh_token": "...",
  "token_type": "bearer"
}
```

### Create Asset (POST /assets/)

**Request:**

```json
{
  "name": "Web Server",
  "vendor": "Ubuntu",
  "version": "20.04",
  "environment": "Prod"
}
```

**Response:**

```json
{
  "id": 1,
  "name": "Web Server",
  "vendor": "Ubuntu",
  "version": "20.04",
  "environment": "Prod"
}
```

### Get CVE (GET /cves/{cve_id})

**Response:**

```json
{
  "id": "CVE-2023-1234",
  "description": "Buffer overflow in ...",
  "severity": "HIGH",
  "cvss_score": 8.8,
  "published_date": "2023-01-01T00:00:00Z"
}
```

---

## Local Setup & Migration Guide

1. **Clone repository & install dependencies:**

```bash
git clone <repo-url>
cd CTIAPP/backend
python -m venv venv
source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r requirements.txt
```

2. **Copy & edit `.env`:**

```bash
cp .env.example .env
# Edit .env sesuai kebutuhan
```

3. **Run database migration:**

```bash
alembic upgrade head
```

4. **Start backend server:**

```bash
uvicorn main:app --reload
```

5. **(Optional) Jalankan dependency via Docker Compose:**

```bash
docker-compose up -d
```

---

## Error Handling & Response Pattern

- Semua endpoint mengembalikan response JSON dengan pola konsisten.
- Jika terjadi error, response akan seperti berikut:

```json
{
  "detail": "Deskripsi error yang jelas."
}
```

- Kode status HTTP sesuai standar (200 OK, 201 Created, 400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found, 422 Validation Error, 500 Internal Server Error, dll).
- Validasi error (misal: field tidak valid) akan otomatis dijelaskan oleh FastAPI.
