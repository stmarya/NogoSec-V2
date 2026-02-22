// =======================================
// File: src/services/rbac.js
// FINAL — RBAC single source of truth (SECURE, fail-closed)
// - Candidates restricted to canonical endpoints only (no /me, no /users/me by default)
// - Enforce JSON payload; invalid payload => error (prevents silent "dummy/default")
// - Refresh flow uses cookie-based refresh WITHOUT Authorization
// - Cache + singleflight
// =======================================

import { request } from "./api";
import { refreshAccessToken } from "./auth";

let _rbac = null;
let _pending = null;

export function getCachedRBAC() {
  return _rbac;
}

function normalizePermissions(permsLike) {
  const out = [];
  if (!permsLike) return [];

  if (typeof permsLike === "string") {
    permsLike
      .split(/[,\s]+/)
      .map((s) => s && s.trim())
      .filter(Boolean)
      .forEach((s) => out.push(s));
  } else if (Array.isArray(permsLike)) {
    permsLike.forEach((p) => {
      if (!p) return;
      if (typeof p === "string") out.push(p);
      else if (typeof p === "object")
        out.push(p.slug || p.code || p.name || p.permission || "");
    });
  } else if (typeof permsLike === "object") {
    Object.values(permsLike || {}).forEach((v) => {
      if (!v) return;
      if (typeof v === "string") out.push(v);
      else if (typeof v === "object")
        out.push(v.slug || v.code || v.name || v.permission || "");
    });
  }

  return Array.from(
    new Set(
      out
        .map((s) =>
          String(s || "")
            .trim()
            .toLowerCase(),
        )
        .filter(Boolean),
    ),
  );
}

function deriveMembership(payload) {
  if (!payload || typeof payload !== "object") return false;

  if (typeof payload.is_tenant_member === "boolean")
    return payload.is_tenant_member;
  if (typeof payload.tenant_member === "boolean") return payload.tenant_member;

  const at =
    payload.active_tenant || payload.activeTenant || payload.tenant || null;
  if (at && (at.member === true || (typeof at.role === "string" && at.role)))
    return true;

  if (Array.isArray(payload.memberships) && payload.memberships.length > 0)
    return true;
  if (Array.isArray(payload.tenants) && payload.tenants.length > 0) return true;

  return false;
}

function normalizeRBAC(payload) {
  // FAIL-CLOSED: payload must be an object
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Invalid RBAC payload (non-object)");
  }

  let user = payload.user || payload.profile || null;
  if (!user) {
    const keys = ["id", "email", "name", "username", "role", "role_name"];
    if (keys.some((k) => k in payload)) user = payload;
  }

  const role =
    (typeof payload.role === "string" && payload.role) ||
    payload.role_name ||
    user?.role ||
    "viewer";

  let perms =
    payload.permissions ??
    user?.permissions ??
    payload.perms ??
    payload.scopes ??
    null;

  if (!perms && typeof payload.permissions_csv === "string")
    perms = payload.permissions_csv;

  const active_tenant =
    payload.active_tenant || payload.activeTenant || payload.tenant || null;

  const is_tenant_member =
    payload.is_tenant_member ??
    payload.tenant_member ??
    deriveMembership({ ...payload, active_tenant });

  return {
    user,
    role,
    permissions: normalizePermissions(perms),
    active_tenant:
      active_tenant && typeof active_tenant === "object" ? active_tenant : null,
    is_tenant_member: Boolean(is_tenant_member),
  };
}

async function tryFetch(urls) {
  let lastErr;
  for (const u of urls) {
    try {
      // must be JSON for identity/RBAC
      // must be JSON for identity/RBAC
      const data = await request(u, {
        method: "GET",
        expectJson: true,
        timeoutMs: 15000,
      });

      if (data && data.enc) {
        throw new Error(
          "Encrypted RBAC payload is not supported in frontend. Configure backend RBAC endpoint to return plaintext JSON.",
        );
      }

      return data;
    } catch (e) {
      // keep trying other candidates only on 404/405
      if (e?.status === 404 || e?.status === 405) {
        lastErr = e;
        continue;
      }
      lastErr = e;
      throw e;
    }
  }
  throw lastErr || new Error("RBAC profile fetch failed");
}

export async function fetchRBAC(force = false) {
  if (_rbac && !force) return _rbac;
  if (_pending) return _pending;

  // Canonical endpoints only (avoid false positives from SPA fallback HTML routes)
  const candidates = ["/api/auth/rbac-me", "/api/auth/me"];

  _pending = (async () => {
    try {
      let data;
      try {
        data = await tryFetch(candidates);
      } catch (e) {
        if (Number(e?.status) === 401) {
          // refresh via auth helper (cookie-based, no Authorization)
          await refreshAccessToken();
          data = await tryFetch(candidates);
        } else {
          throw e;
        }
      }

      _rbac = normalizeRBAC(data);
      return _rbac;
    } finally {
      _pending = null;
    }
  })();

  return _pending;
}

export function hasAny(perms = []) {
  if (!perms?.length) return true;
  if (!_rbac) return false;
  const got = new Set(_rbac.permissions || []);
  return perms.some((p) => got.has(String(p).toLowerCase()));
}

export function hasAll(perms = []) {
  if (!perms?.length) return true;
  if (!_rbac) return false;
  const got = new Set(_rbac.permissions || []);
  return perms.every((p) => got.has(String(p).toLowerCase()));
}

export function clearRBACCache() {
  _rbac = null;
}
