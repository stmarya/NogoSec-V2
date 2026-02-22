#!/bin/bash
# ==========================================
# Remote Deployment to Production Server
# ==========================================
# Deploy from local machine to production server via Git
# Usage: ./remote-deploy.sh
# ==========================================

set -e

# Configuration
PROD_SERVER="172.16.50.21"
PROD_USER="nogosec"  # Change to your username
PROD_PATH="/opt/ctiapp"
GIT_BRANCH="main"  # or your deployment branch

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

print_step() {
    echo -e "${BLUE}===> $1${NC}"
}

print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

# Step 1: Git status check
print_step "Checking Git status..."
if [[ -n $(git status -s) ]]; then
    print_warning "You have uncommitted changes"
    git status -s
    read -p "Do you want to commit them? (y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        read -p "Enter commit message: " commit_msg
        git add .
        git commit -m "$commit_msg"
        print_success "Changes committed"
    else
        print_error "Deployment cancelled - commit your changes first"
        exit 1
    fi
fi

# Step 2: Push to Git
print_step "Pushing to Git repository..."
git push origin $GIT_BRANCH
print_success "Pushed to origin/$GIT_BRANCH"

# Step 3: Deploy to production
print_step "Deploying to production server..."

ssh ${PROD_USER}@${PROD_SERVER} bash << 'ENDSSH'
set -e

cd /opt/ctiapp

echo "Pulling latest changes..."
git pull origin main

echo "Checking environment file..."
if [ ! -f .env.production ]; then
    echo "ERROR: .env.production not found!"
    echo "Please create it from .env.production.example"
    exit 1
fi

echo "Rebuilding and restarting services..."
docker-compose -f docker-compose.prod.yml up -d --build

echo "Waiting for services to be healthy..."
sleep 10

echo "Checking service status..."
docker-compose -f docker-compose.prod.yml ps

echo "Deployment completed!"
ENDSSH

print_success "Deployment to production completed!"

# Step 4: Health check
print_step "Running health checks..."
sleep 5

echo ""
echo "Checking backend health..."
if curl -f http://${PROD_SERVER}:8000/health &> /dev/null; then
    print_success "Backend is healthy"
else
    print_warning "Backend health check failed - check logs"
fi

echo ""
echo "Checking frontend..."
if curl -f http://${PROD_SERVER}/ &> /dev/null; then
    print_success "Frontend is accessible"
else
    print_warning "Frontend check failed - check logs"
fi

echo ""
print_success "Deployment process completed!"
echo ""
echo "Access your application at: http://${PROD_SERVER}"
echo "View logs: ssh ${PROD_USER}@${PROD_SERVER} 'cd /opt/ctiapp && docker-compose -f docker-compose.prod.yml logs -f'"
