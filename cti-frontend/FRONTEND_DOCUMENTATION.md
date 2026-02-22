# CTIAPP Frontend Documentation

**[DOKUMENTASI INI TELAH DIPINDAHKAN KE FOLDER /docs/FRONTEND_DOCUMENTATION.md]**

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

- `services/api.js`: Wrapper API utama (fetchAssets, fetchCVEs, dsb).
- `services/auth.js`: Login, logout, token management, Google OAuth.
- `services/rbac.js`: Fetch RBAC data dari backend.
- `services/intel.js`, `leaks.js`, `leaksApi.js`: Integrasi API khusus (threat intel, leaks).

### Komponen Reusable (UI/UX)

- `components/PrivateRoute.jsx`: Proteksi route berbasis permission/role.
- `components/Modal`, `Drawer`, `Table`, `Chart`, `Toast`, dsb: Komponen UI reusable.
- `components/Sidebar.jsx`, `TopBar.jsx`, `ThemeToggle.jsx`: Navigasi dan kontrol global.

### Halaman Utama (Pages)

- `pages/Dashboard.jsx`: Dashboard utama, metrik, chart, summary.
- `pages/AssetManagement.jsx`: CRUD asset, tabel, filter, detail drawer.
- `pages/CveUpdates.jsx`, `CveSearch.jsx`, `CveDetail.jsx`: Pencarian, detail, update CVE.
- `pages/OsintLeaks.jsx`: Manajemen dan analisa data leaks.
- `pages/UserManagement.jsx`: CRUD user, role, permission.
- `pages/Report.jsx`, `Notifications.jsx`, `Reputation/`: Laporan, notifikasi, reputasi.
- `pages/login.jsx`, `register.jsx`, `Logout.jsx`, `PreSignup.jsx`: Autentikasi, onboarding user.

### Utility & Helper

- `lib/http.js`, `patchFetch.js`: Helper fetch API, patching, error handling.
- `utils/`: Utility untuk clipboard, date, geo, normalizer, dsb.

### Testing & Quality

- `App.test.js`, `setupTests.js`: Unit test dan setup testing environment.

---

**Catatan:**
Struktur di atas modular, reusable, dan mengikuti best practice React modern. Jadikan referensi untuk onboarding, pengembangan fitur, dan debugging. Jika butuh penjelasan kode/file tertentu, silakan minta detail lebih lanjut.

---

## 14. Appendix: File-by-File Analysis

Bagian ini memberikan deskripsi terstruktur dan komprehensif mengenai setiap folder dan file utama pada frontend CTIAPP. Tujuannya agar tim mudah memahami peran, alur, dan dependensi antar bagian.

### 1. Entry Points & Global Config

- **`index.js`**: Titik masuk aplikasi React. Melakukan inisialisasi context global (dark mode, loading, RBAC) dan me-render komponen utama `App` ke DOM.
- **`App.js`**: Pusat routing aplikasi. Mendefinisikan seluruh route utama, proteksi route (via `PrivateRoute`), dan layout global (misal: sidebar, topbar).
- **`index.css`**: Import Tailwind CSS dan custom styling global. Menjamin konsistensi tampilan di seluruh aplikasi.
- **`package.json`**: Daftar dependensi, script build/dev, linting, dan konfigurasi proxy ke backend.
- **`.env`**: Konfigurasi environment (API base URL, Google OAuth, dsb) agar mudah diubah tanpa edit kode.

### 2. Context & State Management

- **`context/LoadingContext.jsx`**: Menyediakan global loading state (spinner, overlay) yang bisa diakses seluruh komponen.
- **`context/DarkModeContext.jsx`**: Mengelola state dark mode/theme, serta persistensinya di localStorage.
- **`context/RBACContext.jsx`**: Menyimpan dan mengelola RBAC (role, permissions) user, serta menyediakan fungsi refresh RBAC dari backend.

### 3. API & Service Layer

- **`services/api.js`**: Wrapper utama untuk komunikasi API ke backend. Berisi fungsi-fungsi seperti `fetchAssets`, `fetchCVEs`, dsb, dengan penanganan error dan token otomatis.
- **`services/auth.js`**: Seluruh logic autentikasi: login, logout, penyimpanan token JWT, Google OAuth, dan validasi session.
- **`services/rbac.js`**: Mengambil data RBAC user dari backend.
- **`services/intel.js`, `leaks.js`, `leaksApi.js`**: Integrasi API khusus untuk threat intelligence, data leaks, dsb.

### 4. Komponen Reusable (UI/UX)

- **`components/PrivateRoute.jsx`**: Komponen proteksi route berbasis permission/role. Hanya user dengan permission tertentu yang bisa mengakses route terkait.
- **`components/Modal`, `Drawer`, `Table`, `Chart`, `Toast`, dsb**: Komponen UI reusable untuk berbagai kebutuhan (dialog, tabel, chart, notifikasi, dsb).
- **`components/Sidebar.jsx`, `TopBar.jsx`, `ThemeToggle.jsx`**: Navigasi utama, topbar, dan kontrol global (misal: dark mode toggle).

