#!/bin/bash
# ==========================================
# Quick Production Update Script
# ==========================================
# Run this on production server AFTER you've SSH'd in
# This executes all update steps automatically
# ==========================================

set -e

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${BLUE}=========================================="
echo "CTIAPP Production Update"
echo -e "==========================================${NC}"
echo ""

# STEP 1: Firewall
echo -e "${BLUE}===> Step 1: Configuring Firewall${NC}"
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw status
echo -e "${GREEN}✓ Firewall configured${NC}"
echo ""

# STEP 2: Navigate to repo
echo -e "${BLUE}===> Step 2: Navigating to repository${NC}"
cd ~/apps/NogoSec/CTIAPPV2
pwd
echo -e "${GREEN}✓ In repository directory${NC}"
echo ""

# STEP 3: Git status before pull
echo -e "${BLUE}===> Step 3: Checking Git status${NC}"
git status
echo ""
git log --oneline -3
echo ""

# STEP 4: Pull latest code
echo -e "${BLUE}===> Step 4: Pulling latest code${NC}"
git fetch origin main
echo ""
echo "Commits to pull:"
git log HEAD..origin/main --oneline
echo ""
git pull origin main
echo -e "${GREEN}✓ Code updated${NC}"
echo ""

# STEP 5: Verify critical files
echo -e "${BLUE}===> Step 5: Verifying critical files${NC}"
files_ok=true
for file in "docker-compose.prod.yml" "backend/worker.Dockerfile" "backend/worker_entrypoint.py" "cti-frontend/nginx.conf" "cti-frontend/default.conf" "deploy.sh"; do
    if [ -f "$file" ]; then
        echo -e "${GREEN}✓${NC} $file"
    else
        echo -e "${RED}✗${NC} $file MISSING"
        files_ok=false
    fi
done

if [ "$files_ok" = false ]; then
    echo -e "${RED}ERROR: Some files missing!${NC}"
    exit 1
fi
echo ""

# STEP 6: Verify security fixes
echo -e "${BLUE}===> Step 6: Verifying security fixes${NC}"

# CSP check
if grep -q "unsafe-inline\|unsafe-eval" cti-frontend/default.conf 2>/dev/null; then
    echo -e "${RED}✗ CSP still has unsafe directives${NC}"
else
    echo -e "${GREEN}✓ CSP hardened${NC}"
fi

# Rate limiting
if grep -q "limit_req_zone" cti-frontend/default.conf 2>/dev/null; then
    echo -e "${GREEN}✓ Rate limiting configured${NC}"
else
    echo -e "${YELLOW}⚠ Rate limiting not found${NC}"
fi

# HSTS
if grep -q "Strict-Transport-Security" cti-frontend/default.conf 2>/dev/null; then
    echo -e "${GREEN}✓ HSTS header present${NC}"
else
    echo -e "${YELLOW}⚠ HSTS not found${NC}"
fi

# Server tokens
if grep -q "server_tokens off" cti-frontend/nginx.conf 2>/dev/null; then
    echo -e "${GREEN}✓ Nginx version hidden${NC}"
else
    echo -e "${YELLOW}⚠ server_tokens not disabled${NC}"
fi

# SECRET_KEY validation
if grep -q "diversity_score" backend/main.py 2>/dev/null; then
    echo -e "${GREEN}✓ Enhanced SECRET_KEY validation${NC}"
else
    echo -e "${YELLOW}⚠ SECRET_KEY validation not enhanced${NC}"
fi
echo ""

# STEP 7: Environment setup
echo -e "${BLUE}===> Step 7: Environment configuration${NC}"
if [ ! -f ".env.production" ]; then
    echo -e "${YELLOW}Creating .env.production from template${NC}"
    cp .env.production.example .env.production
    echo ""
    echo -e "${YELLOW}IMPORTANT: You must edit .env.production!${NC}"
    echo ""
    echo "Generate secrets:"
    echo "SECRET_KEY:"
    python3 -c "import secrets; print(secrets.token_urlsafe(32))"
    echo ""
    echo "FERNET_KEY:"
    python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    echo ""
    echo -e "${RED}Press Enter to edit .env.production now, or Ctrl+C to cancel${NC}"
    read
    nano .env.production
else
    echo -e "${GREEN}✓ .env.production exists${NC}"
    if grep -q "change-me" .env.production; then
        echo -e "${RED}WARNING: .env.production has placeholder values!${NC}"
        echo -e "${YELLOW}Press Enter to edit, or Ctrl+C to skip${NC}"
        read
        nano .env.production
    fi
fi

chmod 600 .env.production
echo -e "${GREEN}✓ .env.production permissions set${NC}"
echo ""

# STEP 8: Update symlink
echo -e "${BLUE}===> Step 8: Checking deployment location${NC}"
if [ -L "/opt/ctiapp/current" ]; then
    TARGET=$(readlink -f /opt/ctiapp/current)
    if [ "$TARGET" != "$PWD" ]; then
        echo "Updating symlink..."
        sudo rm /opt/ctiapp/current
        sudo ln -s "$PWD" /opt/ctiapp/current
        echo -e "${GREEN}✓ Symlink updated${NC}"
    else
        echo -e "${GREEN}✓ Symlink correct${NC}"
    fi
fi
echo ""

# STEP 9: Make deploy script executable
chmod +x deploy.sh
echo -e "${GREEN}✓ deploy.sh is executable${NC}"
echo ""

# STEP 10: Deploy
echo -e "${BLUE}===> Step 9: Deploying application${NC}"
echo -e "${YELLOW}This will rebuild and restart all containers${NC}"
echo "Press Enter to deploy, or Ctrl+C to cancel"
read

./deploy.sh deploy

echo ""
echo -e "${BLUE}=========================================="
echo -e "${GREEN}Update Complete!${NC}"
echo -e "==========================================${NC}"
echo ""
echo "Verify deployment:"
echo "  docker-compose -f docker-compose.prod.yml ps"
echo "  curl http://localhost:8000/health"
echo "  docker-compose -f docker-compose.prod.yml logs -f"
echo ""
