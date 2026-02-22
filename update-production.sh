#!/bin/bash
# ==========================================
# Server Production Update & Verification Script
# ==========================================
# Run this script on production server to:
# 1. Check/configure firewall
# 2. Pull latest code from GitHub
# 3. Verify all security updates applied
# 4. Deploy updated application
# ==========================================

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo_step() {
    echo -e "${BLUE}===> $1${NC}"
}

echo_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

echo_error() {
    echo -e "${RED}✗ $1${NC}"
}

echo_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

# ==========================================
# STEP 1: CHECK FIREWALL
# ==========================================
echo_step "Step 1: Checking Firewall Configuration"

if command -v ufw &> /dev/null; then
    echo "UFW is installed"
    
    # Check UFW status
    sudo ufw status verbose
    
    echo ""
    echo_warning "Required ports: 80 (HTTP), 443 (HTTPS), 22 (SSH)"
    read -p "Configure firewall now? (y/n) " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        echo_step "Configuring firewall rules..."
        
        # Allow SSH first (important!)
        sudo ufw allow 22/tcp
        echo_success "SSH port 22 allowed"
        
        # Allow HTTP
        sudo ufw allow 80/tcp
        echo_success "HTTP port 80 allowed"
        
        # Allow HTTPS
        sudo ufw allow 443/tcp
        echo_success "HTTPS port 443 allowed"
        
        # Enable UFW if not already enabled
        sudo ufw --force enable
        echo_success "Firewall enabled"
        
        # Show status
        echo ""
        sudo ufw status numbered
    fi
else
    echo_warning "UFW not installed. Install with: sudo apt install ufw"
fi

echo ""
echo_success "Firewall check complete"
echo ""

# ==========================================
# STEP 2: NAVIGATE TO GIT REPOSITORY
# ==========================================
echo_step "Step 2: Navigating to Git Repository"

REPO_DIR="$HOME/apps/NogoSec/CTIAPPV2"

if [ ! -d "$REPO_DIR" ]; then
    echo_error "Repository not found at $REPO_DIR"
    exit 1
fi

cd "$REPO_DIR"
echo_success "Changed to $REPO_DIR"
echo ""

# ==========================================
# STEP 3: CHECK GIT STATUS
# ==========================================
echo_step "Step 3: Checking Git Status"

echo "Current branch:"
git branch

echo ""
echo "Git status:"
git status

echo ""
echo "Last 5 commits (local):"
git log --oneline -5

echo ""

# ==========================================
# STEP 4: PULL LATEST CODE
# ==========================================
echo_step "Step 4: Pulling Latest Code from GitHub"

echo "Fetching from origin..."
git fetch origin main

echo ""
echo "Commits to be pulled:"
git log HEAD..origin/main --oneline

echo ""
read -p "Pull latest code? (y/n) " -n 1 -r
echo

if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo_step "Pulling latest code..."
    git pull origin main
    echo_success "Code updated successfully"
else
    echo_warning "Skipped git pull"
fi

echo ""

# ==========================================
# STEP 5: VERIFY CRITICAL FILES
# ==========================================
echo_step "Step 5: Verifying Critical Deployment Files"

CRITICAL_FILES=(
    "docker-compose.prod.yml"
    "backend/worker.Dockerfile"
    "backend/worker_entrypoint.py"
    "cti-frontend/nginx.conf"
    "cti-frontend/default.conf"
    ".env.production.example"
    "deploy.sh"
    "Caddyfile.recommended"
)

all_present=true
for file in "${CRITICAL_FILES[@]}"; do
    if [ -f "$file" ]; then
        echo_success "$file exists"
    else
        echo_error "$file MISSING"
        all_present=false
    fi
done

echo ""
if [ "$all_present" = true ]; then
    echo_success "All critical files present"
else
    echo_error "Some critical files missing - check git pull"
    exit 1
fi

echo ""

# ==========================================
# STEP 6: VERIFY SECURITY FIXES
# ==========================================
echo_step "Step 6: Verifying Security Fixes Applied"

echo "Checking CSP hardening (no unsafe-inline/unsafe-eval)..."
if grep -q "unsafe-inline\|unsafe-eval" cti-frontend/default.conf 2>/dev/null; then
    echo_error "CSP still has unsafe-inline or unsafe-eval!"
else
    echo_success "CSP hardened correctly"
fi

echo "Checking rate limiting..."
if grep -q "limit_req" cti-frontend/default.conf 2>/dev/null; then
    echo_success "Rate limiting configured"
else
    echo_error "Rate limiting not found"
fi

echo "Checking HSTS header..."
if grep -q "Strict-Transport-Security" cti-frontend/default.conf 2>/dev/null; then
    echo_success "HSTS header present"
else
    echo_warning "HSTS header not found"
fi

echo "Checking server_tokens disabled..."
if grep -q "server_tokens off" cti-frontend/nginx.conf 2>/dev/null; then
    echo_success "Nginx version hidden"
