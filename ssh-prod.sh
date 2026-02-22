#!/bin/bash
# ==========================================
# SSH Remote Helper for CTIAPP Production
# ==========================================
# Quick SSH connection to production server
# Usage: ./ssh-prod.sh [command]
# ==========================================

# Production server details
PROD_SERVER="172.16.50.21"
PROD_USER="nogosec"  # Change this to your username
SSH_PORT="22"

# Colors
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}Connecting to Production Server...${NC}"
echo -e "${BLUE}Server: ${PROD_USER}@${PROD_SERVER}${NC}"
echo ""

# If command is provided, execute it remotely
if [ $# -gt 0 ]; then
    echo -e "${GREEN}Executing: $@${NC}"
    ssh -p ${SSH_PORT} ${PROD_USER}@${PROD_SERVER} "$@"
else
    # Interactive SSH session
    ssh -p ${SSH_PORT} ${PROD_USER}@${PROD_SERVER}
fi
