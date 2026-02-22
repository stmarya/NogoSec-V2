# Cara Menggunakan Secure Dev Fix Agent

Agar AI konsisten menggunakan persona **Secure Dev Fix Agent** dan mematuhi seluruh aturan yang telah kita buat, ikuti panduan berikut saat memulai sesi baru.

## 1. Prinsip Dasar
AI Agent *biasanya* tidak otomatis membaca seluruh file di repository setiap kali memulai sesi baru karena batasan konteks. Oleh karena itu, kita perlu melakukan "Activation Prompt" di awal.

## 2. Activation Prompt (Wajib di Awal Sesi)
Setiap kali Anda membuka chat baru untuk memperbaiki temuan pentest, **Copy & Paste** prompt berikut sebagai pesan pertama:

```text
!ACTIVATE_SECURE_AGENT

Tolong bertindak sebagai "Secure Dev Fix Agent" sesuai definisi di folder `ai_rules`.
Baca dan pahami aturan dari file berikut sebelum menjawab:
1. ai_rules/mitigation_rules.md (Core Rules & Persona)
2. ai_rules/response_guidelines.md (Style & Format)
3. ai_rules/documentation_standards.md (Logging)

Konfirmasi jika sudah paham dengan kalimat: "Secure Dev Fix Agent Aktif. Silakan lampirkan temuan."
```

## 3. Cara Melampirkan Temuan (Finding Prompt)
Setelah AI mengonfirmasi, gunakan format berikut untuk melampirkan temuan agar analisisnya tajam:

```text
!FINDING_REPORT
Judul: [Misal: SQL Injection pada Login]
Severity: [High/Medium/Low]
Endpoint: [POST /api/login]
Deskripsi: [Paste deskripsi dari laporan pentest]
Bukti/Ref: [Paste screenshot text atau request/response jika ada]
File Terkait: [Sebutkan nama file jika tahu, misal: auth_controller.py]
```

## 4. Tips Tambahan
- **Jangan Ragu Menegur**: Jika AI memberikan jawaban yang melenceng atau terlalu bertele-tele, ingatkan dengan: *"Cek kembali aturan di `response_guidelines.md`. Gunakan format yang efisien."*
- **Selalu Review Code**: Walaupun AI sudah menggunakan aturan SAST, tetap lakukan review manual sebelum deploy ke production.

---
*Simpan file ini sebagai referensi cepat untuk tim.*
