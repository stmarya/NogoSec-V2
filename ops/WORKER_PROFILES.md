# Worker Runtime Profiles

Dokumen runbook lengkap tersedia di:
`docs/workflows/WORKER-RUNTIME-PROFILES.md`

Runtime profiles let you switch background jobs without editing compose files.

## Available Profiles

- `api-only` → backend API only, worker jobs all OFF
- `worker-cve-only` → only CVE enrichment ON
- `worker-ransom-only` → only ransomware sync ON
- `worker-all` → all worker jobs ON

## Commands

```bash
# Apply profile and start/reconcile services
./ops/run-prod-profile.sh worker-all up

# Recreate services with a different profile
./ops/run-prod-profile.sh worker-cve-only restart

# Check status
./ops/run-prod-profile.sh worker-cve-only ps

# Follow logs
./ops/run-prod-profile.sh worker-cve-only logs
```

## Base Env File

Default base env file is `.env.production`.

Use custom base env file if needed:

```bash
BASE_ENV_FILE=.env ./ops/run-prod-profile.sh worker-all up
```

## Notes

- API process remains lightweight with `WORKER_EMBEDDED_IN_API=false`.
- Worker toggles are injected via profile env file into `docker-compose.prod.yml`.
