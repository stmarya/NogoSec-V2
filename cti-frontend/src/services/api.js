// =============================
// File: src/services/api.js
// FINAL — Unified API Client (STRICT /api) + optional compat (toggle)
// - Robust base join (prevents /api/api duplication)
// - Auth token storage normalization (access_token/token/accessToken)
// - 401 handling: single refresh attempt (cookie-based) then fail-closed redirect
// - Privacy hardening: tenant/client identifiers are stripped from URL query + headers by default
// - Taxonomy caching (single-flight + TTL + ETag)
// - Notifications SSE helper
// - CVE endpoints standardized to /api/cves/*
// - resolveThumbUrl() fixes /public → /static mapping
// - OSINT namespace (articles list / regenerate / publish)
// - ✅ FIX: auth endpoint detection supports /api/auth/* (+legacy /auth/*)
// - ✅ FIX: reports/intel/suggest standardized to /api/*
// - ✅ NEW: STRICT_API toggle via REACT_APP_STRICT_API (default: true)
// - ✅ FIX (2026-01): Header normalization (avoid Authorization duplicates)
// - ✅ FIX (2026-01): DEL supports optional body (and no opts override of params/body)
// - ✅ SECURITY FIX (2026-01): SAFE ERROR HANDLING (no method/url/stack leaked via err.message)
// =============================

// Tenant helpers moved here to avoid circular dependency
const TENANT_KEY = "selected_tenant";

let _joseModulePromise = null;
let _jwePrivateKey = null;
let _jwePublicJwk = null;
let _jweReady = false;
let _jweRegisterPromise = null;

async function getJoseModule() {
  if (!_joseModulePromise) {
    _joseModulePromise = import("jose");
  }
  return _joseModulePromise;
}

function isJweProtectedPath(path = "") {
  const p = String(path || "");
  return (
    /\/api\/auth\/(rbac-me|me-tenants)(\/|$)/i.test(p) ||
    /\/api\/users\/me\/settings(\/|$)/i.test(p) ||
    /\/users\/me\/settings(\/|$)/i.test(p)
  );
}

