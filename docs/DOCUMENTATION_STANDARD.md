# Project Documentation Standard

This document outlines the standard for creating comprehensive, end-to-end documentation for the **NogoSec** project. All new features and architectural changes must include documentation adhering to this standard.

## 1. Documentation Principles

*   **Comprehensive**: Cover the feature from database schema to UI implementation.
*   **Professional**: Use clear, concise language. Avoid slang. Use "we" or passive voice for system actions.
*   **Maintainable**: Link to code files (where possible) but avoid pasting large blocks of code that will rot. Use logic/pseudocode instead.
*   **Visual**: Use diagrams (Mermaid) for complex flows.

## 2. Standard Folder Structure

Organize documentation by domain in the `docs/` directory:

```text
docs/
├── agent/           # Agent-specific logic (registration, heartbeat)
├── backend/         # Core backend architecture, API standards
├── deployment/      # Deployment guides (Docker, K8s)
├── features/        # End-to-end feature guides (LOGIN_HISTORY, CVE_DETECTION)
├── frontend/        # Frontend architecture, component standards
├── security/        # Security protocols (Encryption, RBAC)
└── workflows/       # Operational workflows
```

## 3. Writing Style Guide

### A. Tone and Voice
*   **Professional & Objective**: Avoid conversational filler ("So," "Basically," "Just").
*   **Active Voice**: "The system validates the token" (Preferred) vs "The token is validated by the system".
*   **Perspective**: Use "We" when referring to the engineering team's decisions ("We chose JSONB for flexibility"). Use "The User" for end-user actions.

### B. Formatting
*   **Headers**: Use `H1` (#) for the Document Title. Use `H2` (##) for major sections. Use `H3` (###) for subsections.
*   **Code Blocks**: Always specify the language for syntax highlighting (e.g., \`\`\`python).
*   **Emphasis**: Use **Bold** for UI elements (buttons, labels) and key terms. Use *Italics* for file paths or emphasis.
*   **Links**: Use relative paths for internal links (`../backend/api.md`) to ensure they work in GitHub/GitLab.

### C. Terminology
*   **Frontend**: React, Client, UI.
*   **Backend**: API, Server, FastAPI.
*   **Database**: DB, Postgres, Schema.

## 4. Recommendations & Future Proofing

Every feature document MUST include a **Future Roadmap / Recommendations** section.
*   **Why?** To capture technical debt, scalability concerns, and "nice-to-have" features that were out of scope for the MVP.
*   **What to include**:
    *   Performance optimizations (e.g., "Add Redis caching for this endpoint").
    *   Security hardening (e.g., "Implement tighter rate limits").
    *   Scalability limits (e.g., "This design supports up to 10k users").

## 5. Feature Documentation Template (Base Format)

Copy the Markdown below to start a new feature document.

````markdown
# [Feature Name]

**Status**: [Experimental/Stable/Deprecated]
**Last Updated**: YYYY-MM-DD

## 1. Executive Summary
Briefly describe *what* the feature is, *why* it exists, and the *value* it provides to the user.

## 2. Architecture & Data Flow
Describe how data moves through the system.

```mermaid
graph TD
    A[User] -->|Action| B(Frontend)
    B -->|API Call| C{Backend Controller}
    C -->|Query| D[(Database)]
```

-   **Data Source**: Where does the data come from? (User input, external API, background job)
-   **Processing**: What happens to the data? (Normalization, Enrichment, Risk Scoring)
-   **Storage**: Where is it saved? (DB Table, Cache, Logs)

## 3. Technical Implementation

### Backend
*   **API Endpoints**:
    *   `GET /api/resource` - Fetches list of resources.
    *   `POST /api/resource` - Creates a new resource.
*   **Key Files**:
    *   `app/routes/feature_routes.py`
    *   `app/services/feature_service.py`

### Database Schema
```sql
TABLE feature_table (
    id UUID PRIMARY KEY,
    name VARCHAR(255),
    created_at TIMESTAMP DEFAULT NOW()
);
```

### Frontend
*   **Components**: `FeatureList.jsx`, `FeatureDetail.jsx`.
*   **State**: Uses `useFeatureHook` for data fetching.
*   **UX**: Users can filter by [Criteria].

## 4. Security Considerations
*   **Authorization**: Requires `admin` role.
*   **Privacy**: PII is masked in the response.
*   **Validation**: Input is validated using Pydantic schemas.

## 5. Configuration & Deployment
*   **Env Vars**: `FEATURE_ENABLED=true`
*   **Dependencies**: `pandas==2.0.0`

## 6. Observability & Troubleshooting
*   **Logs**: Search for `[FeatureName]` in logs.
*   **Common Errors**:
    *   `403 Forbidden`: Check user role.
    *   `500 Error`: Check database connection.

## 7. Future Roadmap / Recommendations
*   [ ] Implement caching for high-traffic endpoints.
*   [ ] Add bulk export functionality.
*   [ ] Refactor legacy code in `feature_service.py`.
````

---
**Approved By**: Lead Architect
**Date**: 2026-02-13