### 5. Halaman Utama (Pages)

- **`pages/Dashboard.jsx`**: Dashboard utama, menampilkan metrik, chart, dan summary data penting.
- **`pages/AssetManagement.jsx`**: Manajemen asset (CRUD), tabel, filter, dan detail drawer.
- **`pages/CveUpdates.jsx`, `CveSearch.jsx`, `CveDetail.jsx`**: Pencarian, detail, dan update data CVE.
- **`pages/OsintLeaks.jsx`**: Manajemen dan analisa data leaks (OSINT).
- **`pages/UserManagement.jsx`**: CRUD user, role, dan permission.
- **`pages/Report.jsx`, `Notifications.jsx`, `Reputation/`**: Laporan, notifikasi, dan reputasi.
- **`pages/login.jsx`, `register.jsx`, `Logout.jsx`, `PreSignup.jsx`**: Autentikasi, pendaftaran, dan onboarding user.

### 6. Utility & Helper

- **`lib/http.js`, `patchFetch.js`**: Helper untuk fetch API, patching, dan penanganan error secara konsisten di seluruh aplikasi.
- **`utils/`**: Utility untuk clipboard, date, geo, normalizer, dsb. Membantu logika transformasi data dan interaksi user.

### 7. Testing & Quality

- **`App.test.js`, `setupTests.js`**: Unit test dan setup testing environment menggunakan Jest & React Testing Library. Menjamin kualitas dan stabilitas aplikasi.

---

**Catatan:**
Setiap file/folder di atas didesain modular, reusable, dan mengikuti best practice React modern. Dokumentasi ini dapat dijadikan referensi onboarding, pengembangan fitur baru, maupun debugging. Jika butuh penjelasan kode/file tertentu, silakan minta detail lebih lanjut.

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

---

## 1. Overview

**Rumusan Analisa:**

- Apa tujuan utama frontend CTIAPP?
- Siapa pengguna utamanya dan kebutuhan user journey?
- Apa keunggulan arsitektur FE dibanding aplikasi lain?

Frontend CTIAPP dibangun dengan React, mengutamakan modularitas, integrasi API yang aman, manajemen state terpusat, serta UI modern berbasis Tailwind CSS. Mendukung autentikasi JWT, Google OAuth, RBAC, dan siap untuk pengembangan kolaboratif.

---

## 2. Architecture & Technology Stack

**Rumusan Analisa:**

- Framework/library utama apa yang digunakan?
- Bagaimana pola arsitektur (SPA, modular, dsb)?
- Apa saja dependensi penting dan fungsinya?

- **Framework:** React 19, React Router v6
- **State Management:** Context API (RBAC, Loading, DarkMode)
- **Styling:** Tailwind CSS, custom CSS
- **API Client:** fetch/axios (custom wrapper di `services/api.js`)
- **Testing:** Jest, React Testing Library
- **Build Tool:** CRACO, React Scripts
- **Other:** Framer Motion, Recharts, Headless UI, Heroicons

---

## 3. Project Structure

**Rumusan Analisa:**

- Bagaimana struktur folder/file utama frontend?
- Apa peran setiap folder utama (components, context, pages, dsb)?

```
cti-frontend/
	src/
		App.js, App.test.js, index.js, index.css
		components/      # Komponen UI reusable (PrivateRoute, Modal, Table, dsb)
		context/         # Context API (RBAC, Loading, DarkMode)
		layouts/         # Layout utama (MainLayout, dsb)
		lib/             # Helper/utility (patchFetch, http, dsb)
		pages/           # Halaman utama (Dashboard, Asset, CVE, Login, dsb)
		services/        # API client, auth, RBAC, dsb
		styles/          # Custom CSS
		utils/           # Helper utilitas
	public/
		index.html, login.html
	package.json, tailwind.config.js, .env
```

---

## 4. Configuration & Environment

**Rumusan Analisa:**

- ENV apa saja yang digunakan FE dan fungsinya?
- Bagaimana cara setup environment FE?

### ENV Variables Table

| Variable                      | Description                          | Example Value                         |
| ----------------------------- | ------------------------------------ | ------------------------------------- |
| REACT_APP_API_BASE_URL        | Backend API base URL                 | https://platform.nogo.id/api          |
| REACT_APP_GOOGLE_CLIENT_ID    | Google OAuth client ID               | ...apps.googleusercontent.com         |
| REACT_APP_GOOGLE_REDIRECT_URI | Google OAuth redirect URI (optional) | https://platform.nogo.id/oauth2/callback |

---

## 5. API Integration

**Rumusan Analisa:**

- Bagaimana FE mengkonsumsi endpoint backend?
- Apakah ada service layer khusus untuk API?
- Bagaimana pengelolaan error dan auth token pada request?

- Semua komunikasi ke backend melalui `services/api.js` dan `services/auth.js`.
- API base URL diambil dari ENV, fallback ke origin:8000.
- Contoh pemanggilan API:

