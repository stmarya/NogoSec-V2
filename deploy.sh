#!/bin/bash
# ==========================================
# CTIAPP Production Deployment Script
# ==========================================
# This script helps deploy CTIAPP to production server
# Usage: ./deploy.sh [OPTIONS]
# ==========================================

set -e  # Exit on error

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Script directory
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

# ==========================================
# Functions
# ==========================================

print_header() {
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}$1${NC}"
    echo -e "${BLUE}========================================${NC}"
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

print_info() {
    echo -e "${BLUE}ℹ $1${NC}"
}

check_requirements() {
    print_header "Checking Requirements"
    
    # Check Docker
    if ! command -v docker &> /dev/null; then
        print_error "Docker is not installed"
        exit 1
    fi
    print_success "Docker is installed: $(docker --version)"
    
    # Check Docker Compose
    if ! command -v docker-compose &> /dev/null; then
        print_error "Docker Compose is not installed"
        exit 1
    fi
    print_success "Docker Compose is installed: $(docker-compose --version)"
    
    # Check .env.production file
    if [ ! -f ".env.production" ]; then
        print_error ".env.production file not found"
        print_info "Please copy .env.production.example to .env.production and fill in the values"
        exit 1
    fi
    print_success ".env.production file found"
    
    echo ""
}

build_images() {
    print_header "Building Docker Images"
    
    # Build backend
    print_info "Building backend image..."
    docker build -t ctiapp-backend:latest -f backend/Dockerfile backend/
    print_success "Backend image built"
    
    # Build worker
    print_info "Building worker image..."
    docker build -t ctiapp-worker:latest -f backend/worker.Dockerfile backend/
    print_success "Worker image built"
    
    # Build frontend
    print_info "Building frontend image..."
    docker build -t ctiapp-frontend:latest -f cti-frontend/Dockerfile cti-frontend/
    print_success "Frontend image built"
    
    echo ""
}

start_services() {
    print_header "Starting Services"
    
    # Load environment variables
    export $(cat .env.production | grep -v '^#' | xargs)
    
    # Start with docker-compose
    print_info "Starting containers with docker-compose..."
    docker-compose -f docker-compose.prod.yml up -d
    
    print_success "Services started"
    echo ""
}

check_health() {
    print_header "Health Check"
    
    print_info "Waiting for services to be healthy..."
    sleep 10
    
    # Check backend health
    print_info "Checking backend health..."
    if curl -f http://localhost:8000/health &> /dev/null; then
        print_success "Backend is healthy"
    else
        print_error "Backend health check failed"
        print_warning "Check logs with: docker-compose -f docker-compose.prod.yml logs backend"
    fi
    
    # Check frontend
    print_info "Checking frontend..."
    if curl -f http://localhost/ &> /dev/null; then
        print_success "Frontend is accessible"
    else
        print_error "Frontend check failed"
        print_warning "Check logs with: docker-compose -f docker-compose.prod.yml logs frontend"
    fi
    
    # Check worker logs
    print_info "Checking worker logs..."
    docker-compose -f docker-compose.prod.yml logs --tail=20 worker
    
    echo ""
}

show_status() {
    print_header "Service Status"
    docker-compose -f docker-compose.prod.yml ps
    echo ""
}

show_logs() {
    print_header "Recent Logs"
    docker-compose -f docker-compose.prod.yml logs --tail=50
    echo ""
}

stop_services() {
    print_header "Stopping Services"
    docker-compose -f docker-compose.prod.yml down
    print_success "Services stopped"
    echo ""
}

restart_services() {
    print_header "Restarting Services"
    docker-compose -f docker-compose.prod.yml restart
    print_success "Services restarted"
    echo ""
}

show_help() {
    echo "CTIAPP Production Deployment Script"
    echo ""
    echo "Usage: ./deploy.sh [COMMAND]"
    echo ""
    echo "Commands:"
    echo "  deploy      - Build images and deploy all services (default)"
    echo "  build       - Build Docker images only"
    echo "  start       - Start services without building"
    echo "  stop        - Stop all services"
    echo "  restart     - Restart all services"
    echo "  status      - Show service status"
    echo "  logs        - Show recent logs"
    echo "  health      - Run health checks"
    echo "  help        - Show this help message"
    echo ""
}

# ==========================================
# Main Script
# ==========================================

COMMAND=${1:-deploy}

case "$COMMAND" in
    deploy)
        check_requirements
        build_images
        start_services
        check_health
        show_status
        print_success "Deployment complete!"
        print_info "Access the application at: http://localhost"
        print_info "Backend API at: http://localhost:8000"
        ;;
    
    build)
        check_requirements
        build_images
        print_success "Build complete!"
        ;;
    
    start)
        check_requirements
        start_services
        check_health
        show_status
        ;;
    
    stop)
        stop_services
        ;;
    
    restart)
        restart_services
        check_health
        show_status
        ;;
    
    status)
        show_status
        ;;
    
    logs)
        show_logs
        ;;
    
    health)
        check_health
        ;;
    
    help)
        show_help
        ;;
    
    *)
        print_error "Unknown command: $COMMAND"
        show_help
        exit 1
        ;;
esac
