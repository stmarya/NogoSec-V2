# CTIAPP Backend Documentation

## Table of Contents

1. Overview
2. Architecture & Technology Stack
3. Project Structure
4. Configuration & Environment
5. Database & Migration
6. API Endpoints & Routing
7. Authentication, Authorization & RBAC
8. Notification System
9. Threat Intelligence Integrations
10. Utilities & Helpers
11. Workflow & Data Flow
12. Security Considerations
13. Development & Deployment
14. Appendix: File-by-File Analysis

---

## 1. Overview

CTIAPP is a fullstack platform for asset inventory, vulnerability (CVE) monitoring, OSINT leak management, and secure user management. The backend is built with FastAPI, PostgreSQL, and a modular, security-oriented architecture. It supports advanced RBAC, MFA, Google OAuth, notification integrations, and threat intelligence enrichment.

This documentation not only describes the architecture and workflow, but also provides code snippets from key files to help you understand how each part works in practice.

---

## 2. Architecture & Technology Stack

- **Language:** Python 3.11
- **Framework:** FastAPI (async)
- **ORM:** SQLAlchemy (async)
- **Migration:** Alembic
- **Database:** PostgreSQL
- **Auth:** JWT, Google OAuth, 2FA/TOTP, RBAC
- **Notification:** Telegram, WhatsApp, Google Sheets
- **Threat Intel:** VirusTotal, AbuseIPDB, VPNAPI, Opentip, Filescan, etc.
- **Testing & Quality:** SonarQube, coverage, linting (ESLint for frontend)
