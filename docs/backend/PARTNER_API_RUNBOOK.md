# Partner API Runbook (Praktis)

Dokumen ini dibuat ringkas untuk operasional harian tim.

## Prasyarat

- Backend CTIAPP berjalan (`uvicorn main:app --reload` atau service production)
- Role **Admin** untuk akses halaman manajemen `/partner-api`
- Environment partner API sudah di-set

## Konfigurasi Minimal

Tambahkan di environment backend:

```env
PARTNER_API_ENABLED=true
PARTNER_API_TOKEN_EXPIRE_MINUTES=10
PARTNER_API_ADMIN_ONLY=true
PARTNER_API_CLIENTS_JSON=[{"client_id":"team-alpha","client_secret_sha256":"<sha256>","scopes":["asset:read","cve:read","report:read"],"tenant_ids":[12],"active":true}]
```

Catatan:

- `PARTNER_API_ADMIN_ONLY=true` => endpoint Partner API hanya bisa dipanggil user Admin.
- Jika ingin mode integrasi antar-aplikasi (non-admin user token), set `PARTNER_API_ADMIN_ONLY=false`.

## Akses UI (Admin Only)

- URL: `/partner-api`
- Menu: `Settings -> Partner API`

Fitur utama:

- Monitor tim aktif
- Lihat usage history
- Preview onboarding client baru
- Preview revoke client

## Workflow Cepat

### 1) Tambah tim baru

1. Buka `/partner-api`
2. Isi `client_id`, `tenant_ids`, scope
3. Klik **Generate Preview Onboarding**
4. Copy:
   - `client_secret` (kirim ke tim via vault/secret manager)
   - `PARTNER_API_CLIENTS_JSON (next)`
5. Update environment backend dengan JSON baru
6. Restart backend

### 2) Revoke tim

1. Buka `/partner-api`
2. Di tabel clients, klik **Preview Revoke**
3. Copy `PARTNER_API_CLIENTS_JSON (next)`
4. Update environment backend
5. Restart backend

## Endpoint Operasional

### Admin Monitoring

- `GET /api/partner/admin/active-teams?active_within_minutes=60`
- `GET /api/partner/admin/usage?since_hours=24&limit=200`
- `GET /api/partner/admin/usage?since_hours=24&client_id=team-alpha&limit=200`
- `GET /api/partner/admin/clients`

### Admin Preview Helper

- `POST /api/partner/admin/clients/preview-add`
- `POST /api/partner/admin/clients/preview-revoke`

## Troubleshooting Cepat

### 500 pada `/api/partner/admin/*`

- Cek log backend dan `error_id` dari response JSON.
- Pastikan service pakai kode terbaru (query monitoring sudah menggunakan `make_interval(...)`).

### 401 / 403

- Pastikan login sebagai admin.
- Jika `PARTNER_API_ADMIN_ONLY=true`, endpoint partner akan reject non-admin.

### Data tidak muncul di UI

- Klik **Refresh** di halaman `/partner-api`.
- Pastikan `PARTNER_API_ENABLED=true`.
- Pastikan `PARTNER_API_CLIENTS_JSON` valid JSON.

## Checklist Keamanan

- Simpan `client_secret` hanya di vault (jangan di git/chat).
- Rotasi secret berkala (90 hari).
- Scope seminimal mungkin (least privilege).
- Tenant dibatasi per client (`tenant_ids`).
