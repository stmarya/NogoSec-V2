// ==========================
// FILE: src/components/report/api.js
// ==========================
// Resolusi API_BASE yang lebih tangguh:
// - Jika REACT_APP_API_BASE / REACT_APP_API_URL diset → gunakan itu
// - Jika frontend di port 3000 → tebak dev backend di :8000
// - Selain itu → default ke origin saat ini
export const getDefaultApiBase = () => {
  if (typeof window === "undefined") return "https://platform.nogo.id/api";
  const { protocol, hostname, port } = window.location;
  if (hostname === "platform.nogo.id") return "https://platform.nogo.id/api";
  if (port === "3000") return `${protocol}//${hostname}:8000`;
  const portPart = port ? `:${port}` : "";
  return `${protocol}//${hostname}${portPart}`;
};

export const API_BASE =
  process.env.REACT_APP_API_BASE ||
  process.env.REACT_APP_API_URL ||
  getDefaultApiBase();

export const qs = (params = {}) => {
  const s = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") s.append(k, v);
  });
  const q = s.toString();
  return q ? `?${q}` : "";
};

export const safeJSON = async (res) => {
  try {
    return await res.json();
  } catch {
    return null;
  }
};

export const fmtDate = (d) => new Date(d).toLocaleString();

export const PIE_COLORS = [
  "#6366F1",
  "#22C55E",
  "#F97316",
  "#EF4444",
  "#A855F7",
  "#06B6D4",
  "#EAB308",
];

// CSV helper — escape newline agar tidak merusak literal string
export const joinCSV = (rows) => rows.join("\n");

// Wrapper fetch dengan error yang lebih informatif + timeout opsional
export async function fetchJSON(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(
        `HTTP ${res.status} ${res.statusText} — ${text?.slice(0, 180)}`
      );
    }
    const data = await res.json().catch(() => null);
    return data;
  } catch (e) {
    // Network/CORS/Abort → seragamkan pesan
    throw new Error(
      `Failed to fetch ${url} — ${
        e?.name === "AbortError" ? "request timeout" : e?.message || e
      }`
    );
  } finally {
    clearTimeout(t);
  }
}

// ==========================
// Dev tests (opt-in): set window.__RUN_REPORT_UI_TESTS__ = true
// ==========================
if (typeof window !== "undefined" && window.__RUN_REPORT_UI_TESTS__) {
  console.assert(qs({ a: 1, b: "" }) === "?a=1", "qs should skip empty values");
  console.assert(
    qs({ a: 1, b: undefined, c: null, d: 0 }) === "?a=1&d=0",
    "qs should include 0 and skip undefined/null"
  );
  console.assert(
    joinCSV(["a", "b", "c"]) === "a\nb\nc",
    "joinCSV should join with \n newlines"
  );
  console.assert(
    Array.isArray(PIE_COLORS) && PIE_COLORS.length >= 5,
    "PIE_COLORS should have at least 5 colors"
  );
  const nowIso = new Date().toISOString();
  console.assert(
    typeof fmtDate(nowIso) === "string" && fmtDate(nowIso).length > 0,
    "fmtDate returns localized string"
  );
}
