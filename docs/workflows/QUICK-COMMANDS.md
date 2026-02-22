# Quick Commands for CTIAPP Deployment

# ======================================

# Useful commands for managing production deployment

## Worker Runtime Profiles (New)

Lihat runbook lengkap:

- `docs/workflows/WORKER-RUNTIME-PROFILES.md`

Command cepat:

```bash
./ops/run-prod-profile.sh api-only up
./ops/run-prod-profile.sh worker-cve-only restart
./ops/run-prod-profile.sh worker-all ps
```

## SSH to Production Server

```bash
./ssh-prod.sh
# or with command
./ssh-prod.sh "docker ps"
```

## Deploy to Production (Full Automated)

```bash
./remote-deploy.sh
# This will:
# 1. Check and commit local changes
# 2. Push to Git
# 3. SSH to prod server
# 4. Pull latest code
# 5. Rebuild and restart containers
# 6. Run health checks
```

## Manual Git Push

```bash
# Add all changes
git add .

# Commit with message
git commit -m "deployment: ready for production"

# Push to main branch
git push origin main
```

## Remote Commands via SSH

### View Logs

```bash
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml logs -f"
```

### Check Service Status

```bash
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml ps"
```

### Restart Services

```bash
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml restart"
```

### Rebuild and Deploy

```bash
./ssh-prod.sh "cd /opt/ctiapp && git pull && docker-compose -f docker-compose.prod.yml up -d --build"
```

### View Backend Logs

```bash
./ssh-prod.sh "docker logs ctiapp-backend -f"
```

### View Worker Logs

```bash
./ssh-prod.sh "docker logs ctiapp-worker -f"
```

### Execute Command in Backend Container

```bash
./ssh-prod.sh "docker exec -it ctiapp-backend bash"
```

## First Time Setup on Production

```bash
# SSH to production server
./ssh-prod.sh

# On production server:
# 1. Clone repository
git clone <your-repo-url> /opt/ctiapp
cd /opt/ctiapp

# 2. Configure environment
cp .env.production.example .env.production
nano .env.production  # Edit with actual credentials

# 3. Make scripts executable
chmod +x deploy.sh

# 4. Initial deployment
./deploy.sh deploy
```

## Backup Database from Local

```bash
./ssh-prod.sh "PGPASSWORD=your-password pg_dump -h 172.16.50.22 -U cti_user -F c -b -v -f /tmp/backup.dump cti_db"

# Download backup to local
scp root@172.16.50.21:/tmp/backup.dump ./backups/
```

## Quick Troubleshooting

### Check if services are running

```bash
./ssh-prod.sh "docker ps"
```

### View all logs

```bash
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml logs --tail=100"
```

### Restart specific service

```bash
./ssh-prod.sh "docker restart ctiapp-backend"
./ssh-prod.sh "docker restart ctiapp-frontend"
./ssh-prod.sh "docker restart ctiapp-worker"
```

### Check disk space

```bash
./ssh-prod.sh "df -h"
```

### Check memory usage

```bash
./ssh-prod.sh "free -h"
```

### Clean up Docker

```bash
./ssh-prod.sh "docker system prune -f"
```
