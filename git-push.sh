#!/bin/bash
# ==========================================
# Git Commit and Push Helper
# ==========================================
# Quick script to commit and push deployment changes
# ==========================================

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}Adding all changes...${NC}"
git add .

echo ""
echo -e "${BLUE}Committing changes...${NC}"
git commit -m "feat: production deployment configuration

- Added production Docker configurations (backend, frontend, worker)
- Created docker-compose.prod.yml for separated services
- Added worker entrypoint for background tasks
- Created nginx configuration for frontend
- Added deployment automation scripts (deploy.sh, remote-deploy.sh)
- Created comprehensive DEPLOYMENT.md documentation
- Added SSH helper scripts for production server
- Modified backend/main.py to support worker disable flags
- Created environment templates (.env.production.example)

Services:
- Backend API (port 8000) - API only, workers disabled
- Frontend (port 80) - React + Nginx with API proxy
- Worker - Background tasks (outbox, ransomware sync, CVE enrichment)

Deployment target: Server 172.16.50.21, DB 172.16.50.22"

echo ""
echo -e "${BLUE}Pushing to origin main...${NC}"
git push origin main

echo ""
echo -e "${GREEN}✓ Changes committed and pushed!${NC}"
