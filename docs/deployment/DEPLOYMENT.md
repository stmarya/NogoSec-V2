# CTIAPP Production Deployment Guide

Panduan lengkap untuk deploy CTIAPP ke production server dengan arsitektur terpisah (Backend API, Frontend, Worker).

## Table of Contents

- [Architecture Overview](#architecture-overview)
- [Server Requirements](#server-requirements)
- [Pre-Deployment Checklist](#pre-deployment-checklist)
- [Installation Steps](#installation-steps)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Monitoring & Maintenance](#monitoring--maintenance)
- [Backup & Restore](#backup--restore)
- [Troubleshooting](#troubleshooting)

---

## Architecture Overview

CTIAPP production deployment menggunakan arsitektur terpisah:

```
┌─────────────────────────────────────────────┐
│          Production Server (172.16.50.21)   │
│                                             │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  │
│  │ Frontend │  │ Backend  │  │  Worker  │  │
│  │ (Nginx)  │  │   API    │  │ Services │  │
│  │  :80     │  │  :8000   │  │          │  │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  │
│       │             │             │         │
│       └─────────────┴─────────────┘         │
│                     │                        │
└─────────────────────┼────────────────────────┘
                      │
                      ▼
         ┌─────────────────────────┐
         │   Database Server       │
         │   (172.16.50.22:5432)   │
         │   PostgreSQL            │
         └─────────────────────────┘
```

### Services

1. **Frontend (Port 80)**
   - React SPA served by Nginx
   - Proxies API requests to backend
   - Serves static assets with caching

2. **Backend API (Port 8000)**
   - FastAPI REST API
   - Handles all business logic
   - No background workers (API-only mode)

3. **Worker Services**
   - Runs in separate container
   - Background tasks:
     - Notification outbox processor
     - Ransomware data sync
     - CVE enrichment from NVD
     - OSINT scraper (optional)

---

## Server Requirements

### Production Server (172.16.50.21)

- **OS**: Linux (Ubuntu 20.04+ atau CentOS 8+)
- **CPU**: Minimum 4 cores (recommended 8 cores)
- **RAM**: Minimum 8GB (recommended 16GB)
- **Storage**: Minimum 50GB SSD
- **Network**: Access to database server (172.16.50.22:5432)

### Software Requirements

- Docker 20.10+
- Docker Compose 1.29+
- Git
- curl
- Basic firewall configuration (UFW recommended)

### Database Server (172.16.50.22)

- PostgreSQL 15+
- Network access from production server
- Database `cti_db` created
- User credentials prepared

---

## Pre-Deployment Checklist

### 1. Database Preparation

```sql
-- On database server 172.16.50.22
CREATE DATABASE cti_db;
CREATE USER cti_user WITH ENCRYPTED PASSWORD 'your-secure-password';
GRANT ALL PRIVILEGES ON DATABASE cti_db TO cti_user;
```

### 2. Network Configuration

- Ensure production server can connect to database server:
  ```bash
  telnet 172.16.50.22 5432
  ```

- Configure PostgreSQL to allow connections from production server:
  ```bash
  # On database server, edit pg_hba.conf
  host    cti_db    cti_user    172.16.50.21/32    md5
  ```

### 3. Firewall Rules

```bash
# On production server
sudo ufw allow 80/tcp    # HTTP
sudo ufw allow 443/tcp   # HTTPS (if using SSL)
sudo ufw allow 22/tcp    # SSH
sudo ufw enable
```

### 4. Domain/DNS Configuration (Optional)

- Point domain to 172.16.50.21
- Configure SSL certificate if using HTTPS

---

## Installation Steps

### 1. Install Docker

```bash
# Update system
sudo apt update && sudo apt upgrade -y

# Install Docker
curl -fsSL https://get.docker.com -o get-docker.sh
sudo sh get-docker.sh

# Add current user to docker group
sudo usermod -aG docker $USER

# Log out and back in for group changes to take effect

# Verify installation
docker --version
```

### 2. Install Docker Compose

```bash
# Download Docker Compose
sudo curl -L "https://github.com/docker/compose/releases/download/v2.20.0/docker-compose-$(uname -s)-$(uname -m)" -o /usr/local/bin/docker-compose

# Make executable
sudo chmod +x /usr/local/bin/docker-compose

# Verify installation
docker-compose --version
```

### 3. Clone Application Repository

```bash
# Create application directory
sudo mkdir -p /opt/ctiapp
sudo chown $USER:$USER /opt/ctiapp
cd /opt/ctiapp

# Clone repository (replace with actual repo URL)
git clone <repository-url> .

# Or upload files via SCP/SFTP
```

---

## Configuration

### 1. Create Production Environment File

```bash
cd /opt/ctiapp
cp .env.production.example .env.production
```

### 2. Edit `.env.production`

```bash
nano .env.production
```

**Critical settings to configure:**

```bash
# Security - MUST CHANGE!
SECRET_KEY=<generate-strong-random-key>
FERNET_KEY=<generate-fernet-key>

# Database Connection
POSTGRES_USER=cti_user
POSTGRES_PASSWORD=<your-secure-password>
POSTGRES_DB=cti_db
POSTGRES_HOST=172.16.50.22
POSTGRES_PORT=5432

# CORS Origins - Add your domain
CORS_ORIGINS=http://172.16.50.21,https://yourdomain.com

# Notification Settings
TELEGRAM_BOT_TOKEN=<your-telegram-bot-token>
TELEGRAM_CHAT_ID=<your-telegram-chat-id>

# External APIs (optional)
NVD_API_KEY=<your-nvd-api-key>
```

### 3. Generate Required Keys

```bash
# Generate SECRET_KEY
python3 -c "import secrets; print(secrets.token_urlsafe(32))"

# Generate FERNET_KEY
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
```

### 4. Set Permissions

```bash
# Protect environment file
chmod 600 .env.production

# Make deploy script executable
chmod +x deploy.sh
```

---

## Deployment

### Option 1: Using Deployment Script (Recommended)

```bash
cd /opt/ctiapp

# Full deployment (build + start + health check)
./deploy.sh deploy

# Or step by step:
./deploy.sh build    # Build images
./deploy.sh start    # Start services
./deploy.sh health   # Check health
```

### Option 2: Manual Docker Compose

```bash
# Load environment variables
export $(cat .env.production | grep -v '^#' | xargs)

# Build images
docker-compose -f docker-compose.prod.yml build

# Start services
docker-compose -f docker-compose.prod.yml up -d

# Check status
docker-compose -f docker-compose.prod.yml ps

# View logs
docker-compose -f docker-compose.prod.yml logs -f
```

### Post-Deployment Verification

1. **Check service status:**
   ```bash
   docker-compose -f docker-compose.prod.yml ps
   ```

2. **Verify frontend accessible:**
   ```bash
   curl http://172.16.50.21/
   ```

3. **Verify backend API:**
   ```bash
   curl http://172.16.50.21:8000/health
   ```

4. **Check worker logs:**
   ```bash
   docker-compose -f docker-compose.prod.yml logs worker
   ```

5. **Test login:**
   - Access http://172.16.50.21 in browser
   - Login with admin credentials
   - Verify dashboard loads

---

## Monitoring & Maintenance

### Viewing Logs

```bash
# All services
docker-compose -f docker-compose.prod.yml logs -f

# Specific service
docker-compose -f docker-compose.prod.yml logs -f backend
docker-compose -f docker-compose.prod.yml logs -f frontend
docker-compose -f docker-compose.prod.yml logs -f worker

# Last 100 lines
docker-compose -f docker-compose.prod.yml logs --tail=100
```

### Service Management

```bash
# Restart all services
docker-compose -f docker-compose.prod.yml restart

# Restart specific service
docker-compose -f docker-compose.prod.yml restart backend

# Stop services
docker-compose -f docker-compose.prod.yml stop

# Start stopped services
docker-compose -f docker-compose.prod.yml start

# Rebuild and restart after code changes
docker-compose -f docker-compose.prod.yml up -d --build
```

### Health Checks

```bash
# Backend health
curl http://localhost:8000/health

# Frontend
curl http://localhost/

# Database connection from backend container
docker exec ctiapp-backend python -c "from app.database import engine; import asyncio; asyncio.run(engine.connect())"
```

### Resource Monitoring

```bash
# Container stats
docker stats

# Disk usage
docker system df

# Clean up unused resources
docker system prune -a
```

---

## Backup & Restore

### Database Backup

```bash
# Create backup directory
mkdir -p /opt/ctiapp/backups

# Backup database
docker exec -t ctiapp-backend pg_dump -h 172.16.50.22 -U cti_user -F c -b -v -f /tmp/cti_db_backup.dump cti_db

# Copy backup to host
docker cp ctiapp-backend:/tmp/cti_db_backup.dump /opt/ctiapp/backups/cti_db_$(date +%Y%m%d_%H%M%S).dump

# Or direct backup from database server
PGPASSWORD=your-password pg_dump -h 172.16.50.22 -U cti_user -F c -b -v -f /opt/ctiapp/backups/cti_db_$(date +%Y%m%d_%H%M%S).dump cti_db
```

### Automated Backup Script

Create `/opt/ctiapp/backup.sh`:

```bash
#!/bin/bash
BACKUP_DIR="/opt/ctiapp/backups"
DATE=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="$BACKUP_DIR/cti_db_$DATE.dump"

# Create backup
PGPASSWORD=your-password pg_dump -h 172.16.50.22 -U cti_user -F c -b -v -f $BACKUP_FILE cti_db

# Keep only last 7 days
find $BACKUP_DIR -name "*.dump" -mtime +7 -delete

echo "Backup completed: $BACKUP_FILE"
```

Add to crontab:
```bash
crontab -e
# Add line: 0 2 * * * /opt/ctiapp/backup.sh
```

### Database Restore

```bash
# Restore from backup
PGPASSWORD=your-password pg_restore -h 172.16.50.22 -U cti_user -d cti_db -v /opt/ctiapp/backups/cti_db_20260103_020000.dump
```

### Static Files Backup

```bash
# Backup uploaded files
docker run --rm -v ctiapp-backend-static:/data -v /opt/ctiapp/backups:/backup ubuntu tar czf /backup/static_$(date +%Y%m%d_%H%M%S).tar.gz /data
```

---

## Troubleshooting

### Service Won't Start

```bash
# Check logs
docker-compose -f docker-compose.prod.yml logs

# Check specific service
docker-compose -f docker-compose.prod.yml logs backend

# Verify environment variables
docker-compose -f docker-compose.prod.yml config

# Check container status
docker ps -a
```

### Database Connection Failed

```bash
# Test database connection from production server
psql -h 172.16.50.22 -U cti_user -d cti_db

# Check pg_hba.conf on database server
sudo cat /etc/postgresql/15/main/pg_hba.conf | grep 172.16.50.21

# Check PostgreSQL listening
sudo netstat -plnt | grep 5432
```

### Frontend Can't Reach Backend

```bash
# Check nginx configuration
docker exec ctiapp-frontend cat /etc/nginx/conf.d/default.conf

# Check backend is running
curl http://localhost:8000/health

# Check Docker network
docker network inspect ctiapp-network
```

### Worker Not Processing Jobs

```bash
# Check worker logs
docker-compose -f docker-compose.prod.yml logs worker

# Verify worker is running
docker-compose -f docker-compose.prod.yml ps worker

# Check database for pending jobs
docker exec -it ctiapp-backend python -c "from app.database import AsyncSessionLocal; from app.models_report import NotificationOutbox; import asyncio; async def check(): async with AsyncSessionLocal() as db: from sqlalchemy import select; result = await db.execute(select(NotificationOutbox)); print(len(result.all())); asyncio.run(check())"
```

### Out of Memory

```bash
# Check memory usage
free -h
docker stats

# Restart services to free memory
docker-compose -f docker-compose.prod.yml restart

# Add swap if needed
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
```

### SSL/HTTPS Configuration

For HTTPS, use a reverse proxy like Nginx or Caddy in front of the application:

```bash
# Install Certbot for Let's Encrypt
sudo apt install certbot python3-certbot-nginx

# Get certificate
sudo certbot --nginx -d yourdomain.com

# Auto-renewal
sudo certbot renew --dry-run
```

---

## Update & Rollback

### Update Application

```bash
cd /opt/ctiapp

# Pull latest code
git pull

# Backup current database
./backup.sh

# Rebuild and restart
./deploy.sh deploy

# Or manual
docker-compose -f docker-compose.prod.yml up -d --build
```

### Rollback

```bash
# Stop services
docker-compose -f docker-compose.prod.yml down

# Restore database
PGPASSWORD=your-password pg_restore -h 172.16.50.22 -U cti_user -d cti_db -c -v /opt/ctiapp/backups/cti_db_BACKUP_FILE.dump

# Checkout previous version
git checkout <previous-commit>

# Rebuild and start
./deploy.sh deploy
```

---

## Security Best Practices

1. **Change Default Credentials**: Update all default passwords
2. **Use Strong Keys**: Generate strong SECRET_KEY and FERNET_KEY
3. **Enable Firewall**: Only allow necessary ports
4. **Regular Updates**: Keep system and Docker updated
5. **SSL/TLS**: Use HTTPS in production
6. **Regular Backups**: Automate database backups
7. **Monitor Logs**: Check logs regularly for suspicious activity
8. **Limit Access**: Use SSH keys, disable password auth
9. **Environment Protection**: Secure .env.production file (chmod 600)
10. **Network Segmentation**: Use Docker networks for isolation

---

## Support & Resources

- **Application Logs**: `/var/lib/docker/volumes/` and container logs
- **Docker Documentation**: https://docs.docker.com
- **PostgreSQL Documentation**: https://www.postgresql.org/docs/

For issues or questions, check logs first and refer to troubleshooting section.

---

**Last Updated**: 2026-01-03
**Version**: 1.0.0
