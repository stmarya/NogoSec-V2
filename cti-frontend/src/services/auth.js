// =======================================
// File: src/services/auth.js
// FINAL — Auth client (access token in storage, refresh token in HttpOnly cookie)
// - Exports API_BASE (back-compat for older imports)
// - login uses x-www-form-urlencoded (OAuth2PasswordRequestForm compatible)
// - login supports MFA step-1 (mfa_required) WITHOUT requiring access_token
// - refresh uses cookie-based POST /api/auth/refresh
// - tenant selection helpers
// - MFA challenge helpers auto-persist access_token when returned
//
// FIXES:
// - ✅ getToken() returns STRING (prevents "Bearer [object Object]")
// - ✅ MFA endpoints match backend prefix: /api/auth/mfa/* (per auth_mfa.py)
// - ✅ Back-compat: getTokenObject() returns {access_token} if some legacy code needs it
// =======================================

import {
  API_BASE,
  request,
  writeToken,
  readToken,
  clearAuthStorage,
  beginAuthShutdown,
  getSelectedTenant,
  setSelectedTenant,
  decryptResponse,
} from "./api";

import FilterStorage from "../utils/FilterStorage";

// Back-compat: some modules import API_BASE from "../services/auth"
export { API_BASE, getSelectedTenant, setSelectedTenant };

// ---------- Token helpers ----------
// IMPORTANT: return STRING token (safe for Authorization header)
export function getToken() {
  return String(readToken() || "").trim();
}

// Back-compat: if any older code expects { access_token }
export function getTokenObject() {
  const access_token = getToken();
  return { access_token };
}

export function setAccessToken(token, { persist = false } = {}) {
  writeToken(token, { persist });
}

export function logoutLocal() {
  clearAuthStorage();
  FilterStorage.clearAll(); // Clear all filter state on logout
}

// ---------- Small internal helper ----------
function extractAccessToken(data) {
  return data?.access_token || data?.token || data?.accessToken || "";
}

function persistIfToken(data, { persist = false } = {}) {
  const token = String(extractAccessToken(data) || "").trim();
  if (token) setAccessToken(token, { persist });
  return token;
}

// ---------- Auth endpoints ----------
export async function login(
  username,
  password,
  { persist = false, captchaToken = "" } = {},
) {
  const u = String(username || "").trim();
  const p = String(password || "");
  if (!u || !p) throw new Error("Missing credentials");

  // OAuth2PasswordRequestForm expects x-www-form-urlencoded
  const form = new URLSearchParams();
  form.set("username", u);
  form.set("password", p);

  if (captchaToken) form.set("captcha", captchaToken);

  const headers = { "Content-Type": "application/x-www-form-urlencoded" };

  const data = await request("/api/auth/login", {
    method: "POST",
    headers,
    body: form.toString(),
    timeoutMs: 20000,
  });

  // ✅ IMPORTANT: allow MFA step-1 response (no access token yet)
  // Expected response: { mfa_required: true, mfa_token: "...", methods: [...] }
  if (data?.mfa_required) return data;

  // Normal login must provide access_token
  const token = persistIfToken(data, { persist });
  if (!token) throw new Error("Missing access_token from login response");

  return data;
}

export async function refreshAccessToken() {
  // refresh token is HttpOnly cookie → just POST with credentials include (handled by request)
  const data = await request("/api/auth/refresh", {
    method: "POST",
    timeoutMs: 20000,
  });

  // refresh biasanya jangan dipersist ke localStorage (lebih aman session)
  persistIfToken(data, { persist: false });
  return data;
}

export async function logout({ all_sessions = false } = {}) {
  beginAuthShutdown("logout");
  try {
    await request(`/api/auth/logout`, {
      method: "POST",
      params: all_sessions ? { all_sessions: "true" } : undefined,
    });
  } finally {
    logoutLocal();
  }
}

export function isLoggedIn() {
  return !!readToken();
}

// Back-compat: alias isAuthed to isLoggedIn
export const isAuthed = isLoggedIn;

export async function me() {
  const data = await request("/api/auth/me", { method: "GET" });
  return decryptResponse(data);
}

export async function rbacMe() {
  const data = await request("/api/auth/rbac-me", { method: "GET" });
  return decryptResponse(data);
}

export async function meTenants() {
  const data = await request("/api/auth/me-tenants", { method: "GET" });
  return decryptResponse(data);
}

// === MFA Functions ===
// Backend router prefix: /api/auth/mfa (see backend/app/routes/auth_mfa.py)
export async function challengeTotp(mfa_token, code, { persist = true } = {}) {
  const data = await request("/api/auth/mfa/challenge/totp", {
    method: "POST",
    body: { mfa_token, code },
    timeoutMs: 20000,
  });

  persistIfToken(data, { persist });
  return data;
}

export async function challengeBackup(
  mfa_token,
  code,
  { persist = true } = {},
) {
  const data = await request("/api/auth/mfa/challenge/backup-code", {
    method: "POST",
    body: { mfa_token, code },
    timeoutMs: 20000,
  });

  persistIfToken(data, { persist });
  return data;
}

// === Missing / Legacy Helpers (Restored) ===

/**
 * Persist authentication data (access token).
 * @param {Object} data - response from login/register (contains access_token)
 * @param {boolean} remember - if true, persist to localStorage
 */
export function saveAuth(data, remember = false) {
  // Keep legacy behavior: only persist if token exists
  const token = persistIfToken(data, { persist: !!remember });
  return token;
}

/**
 * Alias for legacy logout imports (e.g. from Logout.jsx)
 */
export const apiLogout = logout;

/**
 * Register a new user
 * @param {Object} payload - { username, email, password, name? }
 */
export async function register(payload, { persist = true } = {}) {
  const data = await request("/api/auth/register", {
    method: "POST",
    body: payload,
  });
  // some backends auto-login on register. If yours does, this keeps it compatible:
  persistIfToken(data, { persist });
  return data;
}

/**
 * Login with Google ID token
 * @param {string} id_token - credential from Google GIS
 */
export async function loginWithGoogle(id_token, { persist = true } = {}) {
  const data = await request("/api/auth/google", {
    method: "POST",
    body: { id_token },
  });
  persistIfToken(data, { persist });
  return data;
}
