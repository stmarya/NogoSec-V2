// src/server.js
// Minimal Gemini Flash API untuk CTI App
// Endpoint utama: POST /generate-text

const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const axios = require("axios");

// Load .env
dotenv.config();

const app = express();

// ====== Konfigurasi dasar ======
const PORT = process.env.PORT || 4000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-1.5-flash";

if (!GEMINI_API_KEY) {
  console.error("[FATAL] GEMINI_API_KEY belum di-set di .env");
  process.exit(1);
}

// Middleware
app.use(cors());
app.use(express.json());

// ====== Healthcheck ======
app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    model: GEMINI_MODEL,
    service: "cti-gemini-flash-api",
  });
});

// ====== Endpoint utama: /generate-text ======
// Kontrak disesuaikan dengan backend FastAPI (llm_client.py):
// - Request body: { "prompt": "...", "maxTokens": 1500 }
// - Response body: { "text": "hasil generasi" }
app.post("/generate-text", async (req, res) => {
  const { prompt, maxTokens } = req.body || {};

  if (!prompt || typeof prompt !== "string") {
    return res.status(400).json({
      error: "Field 'prompt' wajib diisi dan harus berupa string.",
    });
  }

  const maxOutputTokens =
    typeof maxTokens === "number" && maxTokens > 0 && maxTokens <= 4000
      ? maxTokens
      : 1500;

  // Payload sesuai API Gemini generative language v1beta
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;

  const payload = {
    contents: [
      {
        parts: [
          {
            text: prompt,
          },
        ],
      },
    ],
    generationConfig: {
      maxOutputTokens,
      temperature: 0.4,
    },
  };

  try {
    const response = await axios.post(url, payload, {
      headers: {
        "Content-Type": "application/json",
      },
      timeout: 90_000,
    });

    const data = response.data;

    // Ambil teks dari candidates[0].content.parts[*].text
    const candidates = data.candidates || [];
    const first = candidates[0] || {};
    const content = first.content || {};
    const parts = content.parts || [];

    const text =
      parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("")
        .trim() || "";

    if (!text) {
      console.error("[ERROR] Response Gemini tidak mengandung teks:", data);
      return res.status(502).json({
        error: "Gemini tidak mengembalikan teks yang valid.",
        raw: data,
      });
    }

    // Penting: backend FastAPI mencari key "text" / "content" / "generated_text"
    // Kita set "text" agar langsung ketemu.
    return res.json({
      text,
    });
  } catch (err) {
    console.error("[ERROR] Gagal memanggil Gemini:", err?.message || err);

    // Kalau ada response dari Gemini, log juga sedikit
    if (err.response) {
      console.error(
        "[ERROR] Gemini response status:",
        err.response.status,
        err.response.data
      );
    }

    return res.status(500).json({
      error: "Gagal memanggil layanan Gemini",
      detail: err?.message || String(err),
    });
  }
});

// ====== Start server ======
app.listen(PORT, () => {
  console.log(
    `✅ cti-gemini-flash-api berjalan di http://localhost:${PORT} (model: ${GEMINI_MODEL})`
  );
});
