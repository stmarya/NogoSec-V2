# Dokumentasi Teknis RBAC CTIAPP

**[DOKUMENTASI INI TELAH DIPINDAHKAN KE FOLDER /docs/RBAC_TECH_DOC.md]**

## 1. Overview

RBAC (Role-Based Access Control) di CTIAPP mengatur akses user berdasarkan role dan permission slug. Implementasi ini memastikan keamanan, atomicity, dan sinkronisasi antara frontend dan backend.

---

## 2. Arsitektur RBAC

### Frontend

- **RBACContext.jsx**: Menyimpan state global RBAC (user, role, permissions).
- **Optimistic Cache Render**: Render awal menggunakan cache, lalu sinkronisasi dengan fetch RBAC terbaru.
- **Atomic Fetch/Refresh**: Fungsi `fetchRBAC` di `rbac.js` memastikan request RBAC berjalan atomik, mencegah race condition.
- **Strict Permission Check**: Komponen seperti Sidebar dan PrivateRoute hanya menggunakan RBAC context, tanpa fallback ke cache atau bypass.
- **Fallback UI**: Spinner/skeleton digunakan saat RBAC belum siap, tidak ada fallback ke role/permission default.

### Backend

- **Endpoint `/auth/rbac-me`**: Mengembalikan user, role, dan permission slug yang sudah dinormalisasi.
- **Google OAuth**: Endpoint `/api/auth/google` (POST) untuk login Google, mengembalikan access_token yang digunakan untuk fetch RBAC.

---

## 3. Flow RBAC

1. **Login** → Simpan token → Fetch RBAC → Render menu/route sesuai permission.
2. **Logout** → Clear token → Refresh RBAC → Render menu/route sebagai viewer.
3. **Google Login** → POST `/api/auth/google` → Simpan token → Fetch RBAC.

---

## 4. Sinkronisasi & Keamanan

- **Timing**: Render menu/route hanya terjadi setelah RBAC context siap.
- **Token Management**: Token dikelola atomik di local/session storage.
- **Refresh RBAC**: Setelah login/logout, RBAC selalu di-refresh sebelum navigasi.

---

## 5. Audit & Best Practice

- **Race Condition**: Tidak ditemukan race condition pada fetch RBAC maupun render menu/route.
- **Celah Permission**: Tidak ada fallback/bypass permission. Semua akses divalidasi strict.
- **Keamanan Refresh Token**: Token dan RBAC di-refresh atomik.

---

## 6. Endpoint Terkait

- `POST /api/auth/login` — Login utama
- `POST /api/auth/google` — Login Google OAuth
- `GET /api/auth/me` — Info user
- `GET /auth/rbac-me` — RBAC info (role, permissions)

---

## 7. Diagram Alur

```
[Login/Google Login] → [Simpan Token] → [Fetch RBAC] → [Render Menu/Route]
[Logout] → [Clear Token] → [Refresh RBAC] → [Render Menu/Route Viewer]
```

---

## 8. Catatan

- Semua logic RBAC frontend terpusat di context.
- Fetch RBAC atomic, mencegah race condition dan duplikasi.
- Permission check di menu/route strict, tidak ada fallback default.
- Token dan RBAC di-refresh atomik setelah login/logout.
- Endpoint Google OAuth sudah tersedia dan terhubung dengan RBAC.

---

## 9. Referensi File

- Frontend: `src/context/RBACContext.jsx`, `src/services/rbac.js`, `src/components/Sidebar.jsx`, `src/components/PrivateRoute.jsx`, `src/App.js`, `src/pages/login.jsx`, `src/services/auth.js`
- Backend: `app/routes/auth.py`, `app/routes/auth_google.py`, `app/routes/rbac_test.py`, `main.py`

---

## 10. Kontak & Maintainer

- Tim Dev CTIAPP
- Owner repo: kres-dev