async function ensureClientJweKeyPair() {
  if (_jwePrivateKey && _jwePublicJwk) return;

  const keyPair = await crypto.subtle.generateKey(
    {
      name: "RSA-OAEP",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["encrypt", "decrypt"],
  );

  _jwePrivateKey = keyPair.privateKey;
  _jwePublicJwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  _jwePublicJwk.use = "enc";
  _jwePublicJwk.alg = "RSA-OAEP-256";
}

async function registerClientJweKey(token) {
  const tok = String(token || "").trim();
  if (!tok || _authShutdown) return false;

  await ensureClientJweKeyPair();

  const url = joinBase(API_BASE, "/api/auth/session/bootstrap-key");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${tok}`,
    },
    credentials: "include",
    body: JSON.stringify({ jwk: _jwePublicJwk }),
  });

  if (!res.ok) {
    _jweReady = false;
    throw new Error("Failed to register client JWE key");
  }

  _jweReady = true;
  return true;
}

async function ensureJweReady(path, token) {
  if (!isJweProtectedPath(path)) return;
  if (_jweReady) return;
  if (!token || _authShutdown) return;

  if (!_jweRegisterPromise) {
    _jweRegisterPromise = registerClientJweKey(token).finally(() => {
      _jweRegisterPromise = null;
    });
  }
  await _jweRegisterPromise;
}

export async function decryptResponse(data) {
  if (data && data.enc) {
    try {
      if (!_jwePrivateKey) {
        throw new Error("Client JWE private key is not initialized");
      }

      const jose = await getJoseModule();
      const { plaintext } = await jose.compactDecrypt(
        String(data.enc),
        _jwePrivateKey,
      );
      return JSON.parse(new TextDecoder().decode(plaintext));
    } catch {
      throw new Error("Failed to decrypt secure response");
    }
  }
  return data;
}

export function setSelectedTenant(t) {
  try {
    if (!t) {
      localStorage.removeItem(TENANT_KEY);
      return;
    }
    localStorage.setItem(TENANT_KEY, JSON.stringify(t));
  } catch {
    // ignore
  }
}

export function getSelectedTenant() {
  try {
    const raw = localStorage.getItem(TENANT_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  } catch {
    return null;
  }
}

// ---------------------------------------------
// BASE URL (env-first, fallback same-origin "")
// ---------------------------------------------
const rawBase = String(
  process.env.REACT_APP_API_BASE_URL ||
    process.env.REACT_APP_API_BASE ||
    process.env.REACT_APP_API_URL ||
    "", // default SAME ORIGIN
).trim();

export const API_BASE = rawBase.replace(/\/+$/, "");

// ---------------------------------------------
// ✅ STRICT API toggle
// ---------------------------------------------
function envTrue(v, defaultVal = true) {
  if (v === undefined || v === null || v === "") return defaultVal;
  const s = String(v).trim().toLowerCase();
  return ["1", "true", "yes", "y", "on"].includes(s);
}
const STRICT_API = envTrue(process.env.REACT_APP_STRICT_API, true);
const STRIP_SENSITIVE_QUERY = envTrue(
  process.env.REACT_APP_STRIP_SENSITIVE_QUERY,
  true,
);
const STRIP_SENSITIVE_HEADERS = envTrue(
  process.env.REACT_APP_STRIP_SENSITIVE_HEADERS,
  true,
);

const SENSITIVE_QUERY_KEYS = new Set([
  "tenant",
  "tenant_id",
  "tenantid",
  "tenantslug",
  "client",
  "x-tenant",
  "x-tenant-id",
  "x-client",
]);

const SENSITIVE_HEADER_KEYS = new Set([
  "x-tenant",
  "x-tenant-id",
  "x-client",
  "x-tenant-slug",
  "x-tenant-all",
]);

function normalizeKey(v) {
  return String(v || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function isSensitiveQueryKey(k) {
  return SENSITIVE_QUERY_KEYS.has(normalizeKey(k));
}

function sanitizeParams(params) {
  if (!STRIP_SENSITIVE_QUERY || !params || typeof params !== "object") {
    return params;
  }
  const out = {};
  Object.entries(params).forEach(([k, v]) => {
    if (isSensitiveQueryKey(k)) return;
    out[k] = v;
  });
  return out;
}

function stripSensitiveQueryFromPath(path = "") {
  if (!STRIP_SENSITIVE_QUERY) return String(path || "");
  const raw = String(path || "");
  if (!raw.includes("?")) return raw;
  const [base, query] = raw.split("?", 2);
  const src = new URLSearchParams(query || "");
  const dst = new URLSearchParams();
  for (const [k, v] of src.entries()) {
    if (isSensitiveQueryKey(k)) continue;
    dst.append(k, v);
  }
  const q = dst.toString();
  return q ? `${base}?${q}` : base;
}

function stripSensitiveHeaders(headers) {
  if (!STRIP_SENSITIVE_HEADERS) return headers;
  const out = toHeaders(headers || {});
  for (const [k] of out.entries()) {
    if (
      SENSITIVE_HEADER_KEYS.has(
        String(k || "")
          .trim()
          .toLowerCase(),
      )
    ) {
      out.delete(k);
    }
  }
  return out;
}

// ---------------------------------------------
// URL join helper (prevents double /api)
// ---------------------------------------------
function joinBase(base, path) {
  const b = String(base || "").replace(/\/+$/, "");
  let p = String(path || "");

  if (!p) return b || "";
  if (!p.startsWith("/")) p = `/${p}`;
  if (!b) return p;

  // If base already ends with "/api" and path begins with "/api", dedupe.
  if (b.endsWith("/api")) {
    if (p === "/api") return b;
    if (p.startsWith("/api/")) p = p.slice(4); // remove leading "/api"
  }
  return `${b}${p}`;
}

export function buildApiUrl(path) {
  return joinBase(API_BASE, path);
}

// ---------------------------------------------
// Helpers
// ---------------------------------------------
export const qs = (params = {}) => {
  const s = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "") return;
    if (Array.isArray(v)) v.forEach((x) => s.append(k, x));
    else if (typeof v === "object" && !(v instanceof Date))
      s.append(k, JSON.stringify(v));
    else s.append(k, v);
  });
  const q = s.toString();
  return q ? `?${q}` : "";
};

const jsonOrText = async (res) => {
  const ct = res.headers?.get?.("content-type") || "";
  if (ct.includes("application/json")) {
    try {
      return await res.json();
    } catch {
      return null;
    }
  }
  try {
    return await res.text();
  } catch {
    return null;
  }
};

const safeJSON = async (res) => {
  try {
    return await res.json();
  } catch {
    return null;
  }
};

// ---------------------------------------------
// ✅ Safe error helpers (prevent information leakage)
// ---------------------------------------------
const IS_PROD =
  typeof process !== "undefined" &&
  process.env &&
  process.env.NODE_ENV === "production";

function safeMessageForStatus(status) {
  if (status === 400) return "Bad request";
  if (status === 401) return "Unauthorized";
  if (status === 403) return "Forbidden";
  if (status === 404) return "Resource not found";
  if (status === 409) return "Conflict";
  if (status === 422) return "Invalid request";
  if (status >= 400 && status < 500) return "Request failed";
  return "Internal Server Error";
}

function extractErrorId(data) {
  return data?.error_id || data?.errorId || null;
}

function sanitizeUrlForLogs(value) {
  const raw = String(value || "");
  if (!raw) return "";

  try {
    const base =
      typeof window !== "undefined" && window.location?.origin
        ? window.location.origin
        : "http://localhost";
    const parsed = new URL(raw, base);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return raw.split("?")[0].split("#")[0];
  }
}

function makeHttpError({
  status = 0,
  method = "GET",
  url = "",
  path = "",
  data = null,
  statusText = "",
  upstreamMsg = "",
  headers = null,
} = {}) {
  const safeMsg = safeMessageForStatus(status || 0) || "Request failed";
  const safeUrlForLog = sanitizeUrlForLogs(url || path || "");
  const debugMsg = `${method} ${safeUrlForLog} → ${status} ${
    upstreamMsg || statusText || ""
  }`.trim();

  const err = new Error(safeMsg);
  err.status = status || 0;
  err.data = data;
  err.error_id = extractErrorId(data);
  err.safeMessage = err.error_id ? `${safeMsg} (ID: ${err.error_id})` : safeMsg;
  err.debugMessage = debugMsg;

  err.request = { method, url, path };
  err.response = {
    status: status || 0,
    url: url || path || "",
    method,
    data,
    headers: headers || undefined,
  };

  if (!IS_PROD && typeof console !== "undefined") {
    console.warn("[api] http error:", debugMsg, { data });
  }
  return err;
}

// Optional: UI helper
export function toUserMessage(
  err,
  fallback = "Terjadi kesalahan. Silakan coba lagi.",
) {
  if (!err) return fallback;
  if (isAbort(err)) return "";
  if (err.safeMessage) return err.safeMessage;
  if (err.error_id) return `${fallback} (ID: ${err.error_id})`;
  return fallback;
}

// ---------------------------------------------
// Token storage (normalized)
// ---------------------------------------------
const TOKEN_KEYS = ["access_token", "token", "accessToken"];
export const AUTH_SHUTDOWN_EVENT = "app:auth-shutdown";
let _authShutdown = false;

// In-memory cache (fast path). Source of truth is sessionStorage/localStorage.
let _memoryAccessToken = "";

export function readToken() {
  try {
    if (_memoryAccessToken) return _memoryAccessToken;

    // Prefer sessionStorage (survives refresh, cleared on tab close)
    for (const k of TOKEN_KEYS) {
      const v = sessionStorage.getItem(k);
      if (v) {
        _memoryAccessToken = String(v || "").trim();
        return _memoryAccessToken;
      }
    }

    // Optional: localStorage for "remember me" flows
    for (const k of TOKEN_KEYS) {
      const v = localStorage.getItem(k);
      if (v) {
        _memoryAccessToken = String(v || "").trim();
        return _memoryAccessToken;
      }
    }

    return "";
  } catch {
    return "";
  }
}

export function writeToken(token, { persist = false } = {}) {
  const t = String(token || "").trim();
  if (!t) return;
  _authShutdown = false;
  _memoryAccessToken = t;
  try {
    // Default: sessionStorage so refresh doesn't log user out.
    sessionStorage.setItem("access_token", t);
    sessionStorage.setItem("token", t);

    if (persist) {
      localStorage.setItem("access_token", t);
      localStorage.setItem("token", t);
    } else {
      // Ensure no stale persistent token remains.
      localStorage.removeItem("access_token");
      localStorage.removeItem("token");
    }
  } catch {
    // ignore
  }
}

export function clearAuthStorage() {
  try {
    _memoryAccessToken = "";
    for (const k of TOKEN_KEYS) {
      sessionStorage.removeItem(k);
      localStorage.removeItem(k);
    }

    _jweReady = false;
    _jwePrivateKey = null;
    _jwePublicJwk = null;
    _jweRegisterPromise = null;
  } catch {
    // ignore
  }
}

export function beginAuthShutdown(reason = "logout") {
  _authShutdown = true;
  _refreshPromise = null;
  clearAuthStorage();
  try {
    if (isBrowser()) {
      window.dispatchEvent(
        new CustomEvent(AUTH_SHUTDOWN_EVENT, { detail: { reason } }),
      );
    }
  } catch {
    // ignore
  }
}

// ✅ Support /api/auth/* and legacy /auth/*
function shouldSkipAuth(path = "") {
  const p = String(path);
  return (
    /\/(api\/)?auth\/login$/i.test(p) ||
    /\/(api\/)?auth\/refresh$/i.test(p) ||
    /\/(api\/)?auth\/register$/i.test(p) ||
    /\/(api\/)?auth\/google$/i.test(p)
  );
}

function isAuthEndpoint(path = "") {
  const p = String(path);
  return /\/(api\/)?auth\/(login|refresh|register|google|logout)(\/|$)/i.test(
    p,
  );
}

function isBrowser() {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function isLocalDevHost(hostname = "") {
  const h = String(hostname || "").toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function shouldRetryWithLocalOrigin(url, err) {
  if (!isBrowser()) return false;

  const msg = String(err?.message || "").toLowerCase();
  const isNetworkLike =
    err?.name === "TypeError" ||
    msg.includes("failed to fetch") ||
    msg.includes("alpn") ||
    msg.includes("network");
  if (!isNetworkLike) return false;

  try {
    const target = new URL(String(url || ""), window.location.origin);
    const current = new URL(window.location.origin);
    if (!target.pathname.startsWith("/api/")) return false;

    // Only do this safety fallback for local-dev style API hosts.
    if (!isLocalDevHost(target.hostname)) return false;

    // If already same-origin, no alternate route to try.
    if (target.origin === current.origin) return false;
    return true;
  } catch {
    return false;
  }
}

function toOriginRelative(url) {
  try {
    const u = new URL(
      String(url || ""),
      isBrowser() ? window.location.origin : "http://localhost",
    );
    return `${u.pathname || ""}${u.search || ""}${u.hash || ""}` || "/";
  } catch {
    return String(url || "");
  }
}

function resolveDirectLocalApiFallbacks(url, err) {
  if (!isBrowser() || IS_PROD) return [];

  const msg = String(err?.message || "").toLowerCase();
  const isNetworkLike =
    err?.name === "TypeError" ||
    msg.includes("failed to fetch") ||
    msg.includes("alpn") ||
    msg.includes("network");
  if (!isNetworkLike) return [];

  try {
    const target = new URL(String(url || ""), window.location.origin);
    const current = new URL(window.location.origin);
    if (!target.pathname.startsWith("/api/")) return [];
    if (!isLocalDevHost(target.hostname)) return [];
    if (target.origin !== current.origin) return [];

    const pathWithQueryHash = `${target.pathname || ""}${target.search || ""}${target.hash || ""}`;
    const hostPreferredCandidates =
      current.hostname === "127.0.0.1"
        ? ["http://127.0.0.1:8000", "http://localhost:8000"]
        : ["http://localhost:8000", "http://127.0.0.1:8000"];

    const baseCandidates = [
      String(API_BASE || "").trim(),
      ...hostPreferredCandidates,
    ]
      .map((v) => v.replace(/\/+$/, ""))
      .filter(Boolean);

    const out = [];
    for (const baseRaw of baseCandidates) {
      let base;
      try {
        base = new URL(baseRaw, current.origin);
      } catch {
        continue;
      }
      if (!isLocalDevHost(base.hostname)) continue;
      if (base.origin === target.origin) continue;

      if (baseRaw.endsWith("/api") && pathWithQueryHash.startsWith("/api/")) {
        out.push(`${baseRaw}${pathWithQueryHash.slice(4)}`);
      } else {
        out.push(`${baseRaw}${pathWithQueryHash}`);
      }
    }

    return Array.from(new Set(out));
  } catch {
    return [];
  }
}

// ---------------------------------------------
// ✅ Header normalization helpers (case-insensitive)
// ---------------------------------------------
function toHeaders(h = {}) {
  // Convert object/Headers into Headers
  if (h instanceof Headers) return new Headers(h);
  const out = new Headers();
  Object.entries(h || {}).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    out.set(k, String(v));
  });
  return out;
}

function hasHeaderCI(headers, name) {
  const n = String(name || "").toLowerCase();
  for (const [k] of headers.entries()) {
    if (k.toLowerCase() === n) return true;
  }
  return false;
}

function getHeaderCI(headers, name) {
  const n = String(name || "").toLowerCase();
  for (const [k, v] of headers.entries()) {
    if (k.toLowerCase() === n) return v;
  }
  return null;
}

function setHeaderCI(headers, name, value) {
  const n = String(name || "").toLowerCase();
  // Remove any existing variant
  for (const [k] of headers.entries()) {
    if (k.toLowerCase() === n) headers.delete(k);
  }
  headers.set(name, String(value));
  return headers;
}

// Strip sensitive transport headers defensively
function injectTenantHeaders(h = {}) {
  const headers = toHeaders(h);
  return stripSensitiveHeaders(headers);
}

// ---------------------------------------------
// ✅ Thumbnail URL resolver (FIX 404 /public vs /static)
// ---------------------------------------------
export function resolveThumbUrl(u) {
  if (!u) return "";
  const raw = String(u).trim();

  if (/^https?:\/\//i.test(raw)) return raw;

  let norm = raw;
  if (!norm.startsWith("/")) norm = `/${norm}`;

  norm = norm.replace(/^\/public(\/thumbnails\/.*)$/i, "/static$1");
  if (/^\/thumbnails\//i.test(norm)) norm = `/static${norm}`;

  return joinBase(API_BASE, norm);
}

export function normalizeArticleThumb(article) {
  if (!article) return article;
  return {
    ...article,
    thumbnail_abs: resolveThumbUrl(article.thumbnail_url || ""),
  };
}

// ---------------------------------------------
// Abort helpers
// ---------------------------------------------
export function isAbort(err) {
  const msg = String(err?.message || "").toLowerCase();
  return (
    err?.name === "AbortError" ||
    err?.code === "ERR_CANCELED" ||
    msg.includes("abort") ||
    err?.__ABORT === true
  );
}

export function makeRequestController(reason = "request-replaced") {
  const c = new AbortController();
  c.abortWithReason = () => {
    try {
      c.abort(reason);
    } catch {
      c.abort();
    }
  };
  return c;
}

function composeSignals(callerSignal, timeoutController) {
  if (callerSignal && !timeoutController) return callerSignal;
  if (!callerSignal && timeoutController) return timeoutController.signal;
  if (!callerSignal && !timeoutController) return undefined;

  const composite = new AbortController();
  const abortFrom = (s) => () => {
    try {
      composite.abort(s?.reason || "aborted");
    } catch {
      composite.abort();
    }
  };

  if (callerSignal?.aborted) abortFrom(callerSignal)();
  else
    callerSignal?.addEventListener?.("abort", abortFrom(callerSignal), {
      once: true,
    });

  const tSig = timeoutController.signal;
  if (tSig.aborted) abortFrom(tSig)();
  else tSig.addEventListener("abort", abortFrom(tSig), { once: true });

  return composite.signal;
}

// ---------------------------------------------
// Refresh-once mutex (prevent thundering herd)
// ---------------------------------------------
let _refreshPromise = null;

async function tryRefreshAccessToken() {
  if (_authShutdown) return null;
  if (_refreshPromise) return _refreshPromise;

  _refreshPromise = (async () => {
    const url = joinBase(API_BASE, "/api/auth/refresh");
    try {
      const reqInit = {
        method: "POST",
        credentials: "include",
        headers: injectTenantHeaders({ Accept: "application/json" }),
      };

      let res;
      try {
        res = await fetch(url, reqInit);
      } catch (err) {
        if (shouldRetryWithLocalOrigin(url, err)) {
          const fallbackUrl = toOriginRelative(url);
          if (!IS_PROD) {
            console.warn(
              "[api] refresh fallback to local origin:",
              fallbackUrl,
              err,
            );
          }
          res = await fetch(fallbackUrl, reqInit);
        } else {
          const directFallbacks = resolveDirectLocalApiFallbacks(url, err);
          if (!directFallbacks.length) throw err;

          let lastDirectErr = err;
          for (const directFallback of directFallbacks) {
            try {
              if (!IS_PROD) {
                console.warn(
                  "[api] refresh fallback to direct local api:",
                  directFallback,
                  lastDirectErr,
                );
              }
              res = await fetch(directFallback, reqInit);
              lastDirectErr = null;
              break;
            } catch (fallbackErr) {
              lastDirectErr = fallbackErr;
            }
          }

          if (lastDirectErr) throw lastDirectErr;
        }
      }

      if (!res.ok) return null;
      const data = await safeJSON(res);
      if (_authShutdown) return null;
      const tok = data?.access_token ? String(data.access_token) : "";
      if (tok) writeToken(tok, { persist: false });
      return tok || null;
    } catch {
      return null;
    } finally {
      _refreshPromise = null;
    }
  })();

  return _refreshPromise;
}

// ---------------------------------------------
// Core request
// - timeout
// - Authorization only (tenant/client headers are stripped)
// - 401: refresh once (cookie) then fail-closed redirect
// - ✅ SAFE error messages (never leak url/method/detail via err.message)
// ---------------------------------------------
export async function request(
  path,
  {
    method = "GET",
    params,
    headers,
    body,
    timeoutMs = 20000,
    signal,
    _retried401 = false,
  } = {},
) {
  const safePath = stripSensitiveQueryFromPath(path);
  const safeParams = sanitizeParams(params);
  const url = `${joinBase(API_BASE, safePath)}${qs(safeParams)}`;

  const timeoutController = timeoutMs > 0 ? new AbortController() : null;
  let timeoutId;
  if (timeoutController) {
    timeoutId = setTimeout(() => {
      try {
        timeoutController.abort("timeout");
      } catch {
        timeoutController.abort();
      }
    }, timeoutMs);
  }
  const finalSignal = composeSignals(signal, timeoutController);

  try {
    // Build headers with normalization (avoid duplicate Authorization vs authorization)
    let hdrs = toHeaders({ Accept: "application/json", ...(headers || {}) });

    const token = readToken();
    if (
      !_authShutdown &&
      token &&
      !shouldSkipAuth(path) &&
      !hasHeaderCI(hdrs, "Authorization")
    ) {
      // use canonical header key once
      setHeaderCI(hdrs, "Authorization", `Bearer ${token}`);
    }

    await ensureJweReady(path, token);

    hdrs = injectTenantHeaders(hdrs);
    hdrs = stripSensitiveHeaders(hdrs);
    setHeaderCI(hdrs, "x-bypass-patchfetch", "1");

    const isForm = body instanceof FormData;
    const isStringBody = typeof body === "string";
    const hasBody = body !== undefined && body !== null;

    // Content-Type only when sending JSON (not for FormData)
    if (!isForm && !isStringBody) {
      if (!hasHeaderCI(hdrs, "Content-Type")) {
        setHeaderCI(hdrs, "Content-Type", "application/json");
      }
    }

    // ✅ ENCRYPTION (Global)
    // Only encrypt if:
    // 1. Not FormData
    // 2. Has body
    // 3. Not authenticating (to avoid loops or if public key fetch needs auth - though strictly it doesn't)
    // 4. Not specifically excluded? (For now global)
    // 5. NOT x-www-form-urlencoded (Login uses this, and backend expects Form params, not JSON)

    const isUrlEncoded =
      hasHeaderCI(hdrs, "Content-Type") &&
      getHeaderCI(hdrs, "Content-Type").includes(
        "application/x-www-form-urlencoded",
      );

    if (hasBody && !isForm && !isUrlEncoded) {
      // Avoid encrypting the public-key fetch itself if it had a body (GET doesn't)
      // Avoid auth endpoints? No, we WANT auth encrypted.
      // Public Key endpoint is GET, so no body, so no recursion.
      try {
        const { encryptPayload } = await import("./encryption");
        const encrypted = await encryptPayload(body);
        if (encrypted && encrypted.enc) {
          body = encrypted;
          // Ensure content-type is json (it was set above, but good to ensure)
          if (!hasHeaderCI(hdrs, "Content-Type")) {
            setHeaderCI(hdrs, "Content-Type", "application/json");
          }
        }
      } catch (e) {
        console.warn("Encryption skipped/failed:", e);
      }
    }

    const fetchBody = isForm
      ? body
      : body && body.enc
        ? JSON.stringify(body)
        : isStringBody
          ? body
          : hasBody
            ? JSON.stringify(body)
            : undefined;

    const reqInit = {
      method,
      headers: hdrs,
      body: fetchBody,
      credentials: "include",
      signal: finalSignal,
    };

    let res;
    try {
      res = await fetch(url, reqInit);
    } catch (err) {
      if (shouldRetryWithLocalOrigin(url, err)) {
        const fallbackUrl = toOriginRelative(url);
        if (!IS_PROD) {
          console.warn(
            "[api] request fallback to local origin:",
            fallbackUrl,
            err,
          );
        }
        res = await fetch(fallbackUrl, reqInit);
      } else {
        const directFallbacks = resolveDirectLocalApiFallbacks(url, err);
        if (!directFallbacks.length) throw err;

        let lastDirectErr = err;
        for (const directFallback of directFallbacks) {
          try {
            if (!IS_PROD) {
              console.warn(
                "[api] request fallback to direct local api:",
                directFallback,
                lastDirectErr,
              );
            }
            res = await fetch(directFallback, reqInit);
            lastDirectErr = null;
            break;
          } catch (fallbackErr) {
            lastDirectErr = fallbackErr;
          }
        }

        if (lastDirectErr) throw lastDirectErr;
      }
    }

    if (timeoutId) clearTimeout(timeoutId);
    const data = await jsonOrText(res);

    // Auto-decrypt if JWE
    let finalData = data;
    if (data && data.enc) {
      finalData = await decryptResponse(data);
    }

    // 401 handling (refresh once)
    if (res.status === 401 && isBrowser()) {
      const currentPath = window.location.pathname || "/";
      const isAuthPage =
        currentPath === "/login" ||
        currentPath === "/register" ||
        currentPath.startsWith("/auth/");

      if (!_authShutdown && !isAuthEndpoint(path) && !_retried401) {
        const newTok = await tryRefreshAccessToken();
        if (newTok) {
          return await request(path, {
            method,
            params: safeParams,
            headers,
            body,
            timeoutMs,
            signal,
            _retried401: true,
          });
        }
      }

      if (!isAuthPage && !isAuthEndpoint(path)) {
        clearAuthStorage();
        window.location.href = "/login?session_expired=1";
        // keep message safe
        throw makeHttpError({
          status: 401,
          method,
          url,
          upstreamMsg: "Session expired",
          data: finalData,
        });
      }
    }

    if (!res.ok) {
      const upstreamMsg =
        (finalData && (finalData.detail || finalData.message)) ||
        res.statusText ||
        "";
      throw makeHttpError({
        status: res.status,
        method,
        url,
        path,
        statusText: res.statusText,
        upstreamMsg,
        data: finalData,
        headers: Object.fromEntries(res.headers?.entries?.() || []),
      });
    }

    return finalData;
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);

    if (isAbort(err)) {
      try {
        err.name = "AbortError";
        err.__ABORT = true;
      } catch {}
      throw err;
    }

    // If it already contains response, it's our structured error (safe message)
    if (err?.response) throw err;

    const emsg = err?.message || String(err);
    const wrap = new Error("Network error. Please try again.");
    wrap.cause = err;
    wrap.safeMessage = "Network error. Please try again.";
    wrap.debugMessage = `Failed to fetch ${url} — ${emsg}`;
    wrap.request = { url, method, path };
    if (!IS_PROD && typeof console !== "undefined") {
      console.warn("[api] network/unknown error:", wrap.debugMessage, err);
    }
    throw wrap;
  }
}

// ---------------------------------------------
// Lightweight wrappers
// ---------------------------------------------
export const GET = (path, params, opts) =>
  request(path, { method: "GET", params, ...(opts || {}) });

export const POST = (path, body, opts) =>
  request(path, { method: "POST", body, ...(opts || {}) });

export const PUT = (path, body, opts) =>
  request(path, { method: "PUT", body, ...(opts || {}) });

// ✅ FIX: allow DELETE with optional body + avoid opts overriding params/body
export const DEL = (path, params, opts) => {
  const o = opts || {};
  const { body, ...rest } = o;
  return request(path, { method: "DELETE", params, body, ...rest });
};

// ---------------------------------------------
// Compat helpers (optional) — disabled when STRICT_API=true
// ---------------------------------------------
async function GET_COMPAT(paths, params, opts) {
  const list = STRICT_API ? paths.slice(0, 1) : paths;
  let lastErr;
  for (const p of list) {
    try {
      return await GET(p, params, opts);
    } catch (e) {
      if (!STRICT_API && (e?.status === 404 || e?.status === 405)) {
        lastErr = e;
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error("No matching endpoint");
}

async function POST_COMPAT(paths, body, opts) {
  const list = STRICT_API ? paths.slice(0, 1) : paths;
  let lastErr;
  for (const p of list) {
    try {
      return await POST(p, body, opts);
    } catch (e) {
      if (!STRICT_API && (e?.status === 404 || e?.status === 405)) {
        lastErr = e;
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error("No matching endpoint");
}

async function PUT_COMPAT(paths, body, opts) {
  const list = STRICT_API ? paths.slice(0, 1) : paths;
  let lastErr;
  for (const p of list) {
    try {
      return await PUT(p, body, opts);
    } catch (e) {
      if (!STRICT_API && (e?.status === 404 || e?.status === 405)) {
        lastErr = e;
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error("No matching endpoint");
}

async function DEL_COMPAT(paths, params, opts) {
  const list = STRICT_API ? paths.slice(0, 1) : paths;
  let lastErr;
  for (const p of list) {
    try {
      return await DEL(p, params, opts);
    } catch (e) {
      if (!STRICT_API && (e?.status === 404 || e?.status === 405)) {
        lastErr = e;
        continue;
      }
      throw e;
    }
  }
  throw lastErr || new Error("No matching endpoint");
}

// ---------------------------------------------
// Trend fallback utilities
// ---------------------------------------------
function _iso(d) {
  if (!d) return "";
  const s = typeof d === "string" ? d : new Date(d).toISOString();
  const m = String(s).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}
function _dateRange(start, end) {
  const s = new Date(start);
  const e = new Date(end);
  const out = [];
  for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    out.push(_iso(d));
  }
  return out;
}
function _zeroRow(date) {
  return { date, CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };
}
function _sumRow(r) {
  return (
    (r.CRITICAL || 0) +
    (r.HIGH || 0) +
    (r.MEDIUM || 0) +
    (r.LOW || 0) +
    (r.UNKNOWN || 0)
  );
}
function _aggregateTrendFromCves(cves, start, end) {
  if (!start || !end) return [];
  const days = _dateRange(start, end);
  const by = Object.fromEntries(days.map((d) => [d, _zeroRow(d)]));
  for (const c of cves || []) {
    const d = _iso(
      c.published_date ||
        c.published ||
        c.published_at ||
        c.firstSeen ||
        c.created ||
        c.date,
    );
    if (!d || d < days[0] || d > days[days.length - 1]) continue;
    const sev = String(c.severity || "UNKNOWN").toUpperCase();
    if (!by[d][sev]) by[d].UNKNOWN += 1;
    else by[d][sev] += 1;
  }
  return days.map((d) => by[d]);
}

// ---------------------------------------------
// CVE Trend & Stats helpers (STANDARDIZED to /api/cves/*)
// ---------------------------------------------
export async function getCveTrend({
  start,
  end,
  vendor = "",
  product = "",
  interval,
  scope,
} = {}) {
  const params = { start, end, scope: scope || "global" };
  if (vendor) params.vendor = vendor;
  if (product) params.product = product;
  if (interval) params.interval = interval;

  const rows = await GET("/api/cves/trend", params);
  const arr = (rows || []).map((d) => ({
    date:
      d.date ||
      (d.published_date && String(d.published_date).split("T")[0]) ||
      "",
    CRITICAL: d.CRITICAL ?? d.critical ?? 0,
    HIGH: d.HIGH ?? d.high ?? 0,
    MEDIUM: d.MEDIUM ?? d.medium ?? 0,
    LOW: d.LOW ?? d.low ?? 0,
    UNKNOWN: d.UNKNOWN ?? d.unknown ?? 0,
  }));

  const allZero = !arr.length || arr.every((r) => _sumRow(r) === 0);
  if (allZero && start && end) {
    const cves = await fetchCVEs(start, end);
    const agg = _aggregateTrendFromCves(cves, start, end);
    if (agg.length) return agg;
  }
  return arr;
}

export async function getCveTrendBatch({ start, end, pairs = [] } = {}) {
  return GET("/api/cves/trend/batch", { start, end, pairs });
}

export async function getCveTopPairs({ start, end, limit = 10, scope } = {}) {
  const params = { start, end, limit };
  if (scope) params.scope = scope;
  return GET("/api/cves/trend/top-pairs", params);
}

export async function getCveDistribution({
  start,
  end,
  scope = "global",
} = {}) {
  return GET("/api/cves/analytics/severity-distribution", {
    start,
    end,
    scope,
  });
}

export async function getSeverityAssets({
  start,
  end,
  scope = "inventory",
} = {}) {
  return GET("/api/cves/analytics/assets/severity", { start, end, scope });
}

export const cveApi = {
  getCveTrend,
  getCveTrendBatch,
  getCveTopPairs,
  getCveDistribution,
  getSeverityAssets,
};

// ---------------------------------------------
// Assets API (strict first + optional legacy fallback)
// ---------------------------------------------
const PATHS = {
  assets: STRICT_API ? ["/api/assets"] : ["/api/assets", "/assets"],
  taxonomy: STRICT_API
    ? ["/api/assets/taxonomy"]
    : ["/api/assets/taxonomy", "/assets/taxonomy"],
  vendorProducts: STRICT_API
    ? ["/api/assets/vendor-products"]
    : ["/api/assets/vendor-products", "/assets/vendor-products"],
  productVersions: STRICT_API
    ? ["/api/assets/product-versions"]
    : ["/api/assets/product-versions", "/assets/product-versions"],
  refreshAll: STRICT_API
    ? ["/api/assets/refresh-all"]
    : ["/api/assets/refresh-all", "/assets/refresh-all"],
};

const _memo = {
  taxonomy: { ts: 0, data: null, pending: null, etag: null },
  vendorProducts: { ts: 0, data: null, pending: null, etag: null },
};
const TTL_MS = 5 * 60 * 1000;
const _fresh = (ts) => Date.now() - ts < TTL_MS;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuidLike(value) {
  return UUID_RE.test(String(value || "").trim());
}

function normalizeAssetRef(ref) {
  if (ref && typeof ref === "object") {
    const id = ref.id ?? ref.asset_id ?? null;
    const uuid = ref.uuid ?? ref.asset_uuid ?? null;
    return {
      id: id == null ? null : String(id),
      uuid: uuid ? String(uuid) : null,
    };
  }

  const raw = String(ref ?? "").trim();
  if (!raw) return { id: null, uuid: null };
  if (isUuidLike(raw)) return { id: null, uuid: raw };
  return { id: raw, uuid: null };
}

function buildAssetPathList(ref, { suffix = "" } = {}) {
  const norm = normalizeAssetRef(ref);
  const out = [];

  if (norm.uuid) {
    const u = encodeURIComponent(norm.uuid);
    for (const p of PATHS.assets) out.push(`${p}/by-uuid/${u}${suffix}`);
  }

  if (norm.id) {
    const i = encodeURIComponent(norm.id);
    for (const p of PATHS.assets) out.push(`${p}/${i}${suffix}`);
  }

  if (!out.length) {
    const i = encodeURIComponent(String(ref ?? ""));
    for (const p of PATHS.assets) out.push(`${p}/${i}${suffix}`);
  }

  return [...new Set(out)];
}

// ---- raw compat fetch (Authorization only, returns Response)
async function compatCoreFetch(method, path, { params, body, headers } = {}) {
  const token = readToken();

  let mergedHeaders = toHeaders(headers || {});
  // Content-Type for json bodies only
  const isForm = body instanceof FormData;
  const isStringBody = typeof body === "string";
  const hasBody = body !== undefined && body !== null;

  if (
    token &&
    !shouldSkipAuth(path) &&
    !hasHeaderCI(mergedHeaders, "Authorization")
  ) {
    setHeaderCI(mergedHeaders, "Authorization", `Bearer ${token}`);
  }

  if (
    !isForm &&
    !isStringBody &&
    hasBody &&
    !hasHeaderCI(mergedHeaders, "Content-Type")
  ) {
    setHeaderCI(mergedHeaders, "Content-Type", "application/json");
  }

  mergedHeaders = injectTenantHeaders(mergedHeaders);
  mergedHeaders = stripSensitiveHeaders(mergedHeaders);

  const safePath = stripSensitiveQueryFromPath(path);
  const safeParams = sanitizeParams(params);

  const url = `${joinBase(API_BASE, safePath)}${qs(safeParams)}`;
  const reqInit = {
    method,
    credentials: "include",
    headers: mergedHeaders,
    body:
      body instanceof FormData
        ? body
        : typeof body === "string"
          ? body
          : hasBody
            ? JSON.stringify(body)
            : undefined,
  };

  let res;
  try {
    res = await fetch(url, reqInit);
  } catch (err) {
    if (shouldRetryWithLocalOrigin(url, err)) {
      const fallbackUrl = toOriginRelative(url);
      if (!IS_PROD) {
        console.warn(
          "[api] compat fallback to local origin:",
          fallbackUrl,
          err,
        );
      }
      res = await fetch(fallbackUrl, reqInit);
    } else {
      throw err;
    }
  }
  return res;
}

async function GET_COMPAT_WITH_ETAG(paths, params, etag) {
  const list = STRICT_API ? paths.slice(0, 1) : paths;
  let lastErr;
  for (const p of list) {
    try {
      const res = await compatCoreFetch("GET", p, {
        params,
        headers: etag ? { "If-None-Match": etag } : undefined,
      });
      if (res.status === 304) {
        return { status: 304, etag: etag || null, data: null };
      }
      if (res.ok) {
        const data = await safeJSON(res);
        const newTag = res.headers?.get?.("etag") || null;
        return { status: res.status, etag: newTag, data };
      }

      const body = await jsonOrText(res);

      if (!STRICT_API && (res.status === 404 || res.status === 405)) {
        lastErr = makeHttpError({
          status: res.status,
          method: "GET",
          path: p,
          statusText: res.statusText,
          data: body,
        });
        continue;
      }

      throw makeHttpError({
        status: res.status,
        method: "GET",
        path: p,
        statusText: res.statusText,
        data: body,
      });
    } catch (e) {
      lastErr = e;
    }
  }
  throw (
    lastErr || makeHttpError({ status: 404, method: "GET", path: "compat" })
  );
}

export const assets = {
  async list(query = {}, opts = {}) {
    return GET_COMPAT(PATHS.assets, query, opts);
  },
  async analytics(query = {}, opts = {}) {
    return GET_COMPAT(
      PATHS.assets.map((p) => `${p}/analytics`),
      query,
      opts,
    );
  },
  async get(assetRef, opts = {}) {
    return GET_COMPAT(buildAssetPathList(assetRef), {}, opts);
  },
  async create(payload, opts = {}) {
    return POST_COMPAT(PATHS.assets, payload, opts);
  },
  async update(assetRef, payload, opts = {}) {
    const paths = buildAssetPathList(assetRef);
    try {
      return await PUT_COMPAT(paths, payload, opts);
    } catch (e) {
      if (!STRICT_API) return await POST_COMPAT(paths, payload, opts);
      throw makeHttpError({
        status: e?.status || 400,
        method: "PUT",
        path: "/api/assets/:id",
        upstreamMsg: "Asset update failed",
        data: e?.data || null,
      });
    }
  },
  async remove(assetRef, opts = {}) {
    return DEL_COMPAT(buildAssetPathList(assetRef), {}, opts);
  },
  async cves(assetRef, query = {}, opts = {}) {
    return GET_COMPAT(
      buildAssetPathList(assetRef, { suffix: "/cves" }),
      query,
      opts,
    );
  },
  async refresh(assetRef, opts = {}) {
    const notify = opts?.notify === false ? 0 : 1;
    const { notify: _notify, ...restOpts } = opts || {};
    return POST_COMPAT(
      buildAssetPathList(assetRef, {
        suffix: `/refresh-vulns?notify=${notify}`,
      }),
      null,
      restOpts,
    );
  },
  async refreshVulns(assetRef, opts = {}) {
    return assets.refresh(assetRef, opts);
  },
  async refreshAll(params = {}, opts = {}) {
    return POST_COMPAT(PATHS.refreshAll, null, { ...(opts || {}), params });
  },

  async taxonomy(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.taxonomy, params, opts);
  },
  async vendorProducts(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.vendorProducts, params, opts);
  },
  async productVersions(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.productVersions, params, opts);
  },

  async taxonomyCached({ force = false } = {}) {
    if (!force && _memo.taxonomy.data && _fresh(_memo.taxonomy.ts)) {
      return _memo.taxonomy.data;
    }
    if (_memo.taxonomy.pending) return _memo.taxonomy.pending;

    _memo.taxonomy.pending = (async () => {
      try {
        const { data, etag, status } = await GET_COMPAT_WITH_ETAG(
          PATHS.taxonomy,
          {},
          _memo.taxonomy.etag,
        );
        if (status === 304 && _memo.taxonomy.data) return _memo.taxonomy.data;

        _memo.taxonomy.data = data || {};
        _memo.taxonomy.etag = etag;
        _memo.taxonomy.ts = Date.now();
        return _memo.taxonomy.data;
      } finally {
        _memo.taxonomy.pending = null;
      }
    })();
    return _memo.taxonomy.pending;
  },

  async vendorProductsCached({ force = false } = {}) {
    if (
      !force &&
      _memo.vendorProducts.data &&
      _fresh(_memo.vendorProducts.ts)
    ) {
      return _memo.vendorProducts.data;
    }
    if (_memo.vendorProducts.pending) return _memo.vendorProducts.pending;

    _memo.vendorProducts.pending = (async () => {
      try {
        const { data, etag, status } = await GET_COMPAT_WITH_ETAG(
          PATHS.vendorProducts,
          {},
          _memo.vendorProducts.etag,
        );
        if (status === 304 && _memo.vendorProducts.data)
          return _memo.vendorProducts.data;

        _memo.vendorProducts.data = data || [];
        _memo.vendorProducts.etag = etag;
        _memo.vendorProducts.ts = Date.now();
        return _memo.vendorProducts.data;
      } finally {
        _memo.vendorProducts.pending = null;
      }
    })();
    return _memo.vendorProducts.pending;
  },

  // --- Watchlist / monitor ---
  getSummary: (opts = {}) =>
    GET_COMPAT(["/api/assets/summary", "/assets/summary"], {}, opts),
  toggleMonitor: async (assetId, opts = {}) => {
    // Backend uses PATCH — no PATCH_COMPAT helper exists, so use compatCoreFetch directly
    const paths = [
      `/api/assets/${assetId}/toggle-monitor`,
      `/assets/${assetId}/toggle-monitor`,
    ];
    const list = STRICT_API ? paths.slice(0, 1) : paths;
    for (const p of list) {
      try {
        const res = await compatCoreFetch("PATCH", p, { body: {} });
        if (res.ok) return res.json();
        if (res.status === 404 || res.status === 405) continue;
      } catch {
        /* try next path */
      }
    }
    // Fallback to POST if PATCH not accepted
    return POST_COMPAT(paths, {}, opts);
  },

  linkAgent: async (assetId, agentId, opts = {}) => {
    // Allows manual link/unlink. Backend is PATCH. Use compatCoreFetch.
    const paths = [
      `/api/assets/${assetId}/link-agent`,
      `/assets/${assetId}/link-agent`,
    ];
    const list = STRICT_API ? paths.slice(0, 1) : paths;
    for (const p of list) {
      try {
        const res = await compatCoreFetch("PATCH", p, {
          body: { agent_id: agentId },
        });
        if (res.ok) return res.json();
        if (res.status === 404 || res.status === 405) continue;
      } catch {
        /* try next path */
      }
    }
    return POST_COMPAT(paths, { agent_id: agentId }, opts);
  },
};

// ---------------------------------------------
// Domain APIs (✅ standardized to /api/*)
// ---------------------------------------------
export const cves = {
  count({ start, end } = {}, opts = {}) {
    return GET("/api/cves/count", { start, end }, opts);
  },
  severityStats({ start, end } = {}, opts = {}) {
    return GET("/api/cves/severity-stats", { start, end }, opts);
  },
  trend({ start, end, interval } = {}, opts = {}) {
    return GET(
      "/api/cves/trend",
      { start, end, interval, scope: "global" },
      opts,
    );
  },
  recent({ start, end, limit = 20 } = {}, opts = {}) {
    return GET("/api/cves/recent", { start, end, limit }, opts);
  },
  enrich(id, opts = {}) {
    return GET(`/api/cves/enrich/${encodeURIComponent(id)}`, {}, opts);
  },
};

export const reports = {
  kpis({ start, end } = {}, opts = {}) {
    return GET("/api/reports/kpis", { start, end }, opts);
  },
  severityDist({ start, end } = {}, opts = {}) {
    return GET("/api/reports/severity-dist", { start, end }, opts);
  },
  trend({ start, end } = {}, opts = {}) {
    return GET("/api/reports/trend", { start, end }, opts);
  },
};

export const intel = {
  history({ size = 10 } = {}, opts = {}) {
    return GET("/api/intel/history", { size }, opts);
  },
};

export const suggest = {
  vendors: (q) => GET("/api/suggest/vendors", { q }),
  products: (vendor, q = "") => GET("/api/suggest/products", { vendor, q }),
  versions: (vendor, product, q = "") =>
    GET("/api/suggest/versions", { vendor, product, q }),
};

// === NOTIFICATIONS (aligned to /api/notifications/*) ===
export function streamURL(token) {
  return joinBase(API_BASE, "/api/notifications/stream");
}

export function openNotificationStream({
  token,
  onOpen,
  onMessage,
  onCounts,
  onEvent,
} = {}) {
  const url = streamURL();
  const es = new EventSource(url, { withCredentials: true });

  if (onOpen) es.onopen = onOpen;

  es.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      onMessage?.(data);
      if (data && data.type) onEvent?.(data.type, data);
    } catch {
      // ignore
    }
  };

  es.addEventListener("counts", (e) => {
    try {
      const d = JSON.parse(e.data);
      onCounts?.(d);
      onEvent?.("counts", d);
    } catch {
      // ignore
    }
  });

  return es;
}

export const notifications = {
  list: (params) => GET("/api/notifications", params),
  counts: () => GET("/api/notifications/counts"),
  recent: (limit = 10) => GET("/api/notifications/recent", { limit }),
  test: (payload) => POST("/api/notifications/test", payload),
  markRead: (ids) => POST("/api/notifications/mark-read", { ids }),
  markAllRead: () => POST("/api/notifications/mark-all-read"),
  markSeen: (ids) => POST("/api/notifications/mark-read", { ids }),

  streamURL,
  openStream: openNotificationStream,
};

// ---------------------------------------------
// ✅ OSINT APIs
// ---------------------------------------------
export const osint = {
  articlesList: (params = {}) => GET("/api/osint/articles", params),
  regenerateThumb: (id, payload = {}) =>
    POST(
      `/api/osint/articles/${encodeURIComponent(id)}/thumbnail/regenerate`,
      payload,
    ),
  publishFromDraft: (payload = {}) =>
    POST("/api/osint/articles/publish", payload),
};

// --- Actions
export const actions = {
  createTicket(assetId, payload = {}, opts = {}) {
    return POST("/api/tickets", { asset_id: assetId, ...payload }, opts);
  },

  async requestPatch(assetId, payload = {}, opts = {}) {
    try {
      return await POST(
        `/api/assets/${encodeURIComponent(assetId)}/request-patch`,
        payload,
        opts,
      );
    } catch (e) {
      if (!STRICT_API && (e?.status === 404 || e?.status === 405)) {
        return POST(
          "/api/patches/request",
          { asset_id: assetId, ...payload },
          opts,
        );
      }
      throw e;
    }
  },

  sendSummary(channel, payload = {}, opts = {}) {
    return POST(`/api/notify/${encodeURIComponent(channel)}`, payload, opts);
  },
};

// ---------------------------------------------
// Default export
// ---------------------------------------------
const api = {
  base: API_BASE,
  strict: STRICT_API,
  qs,
  toUserMessage,
  get: (path, params, opts) => GET(path, params, opts),
  post: (path, body, opts) => POST(path, body, opts),
  put: (path, body, opts) => PUT(path, body, opts),
  del: (path, params, opts) => DEL(path, params, opts),
  assets,
  cves,
  reports,
  intel,
  suggest,
  notifications,
  actions,
  cveApi,
  osint,
  resolveThumbUrl,
  normalizeArticleThumb,
};
export default api;

// =============================================
// COMPAT LAYER (legacy helpers)
// - In STRICT_API mode, these will prefer /api and not fallback.
// - ✅ SAFE errors here too
// =============================================
export async function apiGet(path, params) {
  const res = await compatCoreFetch("GET", path, { params });
  if (!res.ok) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "GET",
      path,
      statusText: res.statusText,
      data,
    });
  }
  return res.json();
}
export async function apiPost(path, body) {
  const res = await compatCoreFetch("POST", path, { body });
  if (!res.ok) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "POST",
      path,
      statusText: res.statusText,
      data,
    });
  }
  return res.json();
}
export async function apiPatch(path, body) {
  const res = await compatCoreFetch("PATCH", path, { body });
  if (!res.ok) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "PATCH",
      path,
      statusText: res.statusText,
      data,
    });
  }
  return res.json();
}
export async function apiPut(path, body) {
  const res = await compatCoreFetch("PUT", path, { body });
  if (!res.ok) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "PUT",
      path,
      statusText: res.statusText,
      data,
    });
  }
  return res.json();
}
export async function apiDelete(path, params) {
  const res = await compatCoreFetch("DELETE", path, { params, body: {} }); // keep stable
  if (!res.ok && res.status !== 204) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "DELETE",
      path,
      statusText: res.statusText,
      data,
    });
  }
  const j = await safeJSON(res);
  return j ?? true;
}
export async function apiUpload(path, formData) {
  const res = await compatCoreFetch("POST", path, { body: formData });
  if (!res.ok) {
    const data = await jsonOrText(res);
    throw makeHttpError({
      status: res.status,
      method: "UPLOAD",
      path,
      statusText: res.statusText,
      data,
    });
  }
  return res.json();
}

// ----- util for compat queries -----
const dateParamVariants = (start, end) => {
  if (!start || !end) return [{}];
  return [{ start, end }];
};

async function getCompat(paths = [], paramVariants = [{}]) {
  const list = STRICT_API ? paths.filter((p) => p.startsWith("/api/")) : paths;
  const effective = list.length ? list : paths;

  let lastErr;
  for (const p of effective) {
    for (const pv of paramVariants) {
      try {
        const res = await compatCoreFetch("GET", p, { params: pv });
        if (res.ok) return await safeJSON(res);

        const body = await jsonOrText(res);

        if (!STRICT_API && ![404, 405].includes(res.status)) {
          throw makeHttpError({
            status: res.status,
            method: "GET",
            path: p,
            statusText: res.statusText,
            data: body,
          });
        }

        if (STRICT_API) {
          throw makeHttpError({
            status: res.status,
            method: "GET",
            path: p,
            statusText: res.statusText,
            data: body,
          });
        }

        lastErr = makeHttpError({
          status: res.status,
          method: "GET",
          path: p,
          statusText: res.statusText,
          data: body,
        });
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw (
    lastErr || makeHttpError({ status: 404, method: "GET", path: "compat" })
  );
}

// ---- Compat: CVE ----
export async function fetchCVEs(start, end, params = {}) {
  try {
    const paths = STRICT_API
      ? ["/api/cves/search", "/api/cves"]
      : ["/api/cves/search", "/api/cves", "/cves/search", "/cves"];

    const variants = dateParamVariants(start, end).map((v) => ({
      ...v,
      ...params,
    }));
    const data = await getCompat(paths, variants);
    const arr = Array.isArray(data) ? data : data?.items || [];
    return arr.map((cve) => {
      const out = { ...cve };
      out.id = cve.id || cve.cve_id || cve.CVE_ID;
      const desc =
        cve.description ||
        cve.summary ||
        (Array.isArray(cve.descriptions)
          ? cve.descriptions.find((d) => d.lang === "en")?.value
          : "") ||
        "";
      out.description = desc;
      out.summary = desc.length > 120 ? desc.slice(0, 120) + "…" : desc;
      const sev = (cve.severity || cve.baseSeverity || "UNKNOWN").toString();
      out.severity = sev.toUpperCase();
      out.published_date =
        cve.published_date || cve.published || cve.date || null;
      out.cvss_score =
        cve.cvss_score ?? cve.base_score ?? cve.cvssScore ?? null;
      out.source = cve.source || cve.sourceIdentifier || out.source;
      return out;
    });
  } catch (e) {
    if (!IS_PROD) console.error("fetchCVEs error:", e);
    return [];
  }
}

export async function fetchCveCount(start, end) {
  try {
    const paths = STRICT_API
      ? ["/api/cves/count"]
      : [
          "/api/cves/count",
          "/api/stats/cves/count",
          "/cves/count",
          "/stats/cves/count",
        ];
    const data = await getCompat(paths, dateParamVariants(start, end));
    return data?.total ?? data?.count ?? 0;
  } catch (e) {
    if (!IS_PROD) console.error("fetchCveCount error:", e);
    return 0;
  }
}

export async function fetchCveCountAllTime() {
  const today = new Date().toISOString().slice(0, 10);
  return fetchCveCount("1970-01-01", today);
}

export async function fetchSeverityStats(start, end) {
  try {
    const paths = STRICT_API
      ? ["/api/cves/severity-stats"]
      : [
          "/api/cves/severity-stats",
          "/api/stats/cves/severity",
          "/cves/severity-stats",
          "/stats/cves/severity",
        ];
    const data = await getCompat(paths, dateParamVariants(start, end));
    if (Array.isArray(data)) return data;
    return data?.items || [];
  } catch (e) {
    if (!IS_PROD) console.error("fetchSeverityStats error:", e);
    return [];
  }
}

export async function fetchCveTrend(start, end) {
  try {
    const paths = STRICT_API
      ? ["/api/cves/trend"]
      : [
          "/api/cves/trend",
          "/api/stats/cves/trend",
          "/cves/trend",
          "/stats/cves/trend",
        ];

    const baseVars = dateParamVariants(start, end).map((v) => ({
      ...v,
      scope: "global",
    }));
    const raw = await getCompat(paths, baseVars);
    const arr = (Array.isArray(raw) ? raw : raw?.items || []).map((d) => ({
      date:
        d.date ||
        (d.published_date && String(d.published_date).split("T")[0]) ||
        "",
      CRITICAL: d.CRITICAL ?? d.critical ?? 0,
      HIGH: d.HIGH ?? d.high ?? 0,
      MEDIUM: d.MEDIUM ?? d.medium ?? 0,
      LOW: d.LOW ?? d.low ?? 0,
      UNKNOWN: d.UNKNOWN ?? d.unknown ?? 0,
    }));

    const allZero = !arr.length || arr.every((r) => _sumRow(r) === 0);
    if (allZero && start && end) {
      const cves = await fetchCVEs(start, end);
      const agg = _aggregateTrendFromCves(cves, start, end);
      if (agg.length) return agg;
    }
    return arr;
  } catch (e) {
    if (!IS_PROD) console.error("fetchCveTrend error:", e);
    return [];
  }
}

export async function fetchCveById(id, full = false) {
  const candidates = STRICT_API
    ? [
        `/api/cves/enrich/${encodeURIComponent(id)}${full ? "?full=true" : ""}`,
        `/api/cves/${encodeURIComponent(id)}`,
      ]
    : [
        `/api/cves/enrich/${encodeURIComponent(id)}${full ? "?full=true" : ""}`,
        `/api/cves/${encodeURIComponent(id)}`,
        `/cves/${encodeURIComponent(id)}`,
        `/cve/enrich/${encodeURIComponent(id)}${full ? "?full=true" : ""}`,
        `/api/cve/enrich/${encodeURIComponent(id)}${full ? "?full=true" : ""}`,
      ];

  let lastErr;
  for (const p of candidates) {
    try {
      const res = await compatCoreFetch("GET", p);
      if (res.ok) {
        const d = await res.json();
        return {
          ...d,
          id: d.id || d.cve_id || id,
          description: d.description ?? "",
          severity: (d.severity || d.baseSeverity || "UNKNOWN").toUpperCase(),
          cvss_score: d.cvss_score ?? d.base_score ?? null,
          published_date: d.published_date ?? d.published ?? null,
          lastModified: d.last_modified ?? d.lastModified ?? null,
          source: d.source || d.sourceIdentifier || "-",
          metrics: d.metrics ?? {},
          references: Array.isArray(d.references) ? d.references : [],
          configurations: d.configurations ?? {},
          cvss_version:
            d.cvss_version ??
            d.metrics?.cvssMetricV31?.[0]?.cvssData?.version ??
            null,
          vectorString:
            d.vectorString ??
            d.vector_string ??
            d.metrics?.cvssMetricV31?.[0]?.cvssData?.vectorString ??
            null,
          exploitabilityScore:
            d.exploitabilityScore ??
            d.metrics?.cvssMetricV31?.[0]?.exploitabilityScore ??
            null,
          impactScore:
            d.impactScore ?? d.metrics?.cvssMetricV31?.[0]?.impactScore ?? null,
          weaknesses: Array.isArray(d.weaknesses) ? d.weaknesses : [],
          known_exploited: d.known_exploited ?? false,
          enriched: !!d.enriched,
          exists: "exists" in d ? d.exists : true,
        };
      }

      const body = await jsonOrText(res);

      if (!STRICT_API && (res.status === 404 || res.status === 405)) {
        lastErr = makeHttpError({
          status: res.status,
          method: "GET",
          path: p,
          statusText: res.statusText,
          data: body,
        });
        continue;
      }

      throw makeHttpError({
        status: res.status,
        method: "GET",
        path: p,
        statusText: res.statusText,
        data: body,
      });
    } catch (e) {
      lastErr = e;
    }
  }
  if (lastErr) return { id, exists: false, enriched: false };
  throw makeHttpError({ status: 500, method: "GET", path: "/cves/:id" });
}

// ---- Compat: Assets (legacy) ----
export async function fetchAssets(params = {}) {
  try {
    const data = await getCompat(
      STRICT_API ? ["/api/assets"] : ["/api/assets", "/assets"],
      [params],
    );
    const arr = Array.isArray(data) ? data : data?.items || [];
    return arr.map((a) => {
      const is_outdated = a.is_outdated ?? a.isOutOfDate ?? false;
      const rs = Number.isFinite(a.risk_score)
        ? a.risk_score
        : Number.isFinite(a.riskScore)
          ? a.riskScore
          : (a.cve_count ?? 0) * 10;
      const risk_score = Math.min(Math.max(Number(rs) || 0, 0), 100);
      return {
        id: a.id,
        name: a.name,
        version: a.version || "unknown",
        is_outdated,
        isOutOfDate: !!is_outdated,
        risk_score,
        riskScore: risk_score,
        cve_count: a.cve_count ?? 0,
        client: a.client,
        category: a.category,
        vendor: a.vendor,
        description: a.description,
        eol_status: a.eol_status,
        eol_date: a.eol_date,
        eol_manual: a.eol_manual,
      };
    });
  } catch (e) {
    if (!IS_PROD) console.error("fetchAssets error:", e);
    return [];
  }
}

export async function fetchAssetsSummaryDetail(start, end) {
  try {
    const paths = STRICT_API
      ? ["/api/assets/summary/detail", "/api/assets/summary"]
      : [
          "/assets/summary/detail",
          "/api/assets/summary/detail",
          "/stats/assets/summary/detail",
          "/api/stats/assets/summary/detail",
          "/assets/summary",
          "/api/assets/summary",
        ];
    const data = await getCompat(paths, dateParamVariants(start, end));
    if (Array.isArray(data)) return data;
    return data?.clientDetails || data?.items || [];
  } catch (e) {
    if (!IS_PROD) console.warn("Asset summary unavailable, returning []", e);
    return [];
  }
}

// Helper: try multiple endpoints (STRICT => api-only)
async function tryJSON(candidates) {
  const list = STRICT_API
    ? candidates.filter((c) => String(c.path || "").startsWith("/api/"))
    : candidates;

  const effective = list.length ? list : candidates;

  let lastErr;
  for (const c of effective) {
    try {
      const res = await compatCoreFetch(c.method, c.path, {
        body: c.body,
        headers: c.headers,
      });
      if (res.ok) return res.status === 204 ? true : await safeJSON(res);

      const body = await jsonOrText(res);

      if (!STRICT_API && ![404, 405].includes(res.status)) {
        throw makeHttpError({
          status: res.status,
          method: c.method,
          path: c.path,
          statusText: res.statusText,
          data: body,
        });
      }
      if (STRICT_API) {
        throw makeHttpError({
          status: res.status,
          method: c.method,
          path: c.path,
          statusText: res.statusText,
          data: body,
        });
      }

      lastErr = makeHttpError({
        status: res.status,
        method: c.method,
        path: c.path,
        statusText: res.statusText,
        data: body,
      });
    } catch (e) {
      lastErr = e;
    }
  }
  throw (
    lastErr || makeHttpError({ status: 404, method: "GET", path: "tryJSON" })
  );
}

export async function createAsset({
  client,
  category,
  name,
  latestVersion,
  vendor,
  description,
}) {
  return assets.create({
    client,
    category,
    name,
    version: latestVersion,
    vendor,
    description,
  });
}

export async function getAssetById(id) {
  const ref = normalizeAssetRef(id);
  const apiUuidPath = ref.uuid
    ? `/api/assets/by-uuid/${encodeURIComponent(ref.uuid)}`
    : null;
  const apiIdPath = ref.id ? `/api/assets/${encodeURIComponent(ref.id)}` : null;
  const legacyId = ref.id ?? id;

  return await tryJSON(
    STRICT_API
      ? [
          ...(apiUuidPath ? [{ method: "GET", path: apiUuidPath }] : []),
          ...(apiIdPath ? [{ method: "GET", path: apiIdPath }] : []),
        ]
      : [
          ...(apiUuidPath ? [{ method: "GET", path: apiUuidPath }] : []),
          { method: "GET", path: `/assets/${encodeURIComponent(legacyId)}` },
          ...(apiIdPath ? [{ method: "GET", path: apiIdPath }] : []),
          { method: "GET", path: `/asset/${encodeURIComponent(legacyId)}` },
          { method: "GET", path: `/api/asset/${encodeURIComponent(legacyId)}` },
          { method: "GET", path: `/assets?id=${encodeURIComponent(legacyId)}` },
        ],
  );
}

export async function updateAsset(id, data) {
  const ref = normalizeAssetRef(id);
  const apiUuidPath = ref.uuid
    ? `/api/assets/by-uuid/${encodeURIComponent(ref.uuid)}`
    : null;
  const apiIdPath = ref.id ? `/api/assets/${encodeURIComponent(ref.id)}` : null;
  const legacyId = ref.id ?? id;

  const payload = {
    name: data.name,
    version: data.version,
    vendor: data.vendor,
    description: data.description,
    isOutOfDate: data.isOutOfDate ?? data.is_outdated ?? false,
    is_outdated: data.is_outdated ?? data.isOutOfDate ?? false,
    riskScore: Number(data.riskScore ?? data.risk_score ?? 0),
    risk_score: Number(data.risk_score ?? data.riskScore ?? 0),
  };

  return await tryJSON(
    STRICT_API
      ? [
          ...(apiUuidPath
            ? [
                {
                  method: "PUT",
                  path: apiUuidPath,
                  body: payload,
                },
              ]
            : []),
          ...(apiIdPath
            ? [
                {
                  method: "PUT",
                  path: apiIdPath,
                  body: payload,
                },
              ]
            : []),
          {
            method: "PUT",
            path: `/api/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
        ]
      : [
          ...(apiUuidPath
            ? [
                {
                  method: "PUT",
                  path: apiUuidPath,
                  body: payload,
                },
                {
                  method: "PATCH",
                  path: apiUuidPath,
                  body: payload,
                },
              ]
            : []),
          {
            method: "PUT",
            path: `/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "PATCH",
            path: `/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          ...(apiIdPath
            ? [
                {
                  method: "PUT",
                  path: apiIdPath,
                  body: payload,
                },
                {
                  method: "PATCH",
                  path: apiIdPath,
                  body: payload,
                },
              ]
            : []),
          {
            method: "PUT",
            path: `/api/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "PATCH",
            path: `/api/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "PUT",
            path: `/asset/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "PATCH",
            path: `/asset/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "POST",
            path: `/assets/${encodeURIComponent(legacyId)}`,
            body: payload,
          },
          {
            method: "POST",
            path: `/assets/update`,
            body: { id: legacyId, ...payload },
          },
        ],
  );
}