```js
import { fetchAssets } from "../services/api";
const assets = await fetchAssets();
```

- Auth token (JWT) otomatis disisipkan jika tersedia.
- Error dari backend di-handle dan ditampilkan ke user.

---

## 6. State & Auth Management

**Rumusan Analisa:**

- Bagaimana FE mengelola autentikasi (JWT, Google OAuth)?
- Bagaimana proteksi route dan RBAC diimplementasikan?
- Apakah ada state global lain (loading, dark mode)?

- **Auth:**
  - JWT disimpan di localStorage/sessionStorage.
  - Google OAuth didukung via Google Identity Services.
  - Fungsi utama: `isAuthed()`, `saveAuth()`, `logout()` di `services/auth.js`.
- **RBAC:**
  - Context `RBACContext` memuat role & permissions user.
  - Komponen `PrivateRoute` membatasi akses halaman/fitur sesuai permission.
- **Global State:**
  - Loading state (`LoadingContext`), dark mode (`DarkModeContext`).

---

## 7. Main Components & Routing

**Rumusan Analisa:**

- Apa saja komponen/page utama FE?
- Bagaimana routing diatur dan diproteksi?
- Apakah ada komponen reusable yang krusial?

- **Routing:**
  - Menggunakan `react-router-dom` v6.
  - Semua route utama didefinisikan di `App.js`.
  - Proteksi route dengan `PrivateRoute`:

```jsx
<Route element={<PrivateRoute requireAny={["asset.read"]} />}>
  <Route path="/assets" element={<AssetManagement />} />
</Route>
```

- **Pages utama:**
  - Dashboard, AssetManagement, CveUpdates, OsintLeaks, UserManagement, Report, Login, Register, Logout, PreSignup, Reputation, Notifications.
- **Komponen reusable:**
  - Modal, Table, Chart, Drawer, Card, dsb.

---

## 8. UI/UX & Styling

**Rumusan Analisa:**

- Framework CSS/komponen apa yang digunakan?
- Apakah ada custom theme, dark mode, dsb?
- Bagaimana FE memastikan UI konsisten dan responsif?

- **Tailwind CSS** sebagai framework utama (lihat `tailwind.config.js`).
- Custom theme: dark mode via `DarkModeContext`.
- Komponen Headless UI & Heroicons untuk aksesibilitas & ikonografi.
- Responsive layout diatur dengan utility Tailwind.

---

## 9. Error Handling & Feedback

**Rumusan Analisa:**

- Bagaimana FE menampilkan error dari backend?
- Apakah ada notifikasi, loading state, dsb?

- Error dari backend ditangani di service layer dan ditampilkan via notifikasi/toast atau alert.
- Loading state global diatur via `LoadingContext`.
- Contoh pola error response:

```js
try {
  await fetchAssets();
} catch (err) {
  setError(err.message || "Gagal memuat data");
}
```

---

## 10. Testing & Quality

**Rumusan Analisa:**

- Apakah ada unit test, integration test, e2e test?
- Tools apa yang digunakan untuk testing dan linting?

- **Unit & integration test:**
  - Menggunakan Jest & React Testing Library (`App.test.js`, `setupTests.js`).
- **Linting:**
  - ESLint config di `package.json`.
- **Manual QA:**
  - Cek integrasi API, proteksi route, dan UI responsif.

---

## 11. Build & Deployment

**Rumusan Analisa:**

- Bagaimana proses build dan deployment FE?
- Apakah ada konfigurasi khusus (env, proxy, CI/CD)?

- **Build:**
  - `npm run build` (menggunakan CRACO untuk custom config)
- **Dev:**
  - `npm start` atau `npm run dev`
- **Deployment:**
  - Output build di `build/`, siap untuk di-serve via Nginx/Apache/Netlify.
- **Proxy:**
  - Proxy ke backend diatur di `package.json` (`proxy` field).

---

## 12. Accessibility & Responsiveness

**Rumusan Analisa:**

- Apakah FE sudah responsif dan ramah aksesibilitas?
- Komponen/utility apa yang membantu aksesibilitas?

- Layout dan komponen sudah responsif (mobile-first, utility Tailwind).
- Komponen Headless UI membantu aksesibilitas (keyboard navigation, dsb).
- Warna dan kontras diuji untuk dark/light mode.

---

## 13. Best Practice & Contribution

**Rumusan Analisa:**

- Apa pedoman kontribusi, code style, dan dokumentasi FE?
- Bagaimana best practice pengembangan dan kolaborasi FE?

- Ikuti struktur folder dan penamaan yang konsisten.
- Gunakan Context API untuk state global, hindari prop drilling.
- Pisahkan logic API di `services/`, komponen UI di `components/`.
- Tambahkan test untuk komponen/page baru.
- Dokumentasikan komponen/fitur baru di README atau file ini.

---

**Dokumentasi ini dihasilkan berdasarkan analisa kode frontend CTIAPP per Oktober 2025. Silakan update jika ada perubahan arsitektur, dependensi, atau workflow.**
