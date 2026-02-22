# Production Server Update - Quick Command Guide

## 🔥 QUICK START (Copy-Paste to Server)

### Method 1: Automated Script (Recommended)

```bash
# Download and run the update script
cd ~/apps/NogoSec/CTIAPPV2
wget https://raw.githubusercontent.com/kres-rya/CTIAPPV2/main/update-production.sh
chmod +x update-production.sh
./update-production.sh
```

### Method 2: Manual Commands (Step by Step)

Execute these commands in order on the server:

#### 1. Firewall Configuration
```bash
# Check current firewall status
sudo ufw status verbose

# Configure firewall rules
sudo ufw allow 22/tcp    # SSH (DO THIS FIRST!)
sudo ufw allow 80/tcp    # HTTP
sudo ufw allow 443/tcp   # HTTPS
sudo ufw --force enable

# Verify rules
sudo ufw status numbered
```

#### 2. Navigate to Repository
```bash
cd ~/apps/NogoSec/CTIAPPV2
pwd  # Should show: /home/nogosec/apps/NogoSec/CTIAPPV2
```

#### 3. Check Git Status
```bash
# Check current status
git status
git branch

# Check what's new on remote
git fetch origin main
git log HEAD..origin/main --oneline
```

#### 4. Pull Latest Code
```bash
# Pull latest security fixes
git pull origin main

# Should see messages about:
# - docker-compose.prod.yml
# - backend/worker.Dockerfile
# - cti-frontend/nginx.conf
# - And other security update files
```

#### 5. Verify Critical Files
```bash
# Check all critical files exist
ls -l docker-compose.prod.yml
ls -l backend/worker.Dockerfile  
ls -l backend/worker_entrypoint.py
ls -l cti-frontend/nginx.conf
ls -l cti-frontend/default.conf
ls -l .env.production.example
ls -l deploy.sh
```

#### 6. Verify Security Fixes
```bash
# Check CSP hardening
grep "Content-Security-Policy" cti-frontend/default.conf
# Should NOT see 'unsafe-inline' or 'unsafe-eval'

# Check rate limiting
grep "limit_req" cti-frontend/default.conf
# Should see rate limiting on /api/ and /auth/

# Check HSTS
grep "Strict-Transport-Security" cti-frontend/default.conf

# Check server_tokens
grep "server_tokens" cti-frontend/nginx.conf
# Should see: server_tokens off;

# Check SECRET_KEY validation
grep "diversity_score" backend/main.py
# Should see enhanced validation code
```

#### 7. Configure Environment
```bash
# Create .env.production if not exists
if [ ! -f .env.production ]; then
    cp .env.production.example .env.production
    echo "Created .env.production - EDIT THIS FILE!"
fi

# Generate secrets
echo "Generate SECRET_KEY:"
python3 -c "import secrets; print(secrets.token_urlsafe(32))"

echo "Generate FERNET_KEY:"
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"

# Edit environment file
nano .env.production

# Set proper permissions
chmod 600 .env.production
```

**IMPORTANT: Fill these values in .env.production:**
```bash
SECRET_KEY=<paste-generated-secret-key>
FERNET_KEY=<paste-generated-fernet-key>
POSTGRES_USER=cti_user
POSTGRES_PASSWORD=<your-db-password>
POSTGRES_DB=cti_db
POSTGRES_HOST=172.16.50.22
POSTGRES_PORT=5432
CORS_ORIGINS=http://172.16.50.21
```

#### 8. Update Deployment Location (if needed)
```bash
# Check if /opt/ctiapp/current is symlink
ls -l /opt/ctiapp/current

# If it's a symlink to old location, update it:
sudo rm /opt/ctiapp/current
sudo ln -s ~/apps/NogoSec/CTIAPPV2 /opt/ctiapp/current

# Verify
ls -l /opt/ctiapp/current
```

#### 9. Deploy Updated Application
```bash
# Stop old containers
docker-compose -f docker-compose.override.yml down

# Make deploy script executable
chmod +x deploy.sh

# Deploy with new configuration
./deploy.sh deploy
```

#### 10. Verify Deployment
```bash
# Check running containers
docker-compose -f docker-compose.prod.yml ps

# Should see 3 containers:
# - ctiapp-backend (healthy)
# - ctiapp-frontend (healthy)
# - ctiapp-worker (running)

# Check logs
docker-compose -f docker-compose.prod.yml logs --tail=50

# Test health endpoint
curl http://localhost:8000/health

# Test frontend
curl http://localhost/

# Check worker is processing
docker logs ctiapp-worker --tail=20
```

---

## 🔍 Verification Checklist

After running commands, verify:

- [ ] Firewall configured (ports 22, 80, 443 open)
- [ ] Latest code pulled from GitHub
- [ ] All critical files present
- [ ] Security fixes verified (CSP, rate limiting, headers)
- [ ] .env.production configured with strong secrets
- [ ] 3 containers running (backend, frontend, worker)
- [ ] Backend health check returns 200 OK
- [ ] Frontend accessible
- [ ] Worker processing jobs
- [ ] No critical errors in logs

---

## 🚨 Troubleshooting

### Git Pull Fails
```bash
# Check for uncommitted changes
git status

# Stash changes if needed
git stash

# Pull again
git pull origin main
```

### Docker Build Fails
```bash
# Check Docker is running
docker ps

# Check disk space
df -h

# Clean up old images
docker system prune -a
```

### Services Won't Start
```bash
# Check logs
docker-compose -f docker-compose.prod.yml logs

# Check environment file
cat .env.production | grep -v PASSWORD | grep -v SECRET

# Verify database connection
telnet 172.16.50.22 5432
```

---

## 📞 Support

If issues persist:
1. Check deployment logs
2. Review server-analysis.md report
3. Verify database connectivity
4. Check Caddy configuration

---

**Last Updated**: 2026-01-03