else
    echo_warning "server_tokens not disabled"
fi

echo "Checking SECRET_KEY validation..."
if grep -q "diversity_score" backend/main.py 2>/dev/null; then
    echo_success "Enhanced SECRET_KEY validation present"
else
    echo_warning "SECRET_KEY validation not enhanced"
fi

echo ""

# ==========================================
# STEP 7: ENVIRONMENT CONFIGURATION
# ==========================================
echo_step "Step 7: Environment Configuration"

if [ ! -f ".env.production" ]; then
    echo_warning ".env.production not found"
    read -p "Create from template? (y/n) " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        cp .env.production.example .env.production
        echo_success "Created .env.production from template"
        echo ""
        echo_warning "IMPORTANT: Edit .env.production with production values!"
        echo "Required:"
        echo "  - SECRET_KEY (generate: python3 -c \"import secrets; print(secrets.token_urlsafe(32))\")"
        echo "  - FERNET_KEY (generate: python3 -c \"from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())\")"
        echo "  - Database credentials"
        echo "  - CORS_ORIGINS"
        echo ""
        read -p "Edit now? (y/n) " -n 1 -r
        echo
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            nano .env.production
        fi
    fi
else
    echo_success ".env.production exists"
    
    # Check if has placeholder values
    if grep -q "change-me" .env.production; then
        echo_error "WARNING: .env.production contains placeholder values!"
        echo_warning "Please update SECRET_KEY, FERNET_KEY, and other credentials"
    else
        echo_success ".env.production appears configured"
    fi
fi

# Set proper permissions
if [ -f ".env.production" ]; then
    chmod 600 .env.production
    echo_success ".env.production permissions set to 600"
fi

echo ""

# ==========================================
# STEP 8: UPDATE DEPLOYMENT LOCATION
# ==========================================
echo_step "Step 8: Checking Deployment Location"

if [ -L "/opt/ctiapp/current" ]; then
    LINK_TARGET=$(readlink -f /opt/ctiapp/current)
    echo "Current is symlink to: $LINK_TARGET"
    
    if [ "$LINK_TARGET" != "$REPO_DIR" ]; then
        echo_warning "Symlink points to different location"
        read -p "Update symlink to $REPO_DIR? (y/n) " -n 1 -r
        echo
        
        if [[ $REPLY =~ ^[Yy]$ ]]; then
            sudo rm /opt/ctiapp/current
            sudo ln -s "$REPO_DIR" /opt/ctiapp/current
            echo_success "Symlink updated"
        fi
    else
        echo_success "Symlink already points to correct location"
    fi
elif [ -d "/opt/ctiapp/current" ]; then
    echo_warning "/opt/ctiapp/current is a directory, not symlink"
    read -p "Copy latest files to /opt/ctiapp/current? (y/n) " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        sudo rsync -av --exclude='.git' --exclude='*.pb' --exclude='__pycache__' \
            "$REPO_DIR/" /opt/ctiapp/current/
        echo_success "Files synced to /opt/ctiapp/current"
    fi
else
    echo_warning "/opt/ctiapp/current does not exist"
fi

echo ""

# ==========================================
# STEP 9: DEPLOYMENT
# ==========================================
echo_step "Step 9: Deployment"

read -p "Deploy application now? (y/n) " -n 1 -r
echo

if [[ $REPLY =~ ^[Yy]$ ]]; then
    echo_step "Making deploy.sh executable..."
    chmod +x deploy.sh
    
    echo ""
    echo_step "Starting deployment..."
    echo_warning "This will rebuild and restart all containers"
    
    read -p "Continue? (y/n) " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        ./deploy.sh deploy
    else
        echo_warning "Deployment cancelled"
    fi
else
    echo_warning "Skipped deployment"
    echo "To deploy manually later, run:"
    echo "  cd $REPO_DIR"
    echo "  ./deploy.sh deploy"
fi

echo ""

# ==========================================
# STEP 10: VERIFICATION
# ==========================================
echo_step "Step 10: Post-Deployment Verification"

if command -v docker &> /dev/null; then
    echo "Docker containers:"
    docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
    
    echo ""
    echo "Checking services..."
    
    # Check backend
    if curl -f http://localhost:8000/health &> /dev/null; then
        echo_success "Backend health check: OK"
    else
        echo_error "Backend health check: FAILED"
    fi
    
    # Check frontend
    if curl -f http://localhost/ &> /dev/null; then
        echo_success "Frontend accessible: OK"
    else
        echo_error "Frontend: FAILED"
    fi
else
    echo_warning "Docker not found - skipping service checks"
fi

echo ""
echo "==========================================
echo_success "Update & Verification Complete!"
echo "=========================================="
echo ""
echo "Next steps:"
echo "1. Monitor logs: docker-compose -f docker-compose.prod.yml logs -f"
echo "2. Check worker: docker logs ctiapp-worker -f"
echo "3. Test application in browser: http://172.16.50.21"
echo ""
