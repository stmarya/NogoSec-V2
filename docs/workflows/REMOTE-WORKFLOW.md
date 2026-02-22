# CTIAPP Remote Deployment Workflow

Panduan lengkap untuk deploy CTIAPP dari local machine ke production server menggunakan helper scripts yang telah dibuat.

## 🚀 Quick Start

### 1. Setup SSH Access (First Time Only)

```bash
# Edit ssh-prod.sh dengan credentials server Anda
nano ssh-prod.sh

# Update these lines:
PROD_SERVER="172.16.50.21"
PROD_USER="root"  # Ganti dengan username Anda
SSH_PORT="22"

# Make executable
chmod +x ssh-prod.sh
chmod +x remote-deploy.sh
chmod +x git-push.sh
chmod +x deploy.sh
```

### 2. Test SSH Connection

```bash
# Test connection
./ssh-prod.sh

# Should connect to production server
# If successful, you're in the server terminal
# Type 'exit' to return to local terminal
```

### 3. Setup Git Repository on Production (First Time Only)

```bash
# SSH to production server
./ssh-prod.sh

# On production server:
# Install Git if not installed
apt update && apt install git -y

# Clone repository
git clone https://github.com/kres-rya/CTIAPPV2.git /opt/ctiapp
cd /opt/ctiapp

# Create production environment file
cp .env.production.example .env.production
nano .env.production  # Fill in actual credentials

# Exit back to local
exit
```

## 📦 Deployment Workflow

### Option 1: Automated Full Deployment (Recommended)

Ini akan otomatis commit local changes, push ke Git, dan deploy ke production:

```bash
# One command deployment!
./remote-deploy.sh
```

Script ini akan:
1. ✓ Check uncommitted changes
2. ✓ Ask to commit if needed
3. ✓ Push to Git repository
4. ✓ SSH to production server
5. ✓ Pull latest code
6. ✓ Rebuild Docker containers
7. ✓ Restart all services
8. ✓ Run health checks

### Option 2: Manual Step-by-Step

#### Step 1: Commit and Push Changes

```bash
# Option A: Using helper script
./git-push.sh

# Option B: Manual
git add .
git commit -m "your commit message"
git push origin main
```

#### Step 2: Deploy on Production

```bash
# SSH to production
./ssh-prod.sh

# On production server:
cd /opt/ctiapp

# Pull latest code
git pull origin main

# Deploy
./deploy.sh deploy

# Or manual rebuild
docker-compose -f docker-compose.prod.yml up -d --build

# Exit
exit
```

## 🔧 Common Remote Commands

### Quick SSH Commands

```bash
# Execute single command remotely
./ssh-prod.sh "docker ps"

# View logs
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml logs -f"

# Check status
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml ps"

# Restart services
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml restart"
```

### Monitoring

```bash
# View backend logs
./ssh-prod.sh "docker logs ctiapp-backend -f"

# View worker logs
./ssh-prod.sh "docker logs ctiapp-worker -f"

# View frontend logs
./ssh-prod.sh "docker logs ctiapp-frontend -f"

# View all logs
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml logs --tail=100"
```

### Service Management

```bash
# Restart specific service
./ssh-prod.sh "docker restart ctiapp-backend"
./ssh-prod.sh "docker restart ctiapp-frontend"
./ssh-prod.sh "docker restart ctiapp-worker"

# Stop all services
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml stop"

# Start all services
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml start"

# View resource usage
./ssh-prod.sh "docker stats --no-stream"
```

## 🔍 Troubleshooting Remote Deployment

### Issue: SSH Connection Failed

```bash
# Test connection
ping 172.16.50.21

# Test SSH port
telnet 172.16.50.21 22

# Try with verbose mode
ssh -v root@172.16.50.21
```

### Issue: Git Pull Failed on Production

```bash
# SSH to server
./ssh-prod.sh

# Check Git status
cd /opt/ctiapp
git status

# Reset if needed
git fetch origin
git reset --hard origin/main
```

### Issue: Docker Build Failed

```bash
# SSH to server
./ssh-prod.sh

# Check Docker
docker ps
docker system df

# Clean up if needed
docker system prune -f

# Rebuild
cd /opt/ctiapp
./deploy.sh build
```

### Issue: Service Not Healthy

```bash
# Check specific service logs
./ssh-prod.sh "docker logs ctiapp-backend --tail=100"

# Check environment variables
./ssh-prod.sh "cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml config"

# Restart service
./ssh-prod.sh "docker restart ctiapp-backend"
```

## 📝 Development Workflow

### Daily Workflow

1. **Make Changes Locally**
   - Edit code in VS Code / IDE
   - Test locally if possible

2. **Commit and Push**
   ```bash
   ./git-push.sh
   ```

3. **Deploy to Production**
   ```bash
   ./remote-deploy.sh
   ```

4. **Monitor**
   ```bash
   ./ssh-prod.sh "docker logs ctiapp-backend -f"
   ```

### Rollback if Needed

```bash
# SSH to production
./ssh-prod.sh

# On production:
cd /opt/ctiapp

# View commit history
git log --oneline -10

# Rollback to previous commit
git checkout <commit-hash>

# Rebuild and restart
./deploy.sh deploy
```

## 🔐 Security Best Practices

1. **Use SSH Keys Instead of Password**
   ```bash
   # Generate SSH key on local machine
   ssh-keygen -t ed25519 -C "your_email@example.com"
   
   # Copy to production server
   ssh-copy-id root@172.16.50.21
   
   # Now ssh-prod.sh will work without password
   ```

2. **Protect Sensitive Files**
   ```bash
   # On production server
   chmod 600 /opt/ctiapp/.env.production
   ```

3. **Use Non-Root User** (Recommended)
   ```bash
   # On production server, create deploy user
   adduser deploy
   usermod -aG docker deploy
   
   # Update ssh-prod.sh
   PROD_USER="deploy"
   ```

## 📊 Helper Scripts Summary

| Script | Purpose |
|--------|---------|
| `ssh-prod.sh` | Quick SSH access to production server |
| `remote-deploy.sh` | Automated full deployment (commit + push + deploy) |
| `git-push.sh` | Git commit and push with detailed message |
| `deploy.sh` | On-server deployment script |
| `QUICK-COMMANDS.md` | Reference guide for common commands |

## 🎯 Next Steps

1. ✓ Test SSH connection: `./ssh-prod.sh`
2. ✓ Setup production environment: Edit `.env.production` on server
3. ✓ Run first deployment: `./remote-deploy.sh`
4. ✓ Monitor services: Check logs and health
5. ✓ Setup automated backups (see DEPLOYMENT.md)

## 📚 Additional Resources

- Full deployment guide: [DEPLOYMENT.md](./DEPLOYMENT.md)
- Quick commands reference: [QUICK-COMMANDS.md](./QUICK-COMMANDS.md)
- Implementation details: See `.gemini/antigravity/brain/.../walkthrough.md`

---

**Created**: 2026-01-03  
**Author**: CTIAPP DevOps Team