export async function deleteAsset(id) {
  const ref = normalizeAssetRef(id);
  const apiUuidPath = ref.uuid
    ? `/api/assets/by-uuid/${encodeURIComponent(ref.uuid)}`
    : null;
  const apiIdPath = ref.id ? `/api/assets/${encodeURIComponent(ref.id)}` : null;
  const legacyId = ref.id ?? id;

  await tryJSON(
    STRICT_API
      ? [
          ...(apiUuidPath
            ? [
                {
                  method: "DELETE",
                  path: apiUuidPath,
                  body: {},
                },
              ]
            : []),
          ...(apiIdPath
            ? [
                {
                  method: "DELETE",
                  path: apiIdPath,
                  body: {},
                },
              ]
            : []),
          {
            method: "DELETE",
            path: `/api/assets/${encodeURIComponent(legacyId)}`,
            body: {},
          },
        ]
      : [
          ...(apiUuidPath
            ? [
                {
                  method: "DELETE",
                  path: apiUuidPath,
                  body: {},
                },
              ]
            : []),
          {
            method: "DELETE",
            path: `/assets/${encodeURIComponent(legacyId)}`,
            body: {},
          },
          ...(apiIdPath
            ? [
                {
                  method: "DELETE",
                  path: apiIdPath,
                  body: {},
                },
              ]
            : []),
          {
            method: "DELETE",
            path: `/api/assets/${encodeURIComponent(legacyId)}`,
            body: {},
          },
          {
            method: "DELETE",
            path: `/asset/${encodeURIComponent(legacyId)}`,
            body: {},
          },
          {
            method: "DELETE",
            path: `/api/asset/${encodeURIComponent(legacyId)}`,
            body: {},
          },
          {
            method: "POST",
            path: `/assets/delete/${encodeURIComponent(legacyId)}`,
          },
          { method: "POST", path: `/assets/delete`, body: { id: legacyId } },
        ],
  );
  return true;
}
