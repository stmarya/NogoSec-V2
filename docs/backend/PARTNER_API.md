# Partner API Guide

Dokumen ini adalah panduan operasional lengkap untuk integrasi Partner API (machine-to-machine) pada CTIAPP.

## 1. Tujuan

Partner API dipakai agar aplikasi/tim eksternal dapat membaca data:

- CVE
- Assets
- Reports

tanpa akses ke dashboard internal, dengan kontrol keamanan berbasis:

- OAuth2 `client_credentials`
- scope granular (`cve:read`, `asset:read`, `report:read`)
- tenant isolation (`tenant_ids` + `X-Tenant-ID`)
- audit usage (`partner.api.access` di `audit_events`)

## 2. Konfigurasi Environment

Tambahkan pada environment backend:

```env
PARTNER_API_ENABLED=true
PARTNER_API_TOKEN_EXPIRE_MINUTES=10
PARTNER_API_ADMIN_ONLY=true
PARTNER_API_CLIENTS_JSON=[{"client_id":"team-alpha","client_secret_sha256":"<sha256>","scopes":["asset:read","cve:read","report:read"],"tenant_ids":[12],"active":true}]
```

Catatan:

- `PARTNER_API_CLIENTS_JSON` berisi daftar client partner aktif.
- Simpan hanya hash secret (`client_secret_sha256`) di server config.
- Jangan simpan plaintext secret di repository.
- `PARTNER_API_ADMIN_ONLY=true` membatasi endpoint partner agar hanya bisa diakses admin user.
- Untuk mode integrasi app-to-app biasa, set `PARTNER_API_ADMIN_ONLY=false`.

Runbook praktis (langkah cepat harian) tersedia di `docs/backend/PARTNER_API_RUNBOOK.md`.

## 3. Endpoint Ringkas

### 3.1 Token

- `POST /api/partner/oauth/token`

Body form-data:

- `grant_type=client_credentials`
- `client_id=<id>`
- `client_secret=<secret>`
- `scope=<opsional>` (default: seluruh scope yang diizinkan untuk client)

### 3.2 Data Endpoint (Read-only)

- `GET /api/partner/cves`
- `GET /api/partner/assets`
- `GET /api/partner/reports`

Header wajib:

- `Authorization: Bearer <access_token>`

Header tenant (wajib untuk assets/reports jika partner punya lebih dari 1 tenant):

- `X-Tenant-ID: <tenant_id>`

## 4. Contoh Pemakaian

### 4.1 `curl` (Linux/macOS/Git Bash)

Ambil token:

```bash
curl -X POST "http://localhost:8000/api/partner/oauth/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=client_credentials" \
  -d "client_id=santo" \
  -d "client_secret=<SECRET>" \
  -d "scope=asset:read cve:read report:read"
```

Ambil assets:

```bash
curl "http://localhost:8000/api/partner/assets?limit=100" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "X-Tenant-ID: 12"
```

### 4.2 PowerShell (Windows)

Ambil token:

```powershell
$tokenResp = Invoke-RestMethod -Method Post -Uri "http://localhost:8000/api/partner/oauth/token" -ContentType "application/x-www-form-urlencoded" -Body "grant_type=client_credentials&client_id=santo&client_secret=<SECRET>&scope=asset:read cve:read report:read"
$accessToken = $tokenResp.access_token
```

Ambil reports:

```powershell
Invoke-RestMethod -Method Get -Uri "http://localhost:8000/api/partner/reports?limit=50" -Headers @{ Authorization = "Bearer $accessToken"; "X-Tenant-ID" = "12" }
```

## 5. Onboarding Tim Baru

### 5.1 Generate credential

Gunakan helper script:

```bash
python backend/scripts/generate_partner_client.py \
  --client-id team-gamma \
  --tenant-ids "12" \
  --scopes "asset:read report:read"
```

Output penting:

- `client_secret` → kirim ke partner via channel aman
- `client_secret_sha256` → disimpan di server config
- `PARTNER_API_CLIENTS_JSON='[...]'` → update environment backend

### 5.2 Aktivasi

1. Update `PARTNER_API_CLIENTS_JSON`.
2. Restart backend.
3. Uji token endpoint dengan credential baru.
4. Pastikan muncul di monitoring page `/partner-api`.

## 6. Revoke / Disable Tim

Set `active=false` untuk `client_id` terkait pada `PARTNER_API_CLIENTS_JSON`, lalu restart backend.

## 7. Monitoring Penggunaan

### 7.1 UI (Admin)

- Path: `/partner-api`
- Menu: `Settings -> Partner API`

Fitur:

- Tim aktif (`active teams`)
- Histori penggunaan (`usage history`)
- Daftar client terkonfigurasi
- Preview onboarding/revoke (menghasilkan JSON next tanpa auto-write `.env`)

### 7.2 API Monitoring (Admin-only)

- `GET /api/partner/admin/active-teams?active_within_minutes=60`
- `GET /api/partner/admin/usage?since_hours=24&limit=200`
- `GET /api/partner/admin/usage?since_hours=24&client_id=team-alpha&limit=200`
- `GET /api/partner/admin/clients`
- `POST /api/partner/admin/clients/preview-add`
- `POST /api/partner/admin/clients/preview-revoke`

## 8. Security Checklist

- Gunakan HTTPS di production.
- Rotasi secret partner berkala (misal 90 hari).
- Beri scope seperlunya (least privilege).
- Batasi tenant per partner (`tenant_ids`).
- Simpan secret di vault, bukan plaintext file/repo/chat.
- Setelah secret terekspos, segera rotate.

## 9. Troubleshooting

### 9.1 `403 invalid_scope`

Penyebab:

- scope diminta tidak termasuk scope yang dikonfigurasi untuk client.

Perbaikan:

- sesuaikan parameter `scope` saat minta token, atau update config client.

### 9.2 `400 Invalid request` pada assets/reports

Penyebab:

- partner memiliki lebih dari satu `tenant_ids` tetapi tidak mengirim `X-Tenant-ID`.

Perbaikan:

- kirim header `X-Tenant-ID` dengan tenant yang valid.

### 9.3 Browser menampilkan CORS error + status 500

Penyebab umum:

- backend error internal (bukan CORS murni). Browser sering menampilkan pesan CORS ketika response 500 gagal diproses normal.

Perbaikan:

- cek log backend dan `error_id` dari response JSON.
- pastikan backend berjalan dengan versi query terbaru (sudah gunakan `make_interval(...)` di endpoint monitoring).
