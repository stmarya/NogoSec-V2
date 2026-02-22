# Worker Runtime Profiles (Operational Runbook)

Dokumen ini menjelaskan cara memisahkan proses API Backend dari proses background jobs (CVE, Ransomware, Outbox, OSINT), serta cara mengaktifkan/mematikan job secara aman sesuai kebutuhan operasional.

## 1. Tujuan

- Menjaga proses API (`backend`) tetap ringan dan responsif.
- Memindahkan workload berat ke container worker terpisah.
- Memberikan kontrol cepat ON/OFF job tanpa edit manual `docker-compose.prod.yml`.

## 2. Arsitektur Runtime

- **Backend API container**: melayani request user/API.
- **Worker container**: menjalankan scheduler/background task.
- **Redis**: queue/cache pendukung worker.

Secara default, mode yang direkomendasikan:

- `WORKER_EMBEDDED_IN_API=false` (API tidak menjalankan scheduler internal)

## 3. Profile yang Tersedia

Profile ada di folder `ops/profiles`:

- `api-only.env`
  - Semua worker OFF.
  - Cocok untuk maintenance/API-only.

- `worker-cve-only.env`
  - Hanya CVE enrichment ON.

- `worker-ransom-only.env`
  - Hanya ransomware sync ON.

- `worker-all.env`
  - Semua job ON (Outbox, CVE, Ransomware, OSINT).

## 4. Command Utama

Gunakan script:

```bash
./ops/run-prod-profile.sh <profile> [action]
```

Parameter:

- `profile`: `api-only | worker-cve-only | worker-ransom-only | worker-all`
- `action`: `up` (default) | `restart` | `down` | `ps` | `logs`

Contoh:

```bash
# Jalankan mode API saja
./ops/run-prod-profile.sh api-only up

# Pindah ke worker full
./ops/run-prod-profile.sh worker-all restart

# Cek status service
./ops/run-prod-profile.sh worker-all ps

# Pantau log service
./ops/run-prod-profile.sh worker-all logs
```

## 5. Skenario Operasional

### A. Incident / Backend overload

1. Alihkan ke mode ringan:

```bash
./ops/run-prod-profile.sh api-only restart
```

2. Verifikasi API:

```bash
curl http://localhost:8000/health
```

3. Aktifkan kembali worker bertahap (mis. CVE saja):

```bash
./ops/run-prod-profile.sh worker-cve-only restart
```

### B. Maintenance database

1. Matikan semua job background:

```bash
./ops/run-prod-profile.sh api-only up
```

2. Setelah maintenance, kembalikan profile normal:

```bash
./ops/run-prod-profile.sh worker-all restart
```

### C. Nightly batch CVE saja

```bash
./ops/run-prod-profile.sh worker-cve-only restart
```

## 6. Verifikasi Pasca-Perubahan

Checklist minimum:

- `docker-compose -f docker-compose.prod.yml ps` menunjukkan status sehat.
- `backend` endpoint health `200`.
- Log worker menampilkan hanya job yang diaktifkan profile.
- Tidak ada spike error API (401/5xx) akibat switching.

## 7. Rollback Cepat

Jika profile baru menyebabkan masalah:

```bash
./ops/run-prod-profile.sh worker-all restart
```

Atau kembali ke API-only untuk stabilisasi:

```bash
./ops/run-prod-profile.sh api-only restart
```

## 8. Security & Design Notes

- Terapkan prinsip **separation of concerns**: API dan worker dipisah proses.
- Terapkan **least privilege runtime**: aktifkan hanya job yang dibutuhkan.
- Hindari scheduler embedded di API untuk mengurangi blast radius saat beban tinggi.
- Semua perubahan profile harus terdokumentasi di changelog/ticket operasional.

## 9. Referensi File

- Script profile runner: `ops/run-prod-profile.sh`
- Profile env files: `ops/profiles/*.env`
- Compose production: `docker-compose.prod.yml`
- Entrypoint worker: `backend/worker_entrypoint.py`
- Boot behavior API: `backend/main.py`
