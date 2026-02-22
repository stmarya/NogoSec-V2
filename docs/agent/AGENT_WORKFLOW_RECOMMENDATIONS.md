# Rekomendasi Alur & Fitur "Add Agent"

Dokumen ini merangkum rekomendasi teknis dan UX untuk fitur **Add Agent** di NogoSec, dengan fokus pada keamanan (Secure Registration) dan kemudahan penggunaan (User Experience).

## 1. Metode Kerja (Working Method)

Saat ini, sistem mendukung dua metode. Kami sangat menyarankan untuk beralih sepenuhnya ke **Metode B**.

### A. Legacy (Tidak Disarankan)
*   **Cara Kerja**: Agent didaftarkan menggunakan `Tenant ID` (misal: `1` atau UUID).
*   **Kelemahan**: Jika seseorang mengetahui Tenant ID, mereka bisa mendaftarkan agent palsu/rogue ke tenant tersebut tanpa otorisasi.
*   **Status**: Deprecated.

### B. Secure Token (Sangat Disarankan - TARGET IDEAL)
*   **Cara Kerja**:
    1.  Admin membuka menu "Add Agent".
    2.  Backend men-generate **One-Time / Short-Lived Token** (JWT) yang berisi `tenant_id`, `expiry` (misal 1 jam), dan signature valid.
    3.  Admin menjalankan script dengan token ini: `python agent.py --token <JWT>`.
    4.  Agent mengirim token ke backend saat registrasi.
    5.  Backend memvalidasi token. Jika valid, agent otomatis masuk ke status `pending_approval` (atau `active` jika kebijakan mengizinkan).
*   **Keunggulan**: Aman, Time-bound (kadaluarsa jika tidak dipakai), dan Revocable.

## 2. Alur Kerja (Workflow)

Berikut adalah alur ideal untuk User (Admin) melakukan penambahan Agent:

1.  **Buka Modal Deployment**:
    *   User klik tombol **"Deploy New Agent"**.
    *   Modal terbuka. Frontend *otomatis* request ke API `/api/agents/token` untuk mendapatkan token baru.
    
2.  **Pilih Platform**:
    *   User memilih OS: **Windows**, **Linux**, atau **macOS**.
    *   Tampilan command berubah sesuai OS (Powershell vs Bash).

3.  **Salin Command (One-Liner)**:
    *   Tampilkan command siap pakai yang sudah menyertakan token.
    *   Contoh Linux:
        ```bash
        curl -sL http://api.nogosec.id/d/linux | sudo python3 - --token eyJhb... --group default
        ```
    *   Contoh Windows:
        ```powershell
        iwr http://api.nogosec.id/d/win -OutFile agent.py; python agent.py --token eyJhb...
        ```

4.  **Eksekusi di Target**:
    *   User paste command di terminal server target.
    *   Agent download, install dependency, dan register.

5.  **Verifikasi & Approval**:
    *   Di dashboard NogoSec, agent baru muncul dengan status **Pending** (warna Oranye).
    *   Admin klik tombol **Approve** (Centang) untuk mengaktifkan agent.
    *   Status berubah jadi **Active** (Hijau).

## 3. Fitur Ideal di Page "Add Agent"

Untuk mencapai pengalaman "Premium" dan "Wowed", fitur berikut harus ada di Frontend (`DeployAgentModal.jsx`):

### A. Dynamic Token Generation
*   Setiap kali modal dibuka, generate token baru yang unik.
*   Tampilkan **Expiry Timer** (misal: "Token valid for 59:30").
*   Tombol "Generate New Token" jika token kadaluarsa.

### B. Smart Command Builder
*   **Tab OS**: Icon besar untuk Windows/Linux/Mac.
*   **Input Group**: Field optional untuk menentukan group agent (default: `default`).
*   **Copy Button**: Tombol besar dengan feedback visual (icon centang, animasi "Copied!").

### C. Visual Feedback
*   Berikan instruksi visual singkat (step-by-step numbers).
*   Gunakan font *Monospace* yang jelas untuk blok kode.
*   Warna syntax highlighting untuk command.

### D. Advanced Options (Collapsible)
*   Sembunyikan opsi jarang dipakai seperti `Server URL` (seharusnya auto-detect dari environment) atau `Proxy Settings` dalam menu "Advanced".

---

## Rencana Implementasi Selanjutnya

Jika Anda setuju dengan rekomendasi ini, langkah selanjutnya adalah:

1.  **Update Frontend**: Modifikasi `DeployAgentModal.jsx` untuk memanggil endpoint `/api/agents/token`.
2.  **Integrasi Token**: Ubah logic generate command untuk menggunakan flag `--token` alih-alih `--tenant`.
3.  **Hapus Legacy ID**: Sembunyikan field "Tenant ID" dari UI karena sudah tergantikan oleh token yang lebih aman.
