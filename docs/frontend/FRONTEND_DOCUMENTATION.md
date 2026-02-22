# CTIAPP Frontend Documentation

## Table of Contents

1. Overview
2. Architecture & Technology Stack
3. Project Structure
4. Configuration & Environment
5. API Integration
6. State & Auth Management
7. Main Components & Routing
8. UI/UX & Styling
9. Error Handling & Feedback
10. Testing & Quality
11. Build & Deployment
12. Accessibility & Responsiveness
13. Best Practice & Contribution
14. Appendix: File-by-File Analysis

---

## 14. Appendix: File-by-File Analysis

Deskripsi terstruktur setiap folder/file utama frontend:

### Entry Points & Global Config

- `index.js`: Entry utama React, inisialisasi context global, render `App`.
- `App.js`: Routing utama, proteksi route, layout global.
- `index.css`: Import Tailwind & custom CSS global.
- `package.json`: Dependensi, script build/dev, proxy backend.
- `.env`: Konfigurasi environment (API base URL, Google OAuth, dsb).

### Context & State Management

- `context/LoadingContext.jsx`: Global loading state (spinner, overlay).
- `context/DarkModeContext.jsx`: State dark mode/theme.
- `context/RBACContext.jsx`: State RBAC (role, permissions), refresh logic.

### API & Service Layer
