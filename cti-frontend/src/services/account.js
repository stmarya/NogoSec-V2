// src/services/account.js
// Wrapper API untuk halaman Profile & Settings + Notifications (general) + Security
//
// FINAL FIX (2026-01):
// - Semua request lewat services/api.js (request/GET/POST/PUT) agar:
//   - Bearer token otomatis ke-attach
//   - refresh-once retry jalan
//   - tenant headers ikut
// - Fix DELETE /activity yang kadang 401 jika tanpa body (edge-case wrapper)
// - getSettings/patchSettings coba endpoint /users/me/settings dulu, fallback ke /users/me
// - getActivity(limit) pakai querystring eksplisit (lebih aman daripada GET params object)

import { GET, POST, PUT, request } from "./api";

// ---------- helpers ----------
function withQuery(path, params = {}) {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(
      ([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`,
    )
    .join("&");
  return qs ? `${path}${path.includes("?") ? "&" : "?"}${qs}` : path;
}

function safeObj(x) {
  return x && typeof x === "object" ? x : {};
}

// ---- Profile
export function getMe() {
  return GET("/api/users/me");
}

export function updateMe(payload) {
  return PUT("/api/users/me", payload);
}

// ---- Self Settings (timezone, theme, notifications JSON, dll)
// Prefer endpoint khusus settings bila tersedia.
export async function getSettings() {
  // 1) /users/me/settings (ideal)
  try {
    const data = await GET("/api/users/me/settings");
    return safeObj(data);
  } catch {
    // ignore
  }

  // 2) fallback /users/me (kalau settings digabung di profile)
  try {
    const data = await GET("/api/users/me");
    return safeObj(data);
  } catch {
    return {};
  }
}

export async function patchSettings(partial) {
  const body = safeObj(partial);

  // 1) /users/me/settings (ideal)
  try {
    return await request("/api/users/me/settings", {
      method: "PATCH",
      body,
    });
  } catch {
    // ignore
  }

  // 2) fallback /users/me
  return request("/api/users/me", {
    method: "PATCH",
    body,
  });
}

// ---- Activity & Sessions
export async function getActivity(limit = 50) {
  try {
    // lebih aman dari GET("/path", {limit}) karena implementasi GET bisa beda-beda
    return await GET(withQuery("/api/users/me/activity", { limit }));
  } catch {
    return [];
  }
}

export async function clearActivity() {
  try {
    // IMPORTANT: body {} untuk menghindari edge-case 401 pada wrapper tertentu
    await request("/api/users/me/activity", {
      method: "DELETE",
      body: {}, // <— krusial
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e?.message || "Failed to clear activity" };
  }
}

export async function getSessions() {
  try {
    return await GET("/api/users/me/sessions");
  } catch {
    return [];
  }
}

export async function revokeOtherSessions() {
  try {
    const res = await POST("/api/users/me/sessions/revoke-others", {}); // body {} biar konsisten
    return res?.ok === false ? res : { ok: true, ...safeObj(res) };
  } catch (e) {
    return { ok: false, error: e?.message || "Failed" };
  }
}

export async function revokeSession(sessionId) {
  const sid = String(sessionId || "").trim();
  if (!sid) return { ok: false, error: "Invalid session id" };

  try {
    const res = await request(
      `/api/users/me/sessions/${encodeURIComponent(sid)}`,
      {
        method: "DELETE",
        body: {},
      },
    );
    return res?.ok === false ? res : { ok: true, ...safeObj(res) };
  } catch (e) {
    return { ok: false, error: e?.message || "Failed" };
  }
}

// ---- Notifications (prefs general) — simpan di user_settings.notifications
const defaultPrefs = {
  channels: { email: true, in_app: true },
  categories: {
    security: {
      new_sign_in: true,
      failed_login: true,
      new_device: true,
      totp_disabled: true,
    },
    reports: { weekly_digest: false },
    cves: { new_critical: true },
    assets: { high_risk: true },
    tenant: { invite: true, role_changed: true },
  },
};

export async function getNotificationPrefs() {
  // Coba baca dari settings (notifications)
  try {
    const st = await getSettings();
    if (st && st.notifications) return st.notifications;
  } catch {
    // ignore
  }

  // Fallback endpoint khusus notifications (kalau ada)
  try {
    return await GET("/api/users/me/notifications");
  } catch {
    return defaultPrefs;
  }
}

export async function updateNotificationPrefs(prefs) {
  // Utama: PATCH settings (notifications)
  try {
    const st = await patchSettings({ notifications: prefs });
    if (st?.notifications) return st.notifications;
    return prefs;
  } catch {
    // ignore and fallback
  }

  // Fallback endpoint khusus notifications
  try {
    const res = await request("/api/users/me/notifications", {
      method: "PUT",
      body: prefs,
    });
    return res || prefs;
  } catch {
    throw new Error("Failed to save notification preferences");
  }
}

// ---- System feature flags (optional; fallback aman)
export async function getSystemFeatures() {
  try {
    const f = await GET("/api/system/features");
    return {
      EMAIL_ENABLED: Boolean(f?.EMAIL_ENABLED ?? true),
      OAUTH_ONLY: Boolean(f?.OAUTH_ONLY ?? false),
      TOTP_ENABLED: Boolean(f?.TOTP_ENABLED ?? true),
    };
  } catch {
    return { EMAIL_ENABLED: true, OAUTH_ONLY: false, TOTP_ENABLED: true };
  }
}

// ---- Security: Change Password
export async function changePassword({
  current_password,
  new_password,
  confirm_password,
}) {
  return POST("/api/auth/change-password", {
    current_password,
    new_password,
    confirm_password,
  });
}

// ---- Security: MFA / TOTP (Backend: /api/auth/mfa/*)

export function getMfaQR() {
  return GET("/api/auth/mfa/setup");
}

export async function enableMfa({ code }) {
  try {
    return await POST("/api/auth/mfa/verify", { code });
  } catch (error) {
    const detail = error?.data?.detail || error?.message;

    if (error?.status === 400) {
      if (detail?.includes("No MFA enrollment")) {
        throw new Error("MFA setup not found. Please refresh and try again.");
      } else if (detail?.includes("Invalid TOTP")) {
        throw new Error("Invalid code. Check your authenticator app.");
      } else if (detail?.includes("already enabled")) {
        throw new Error("MFA is already enabled.");
      }
    } else if (error?.status === 401) {
      throw new Error("Session expired. Please login again.");
    } else if (error?.status === 429) {
      throw new Error("Too many attempts. Please wait and try again.");
    }

    throw new Error(detail || "Failed to enable MFA.");
  }
}

export async function disableMfa({ code }) {
  try {
    return await POST("/api/auth/mfa/disable", { code });
  } catch (error) {
    const detail = error?.data?.detail || error?.message;

    if (error?.status === 401) {
      throw new Error("Session expired. Please login again.");
    } else if (error?.status === 400) {
      if (detail?.includes("not enabled")) {
        throw new Error("MFA is not enabled.");
      } else if (detail?.includes("Invalid")) {
        throw new Error("Invalid code. Check authenticator / backup code.");
      }
    } else if (error?.status === 429) {
      throw new Error("Too many attempts. Please wait and try again.");
    }

    throw new Error(detail || "Failed to disable MFA.");
  }
}

// ---- Delete Account
export function deleteAccount({ password, confirm_text }) {
  return POST("/api/users/me/delete", { password, confirm_text });
}

export function getBackupCodes() {
  return GET("/api/auth/mfa/backup-codes");
}
export function generateBackupCodes() {
  return POST("/api/auth/mfa/backup-codes", {});
}
export function regenBackupCodes() {
  return POST("/api/auth/mfa/backup-codes/regen", {});
}

// Legacy TOTP aliases
export async function totpEnroll() {
  return getMfaQR();
}
export async function totpVerify({ code }) {
  return enableMfa({ code });
}
export async function totpDisable({ code } = {}) {
  return disableMfa({ code });
}

export default {
  getMe,
  updateMe,
  getSettings,
  patchSettings,
  getActivity,
  clearActivity,
  getSessions,
  revokeOtherSessions,
  getNotificationPrefs,
  updateNotificationPrefs,
  getSystemFeatures,
  changePassword,
  getMfaQR,
  enableMfa,
  disableMfa,
  deleteAccount,
  getBackupCodes,
  generateBackupCodes,
  regenBackupCodes,
  totpEnroll,
  totpVerify,
  totpDisable,
};
