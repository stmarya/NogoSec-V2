# Standar Dokumentasi (Documentation Standards)

Setiap langkah mitigasi harus didokumentasikan dengan rapi agar mudah dilacak, diverifikasi, dan diaudit (Secure SDLC).

## 1. Lokasi Dokumentasi
- Dokumentasi utama akan disimpan dalam **Tracking Log** (`task.md` untuk ringkasan progres, dan file markdown terpisah untuk detail teknis jika temuan kompleks).
- **In-Code Comments**: Kode yang logic-nya kompleks atau melibatkan security workaround harus diberi komentar penjelasan.
  - Contoh: `// SECURITY: Using parameterized query to prevent SQLi (Ref: CWE-89)`

## 2. Format Log Mitigasi (Per Finding)
Gunakan format berikut untuk setiap temuan yang diselesaikan:

```markdown
### [Vulnerability Name] - [Severity: High/Medium/Low]
**ID Temuan**: (Jika ada)
**Status**: [Fixed / False Positive / Won't Fix]
**File**: `path/to/file.ext` (Line: 123)

**Analisis Root Cause**:
Jelaskan secara teknis mengapa celah ini ada.
> "Input user tidak disanitasi sebelum masuk ke fungsi `eval()`."

**Mitigasi (Code Change)**:
- [x] Sanitasi Input
- [x] Parameterized Query
- [x] Validasi Tipe Data
- [x] Update Dependency (jika perlu)

**Hasil Pre-Check (SAST)**:
- SonarQube: Pass (Clean Code, < 15 Cognitive Complexity)
- Snyk: Pass (No High Severity Vulnerabilities)

**Verifikasi & Bukti**:
- Command Test: `npm test tests/security_test.js`
- Hasil: "Passed" (Lampirkan screenshot/log jika diminta)
```

## 3. Git Commit Messages
Format commit message harus mengikuti standar **Conventional Commits** dengan scope security:
`security(component): [Short Description] - [Ref: Ticket-123]`

Contoh:
`security(auth): Fix SQL Injection on login endpoint`
`security(deps): Upgrade axios to v1.6.0 to fix CVE-2023-1234`

---
*Dokumentasi yang baik adalah bukti kerja profesional dan kunci audit keamanan.*
