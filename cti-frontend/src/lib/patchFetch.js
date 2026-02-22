// src/lib/patchFetch.js
// FINAL — Safe fetch patcher
// Fixes:
// - Prevents "Bearer [object Object]" by normalizing token to string
// - Skips non-API requests (static assets) to avoid unintended header injection
// - Skips all auth endpoints (/api/auth/* and legacy /auth/*) to avoid loops
// - Privacy hardening: strips tenant/client headers + sensitive query keys from requests
// - Retries once on 401 after refreshAccessToken()

import { getToken, refreshAccessToken } from "../services/auth";
import { API_BASE } from "../services/api";

let _patched = false;

function safeExtractToken(t) {
  if (!t) return "";
  if (typeof t === "string") return t.trim();
  if (typeof t === "object") {
    return String(t.access_token || t.token || t.accessToken || "").trim();
  }
  return "";
}

function pathOf(url) {
  try {
    return new URL(url, window.location.origin).pathname || "";
  } catch {
    return "";
  }
}

function isLocalDevHost(hostname = "") {
  const h = String(hostname || "").toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function shouldRetryWithLocalOrigin(url, err) {
  const msg = String(err?.message || "").toLowerCase();
  const isNetworkLike =
    err?.name === "TypeError" ||
    msg.includes("failed to fetch") ||
    msg.includes("alpn") ||
    msg.includes("network");
  if (!isNetworkLike) return false;

  try {
    const target = new URL(String(url || ""), window.location.origin);
    if (!target.pathname.startsWith("/api/")) return false;
    if (!isLocalDevHost(target.hostname)) return false;
    if (target.origin === window.location.origin) return false;
    return true;
  } catch {
    return false;
  }
}

function resolveApiBaseFallbackUrls(url, err) {
  try {
    const target = new URL(String(url || ""), window.location.origin);
    if (!target.pathname.startsWith("/api/")) return null;
    if (!isLocalDevHost(target.hostname)) return null;
    if (target.origin !== window.location.origin) return null;

    const pathWithQueryHash = `${target.pathname || ""}${target.search || ""}${target.hash || ""}`;
    const current = new URL(window.location.origin);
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
        base = new URL(baseRaw, window.location.origin);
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

function toOriginRelative(url) {
  try {
    const u = new URL(String(url || ""), window.location.origin);
    return `${u.pathname || ""}${u.search || ""}${u.hash || ""}` || "/";
  } catch {
    return String(url || "");
  }
}

function shouldPreferLocalOrigin(url) {
  return false;
}

function isApiUrl(url) {
  try {
    const target = new URL(url, window.location.origin);
    if (!target.pathname.startsWith("/api/")) return false;

    // Same-origin API should always be patchable (e.g. local proxy/fallback).
    if (target.origin === window.location.origin) return true;

    const base = new URL(API_BASE || "", window.location.origin);
    return target.host === base.host && target.protocol === base.protocol;
  } catch {
    return false;
  }
}

function shouldSkipAuth(url) {
  const p = pathOf(url);

  // skip ALL auth routes (canonical + legacy)
  if (p.startsWith("/api/auth/") || p.startsWith("/auth/")) return true;

  // skip non-API assets just in case
  if (p.startsWith("/static/")) return true;

  return false;
}

const SENSITIVE_QUERY_KEYS = new Set([
  "tenant",
  "tenant_id",
  "tenantid",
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

function stripSensitiveQuery(url) {
  try {
    const u = new URL(url, window.location.origin);
    const next = new URLSearchParams();
    u.searchParams.forEach((value, key) => {
      if (SENSITIVE_QUERY_KEYS.has(normalizeKey(key))) return;
      next.append(key, value);
    });
    u.search = next.toString();
    return u.toString();
  } catch {
    return url;
  }
}

function stripSensitiveHeaders(headers) {
  const out = new Headers(headers || {});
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

export default function patchFetch() {
  if (_patched || typeof window === "undefined" || !window.fetch) return;
  _patched = true;

  const orig = window.fetch;

  window.fetch = async (input, init = {}) => {
    // normalize so it can be retried
    const baseReq = input instanceof Request ? input : new Request(input, init);
    const sanitizedUrl = stripSensitiveQuery(baseReq.url);
    const url = sanitizedUrl;

    // If request already handled by api.js wrapper, skip patching to avoid double-wrapping.
    if (baseReq.headers.get("x-bypass-patchfetch") === "1") {
      const directHeaders = new Headers(baseReq.headers || {});
      directHeaders.delete("x-bypass-patchfetch");
      const directReq = new Request(baseReq, { headers: directHeaders });
      return orig(directReq);
    }

    // only patch API calls, and skip auth endpoints
    if (!isApiUrl(url) || shouldSkipAuth(url)) {
      return orig(baseReq);
    }

    // 1) inject Authorization + tenant headers (if needed)
    const headers = stripSensitiveHeaders(baseReq.headers);

    const token = safeExtractToken(getToken());
    if (token && !headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    const makeReq = (hdrs) => {
      const reqSrc = baseReq.clone();
      const method = String(reqSrc.method || "GET").toUpperCase();
      const bodyValue = ["GET", "HEAD"].includes(method)
        ? undefined
        : reqSrc.body;

      const reqInit = {
        method,
        headers: hdrs,
        body: bodyValue,
        credentials: reqSrc.credentials,
        mode: reqSrc.mode,
        cache: reqSrc.cache,
        redirect: reqSrc.redirect,
        referrer: reqSrc.referrer,
        referrerPolicy: reqSrc.referrerPolicy,
        integrity: reqSrc.integrity,
        keepalive: reqSrc.keepalive,
        signal: reqSrc.signal,
      };

      // Chrome requires duplex for Request with ReadableStream body.
      if (bodyValue !== undefined) {
        reqInit.duplex = "half";
      }

      return new Request(url, {
        ...reqInit,
      });
    };

    const req = makeReq(headers);

    // 2) send first request (with local-origin fallback for ALPN/network failures)
    let res;
    try {
      res = await orig(req);
    } catch (err) {
      if (shouldRetryWithLocalOrigin(url, err)) {
        const fallbackUrl = toOriginRelative(url);
        const reqFallback = new Request(fallbackUrl, req);
        res = await orig(reqFallback);
      } else {
        const apiBaseFallbackUrls = resolveApiBaseFallbackUrls(url, err);
        if (!apiBaseFallbackUrls.length) throw err;

        let lastFallbackErr = err;
        for (const fallbackUrl of apiBaseFallbackUrls) {
          try {
            const reqFallback = new Request(fallbackUrl, req);
            res = await orig(reqFallback);
            lastFallbackErr = null;
            break;
          } catch (fallbackErr) {
            lastFallbackErr = fallbackErr;
          }
        }

        if (lastFallbackErr) throw lastFallbackErr;
      }
    }

    // only handle 401 for API calls (and not auth endpoints)
    if (res.status !== 401) return res;

    // 3) 401 -> try refresh (cookie-based)
    try {
      const refreshed = await refreshAccessToken(); // should store AT if successful
      const newToken =
        safeExtractToken(getToken()) ||
        safeExtractToken(refreshed?.access_token);

      if (!newToken) return res;

      // 4) retry original request with new token
      const headers2 = stripSensitiveHeaders(headers);
      headers2.set("Authorization", `Bearer ${newToken}`);
      const req2 = makeReq(headers2);
      try {
        return await orig(req2);
      } catch (err) {
        if (shouldRetryWithLocalOrigin(url, err)) {
          const fallbackUrl = toOriginRelative(url);
          const req2Fallback = new Request(fallbackUrl, req2);
          return await orig(req2Fallback);
        }

        const apiBaseFallbackUrls = resolveApiBaseFallbackUrls(url, err);
        if (!apiBaseFallbackUrls.length) throw err;

        let lastFallbackErr = err;
        for (const fallbackUrl of apiBaseFallbackUrls) {
          try {
            const req2Fallback = new Request(fallbackUrl, req2);
            return await orig(req2Fallback);
          } catch (fallbackErr) {
            lastFallbackErr = fallbackErr;
          }
        }

        throw lastFallbackErr;
      }
    } catch {
      // refresh failed -> return the 401 response as-is
      return res;
    }
  };
}
