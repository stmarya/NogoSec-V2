# Dokumentasi Teknis RBAC CTIAPP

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
