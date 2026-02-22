// src/pages/Settings.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  getMe,
  getActivity,
  getSessions,
  revokeOtherSessions,
  revokeSession,
  clearActivity,
  getNotificationPrefs,
  updateNotificationPrefs,
  getSettings,
  patchSettings,
  getSystemFeatures,
} from "../services/account";
import SecurityCard from "../components/SecurityCard";

// Default notification prefs jika backend belum ada data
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

function Card({ title, children, className = "" }) {
  return (
    <div
      className={`bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-zinc-200/70 dark:border-zinc-800 ${className}`}
    >
      {title && (
        <div className="px-5 py-4 border-b border-zinc-200/70 dark:border-zinc-800">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {title}
          </h3>
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

function Row({ label, children }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start py-3">
      <div className="sm:w-60 text-sm font-medium text-zinc-700 dark:text-zinc-300 pt-1">
        {label}
      </div>
      <div className="flex-1 text-sm text-zinc-900 dark:text-zinc-100">
        {children}
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition ${
        disabled ? "opacity-50 cursor-not-allowed " : ""
      }${checked ? "bg-blue-600" : "bg-zinc-300 dark:bg-zinc-700"}`}
      aria-pressed={checked}
      aria-disabled={disabled ? "true" : "false"}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-zinc-200 transition ${
          checked ? "translate-x-5" : "translate-x-1"
        }`}
      />
    </button>
  );
}

function Section({ title, children }) {
  return (
    <div className="mb-6">
      <div className="text-sm font-semibold mb-2">{title}</div>
      <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-xl border border-zinc-200/70 dark:border-zinc-800">
        {children}
      </div>
    </div>
  );
}

function CatToggle({ label, checked, onChange, disabled }) {
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <div className="text-sm">{label}</div>
      <Toggle checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

// ---------- Normalizers (biar cocok dengan backend payload apapun yg mirip) ----------
function guessBrowser(ua = "") {
  const s = String(ua || "").toLowerCase();
  if (!s) return "—";
  if (s.includes("edg/")) return "Edge";
  if (s.includes("chrome/") && !s.includes("edg/")) return "Chrome";
  if (s.includes("safari/") && !s.includes("chrome/")) return "Safari";
  if (s.includes("firefox/")) return "Firefox";
  return "Browser";
}

function guessDeviceType(ua = "") {
  const s = String(ua || "").toLowerCase();
  if (!s) return "Unknown";
  if (
    s.includes("bot") ||
    s.includes("spider") ||
    s.includes("crawler") ||
    s.includes("headless")
  ) {
    return "Bot";
  }
  if (s.includes("ipad") || s.includes("tablet")) return "Tablet";
  if (
    s.includes("mobile") ||
    s.includes("android") ||
    s.includes("iphone") ||
    s.includes("ipod")
  ) {
    return "Mobile";
  }
  if (s.includes("windows") || s.includes("macintosh") || s.includes("linux")) {
    return "Desktop";
  }
  return "Unknown";
}

function unwrapArray(resp) {
  if (Array.isArray(resp)) return resp;
  if (resp && Array.isArray(resp.items)) return resp.items;
  return [];
}

function normalizeActivityItem(a) {
  const ts = a?.ts || a?.date || a?.time || a?.created_at || a?.at || null;
  const ua = a?.device_ua || a?.user_agent || a?.ua || "";
  const status = String(a?.status || "").toLowerCase();
  const success = a?.success ?? status === "success";

  return {
    date: ts,
    ip: a?.ip || a?.remote_ip || a?.last_login_ip || "—",
    browser: a?.browser || guessBrowser(ua),
    user_agent: ua || "—",
    success: Boolean(success),
  };
}

function normalizeSessionItem(s) {
  const ua = s?.device_ua || s?.user_agent || "";
  return {
    session_id: s?.session_id,
    device_ua: ua || "Browser",
    browser: guessBrowser(ua),
    device_type: guessDeviceType(ua),
    ip: s?.ip || "—",
    last_seen_at: s?.last_seen_at || s?.last_seen || null,
    revoked_at: s?.revoked_at || null,
    current: Boolean(s?.current ?? s?.is_current),
  };
}

export default function SettingsPage() {
  const [me, setMe] = useState(null);
  const [activity, setActivity] = useState([]);
  const [sessions, setSessions] = useState([]);

  const [clearingActivity, setClearingActivity] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [revokingSessionId, setRevokingSessionId] = useState("");

  const [toast, setToast] = useState({
    show: false,
    message: "",
    type: "success",
  });

  // Notification prefs
  const [prefs, setPrefs] = useState(defaultPrefs);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savePrefsError, setSavePrefsError] = useState("");

  // Feature flags (email/totp/oauth-only)
  const [features, setFeatures] = useState({
    EMAIL_ENABLED: true,
    OAUTH_ONLY: false,
    TOTP_ENABLED: true,
  });

  // Settings object (timezone, dll.)
  const [tz, setTz] = useState("UTC");

  // timers for debounced saves
  const tzTimer = useRef(null);
  const prefsTimer = useRef(null);
  const toastTimer = useRef(null);

  const showToast = (message, type = "success", ms = 3000) => {
    setToast({ show: true, message, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      setToast({ show: false, message: "", type: "success" });
    }, ms);
  };

  const refreshActivity = async () => {
    const fresh = await getActivity(50).catch(() => []);
    setActivity(unwrapArray(fresh));
  };

  const refreshSessions = async () => {
    const fresh = await getSessions().catch(() => []);
    setSessions(unwrapArray(fresh));
  };

  // Load data on mount
  useEffect(() => {
    let alive = true;

    (async () => {
      try {
        const [profile, act, sess, np, st, flags] = await Promise.all([
          getMe(),
          getActivity(50).catch(() => []),
          getSessions().catch(() => []),
          getNotificationPrefs().catch(() => defaultPrefs),
          getSettings().catch(() => ({})),
          getSystemFeatures().catch(() => ({
            EMAIL_ENABLED: true,
            OAUTH_ONLY: false,
            TOTP_ENABLED: true,
          })),
        ]);
        if (!alive) return;

        setMe(profile);
        setActivity(unwrapArray(act));
        setSessions(unwrapArray(sess));
        setPrefs({ ...defaultPrefs, ...(np || {}) });
        setTz(st?.timezone || "UTC");
        setFeatures(flags);
      } catch (e) {
        if (alive) console.error(e);
      }
    })();

    return () => {
      alive = false;
      if (tzTimer.current) clearTimeout(tzTimer.current);
      if (prefsTimer.current) clearTimeout(prefsTimer.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const timezones = useMemo(() => {
    try {
      return Intl.supportedValuesOf("timeZone");
    } catch {
      return ["UTC"];
    }
  }, []);

  const uiActivity = useMemo(() => {
    return (Array.isArray(activity) ? activity : []).map(normalizeActivityItem);
  }, [activity]);

  const uiSessions = useMemo(() => {
    return (Array.isArray(sessions) ? sessions : []).map(normalizeSessionItem);
  }, [sessions]);

  // Debounced save for notification prefs
  const scheduleSavePrefs = (next) => {
    setPrefs(next);
    setSavePrefsError("");
    if (prefsTimer.current) clearTimeout(prefsTimer.current);
    prefsTimer.current = setTimeout(async () => {
      try {
        setSavingPrefs(true);
        await updateNotificationPrefs(next);
      } catch (e) {
        setSavePrefsError(e.message || "Failed to save");
      } finally {
        setSavingPrefs(false);
      }
    }, 600);
  };

  // Debounced save timezone
  const scheduleSaveTimezone = (nextTz) => {
    setTz(nextTz);
    if (tzTimer.current) clearTimeout(tzTimer.current);
    tzTimer.current = setTimeout(async () => {
      try {
        await patchSettings({ timezone: nextTz });
      } catch (e) {
        console.error(e);
      }
    }, 600);
  };

  const updateChannel = (key, val) =>
    scheduleSavePrefs({
      ...prefs,
      channels: { ...prefs.channels, [key]: val },
    });

  const updateCat = (section, key, val) =>
    scheduleSavePrefs({
      ...prefs,
      categories: {
        ...prefs.categories,
        [section]: { ...prefs.categories[section], [key]: val },
      },
    });

  const obfuscate = (s) => (s ? "•".repeat(10) : "—");

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
          Profile & Settings
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Kelola informasi akun, keamanan, dan notifikasi Anda.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Account Information */}
        <Card title="Account Information">
          <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
            <Row label="Name">
              <span>{me?.name || "—"}</span>
            </Row>
            <Row label="Email">
              <span>{me?.email || "—"}</span>
            </Row>

            <Row label="Password">
              <div>
                <span>{obfuscate(true)}</span>
                <div className="text-xs text-zinc-500 mt-1 leading-snug">
                  {features.OAUTH_ONLY
                    ? "Password dikelola oleh Google (OAuth)."
                    : "Jika login via Google, password dikelola oleh Google."}
                </div>
              </div>
            </Row>

            <Row label="Two-Factor Authentication">
              <div className="flex items-center gap-2">
                <div
                  className={`h-2.5 w-2.5 rounded-full ${
                    me?.mfa_enabled ? "bg-emerald-500" : "bg-zinc-400"
                  }`}
                  title={me?.mfa_enabled ? "Activated" : "Disabled"}
                />
                <span className="text-sm">
                  {me?.mfa_enabled ? "Activated" : "Disabled"}
                </span>
              </div>
            </Row>

            <Row label="Country">
              <span>{me?.country || "—"}</span>
            </Row>
            <Row label="Date Created">
              <span>
                {me?.created_at ? new Date(me.created_at).toUTCString() : "—"}
              </span>
            </Row>
            <Row label="Last Login Track">
              <span>
                {me?.last_login_at
                  ? new Date(me.last_login_at).toUTCString()
                  : "—"}
              </span>
            </Row>
            <Row label="Last Login IP">
              <span>{me?.last_login_ip || "—"}</span>
            </Row>

            <Row label="Timezone">
              <select
                className="w-full sm:w-auto rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm"
                value={tz}
                onChange={(e) => scheduleSaveTimezone(e.target.value)}
              >
                {timezones.map((tzv) => (
                  <option key={tzv} value={tzv}>
                    {tzv}
                  </option>
                ))}
              </select>
            </Row>

            <div className="pt-4">
              <button
                className="text-red-600 hover:text-red-700 text-sm font-medium"
                type="button"
                onClick={() => alert("Confirm delete account (open modal)…")}
              >
                Delete My Account
              </button>
            </div>
          </div>
        </Card>

        {/* Right: Login History */}
        <Card title="Login History">
          <div className="overflow-auto max-h-96 -mx-5 px-5">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-white dark:bg-zinc-900 z-10">
                <tr className="text-left text-zinc-600 dark:text-zinc-400">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">IP</th>
                  <th className="py-2 pr-4">Browser</th>
                  <th className="py-2 pr-4">User Agent</th>
                  <th className="py-2 pr-0">Status</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {uiActivity.map((a, i) => (
                  <tr
                    key={i}
                    className="border-t border-zinc-200/70 dark:border-zinc-800"
                  >
                    <td className="py-2 pr-4">
                      {a.date ? new Date(a.date).toUTCString() : "—"}
                    </td>
                    <td className="py-2 pr-4">{a.ip || "—"}</td>
                    <td className="py-2 pr-4">{a.browser || "—"}</td>
                    <td className="py-2 pr-4">
                      <div
                        className="truncate max-w-[360px]"
                        title={a.user_agent || ""}
                      >
                        {a.user_agent || "—"}
                      </div>
                    </td>
                    <td className="py-2 pr-0">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${
                          a.success
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                            : "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            a.success ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                        {a.success ? "Success" : "Failed"}
                      </span>
                    </td>
                  </tr>
                ))}
                {!uiActivity.length && (
                  <tr>
                    <td colSpan={5} className="py-6 text-zinc-500 text-center">
                      No activity.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {uiActivity.length > 0 && (
            <div className="mt-3 flex items-center justify-between px-5">
              <div className="text-xs text-zinc-500">
                Showing {uiActivity.length} most recent login
                {uiActivity.length !== 1 ? "s" : ""}
              </div>
              <button
                type="button"
                disabled={clearingActivity}
                onClick={async () => {
                  if (
                    !window.confirm(
                      "Are you sure you want to clear all login history? This action cannot be undone.",
                    )
                  )
                    return;

                  setClearingActivity(true);
                  try {
                    const result = await clearActivity();
                    if (result.ok) {
                      await refreshActivity();
                      showToast(
                        "Login history cleared successfully",
                        "success",
                        3000,
                      );
                    } else {
                      showToast(
                        result.error || "Failed to clear history",
                        "error",
                        5000,
                      );
                    }
                  } catch (e) {
                    console.error("Error clearing history:", e);
                    showToast(
                      "Error clearing history. Please try again.",
                      "error",
                      5000,
                    );
                  } finally {
                    setClearingActivity(false);
                  }
                }}
                className={`text-xs font-medium transition-colors ${
                  clearingActivity
                    ? "text-rose-400 cursor-not-allowed opacity-50"
                    : "text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
                }`}
              >
                {clearingActivity ? "Clearing..." : "Clear History"}
              </button>
            </div>
          )}

          <div className="mt-6">
            <div className="text-xs font-medium text-zinc-500 mb-2">
              Active sessions
            </div>

            <div className="overflow-auto max-h-96 space-y-2">
              {uiSessions.map((s, idx) => {
                const label = s.current
                  ? "Current"
                  : s.revoked_at
                    ? "Revoked"
                    : "Active";
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between rounded-xl border border-zinc-200/70 dark:border-zinc-800 px-3 py-2"
                  >
                    <div className="text-sm">
                      <div className="text-zinc-900 dark:text-zinc-100">
                        {s.browser || "Browser"}
                        <span className="ml-2 text-xs text-zinc-500">
                          {s.device_type}
                        </span>
                      </div>
                      <div className="text-zinc-500">
                        {s.ip || "—"} •{" "}
                        {s.last_seen_at
                          ? new Date(s.last_seen_at).toUTCString()
                          : "—"}
                      </div>
                    </div>
                    <div className="text-xs">{label}</div>
                    {!s.current && !s.revoked_at && s.session_id && (
                      <button
                        type="button"
                        disabled={revokingSessionId === s.session_id}
                        className={`ml-3 px-2 py-1 rounded text-xs ${
                          revokingSessionId === s.session_id
                            ? "bg-zinc-100 dark:bg-zinc-800 opacity-60 cursor-not-allowed"
                            : "bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-900/20 dark:text-rose-300 dark:hover:bg-rose-900/30"
                        }`}
                        onClick={async () => {
                          if (!window.confirm("Revoke this session?")) return;

                          setRevokingSessionId(s.session_id);
                          try {
                            const res = await revokeSession(s.session_id);
                            if (res?.ok === false)
                              throw new Error(res.error || "Failed");

                            await refreshSessions();
                            showToast("Session revoked", "success", 3000);
                          } catch (e) {
                            showToast(e?.message || "Failed", "error", 5000);
                          } finally {
                            setRevokingSessionId("");
                          }
                        }}
                      >
                        {revokingSessionId === s.session_id
                          ? "Revoking..."
                          : "Revoke"}
                      </button>
                    )}
                  </div>
                );
              })}
              {!uiSessions.length && (
                <div className="text-sm text-zinc-500">No active sessions.</div>
              )}
            </div>

            <div className="mt-3">
              <button
                type="button"
                disabled={revokingOthers}
                className={`px-3 py-2 rounded-lg text-sm ${
                  revokingOthers
                    ? "bg-zinc-100 dark:bg-zinc-800 opacity-60 cursor-not-allowed"
                    : "bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70"
                }`}
                onClick={async () => {
                  if (
                    !window.confirm(
                      "Sign out other sessions? Your current session will stay active.",
                    )
                  )
                    return;

                  setRevokingOthers(true);
                  try {
                    const res = await revokeOtherSessions();
                    if (res?.ok === false)
                      throw new Error(res.error || "Failed");

                    await refreshSessions();
                    showToast("Other sessions revoked", "success", 3000);
                  } catch (e) {
                    showToast(e?.message || "Failed", "error", 5000);
                  } finally {
                    setRevokingOthers(false);
                  }
                }}
              >
                {revokingOthers ? "Signing out..." : "Sign out other sessions"}
              </button>
            </div>
          </div>
        </Card>

        {/* Security (Change Password + TOTP) */}
        <SecurityCard
          me={me}
          setMe={setMe}
          features={features}
          className="lg:col-span-2"
        />

        {/* Notifications */}
        <Card title="Notifications" className="lg:col-span-2">
          <div className="mb-4">
            <div className="text-sm text-zinc-600 dark:text-zinc-400">
              Atur notifikasi umum untuk keamanan, laporan, CVE, aset, dan
              tenant. Perubahan disimpan otomatis.
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Channels */}
            <div className="md:col-span-1">
              <div className="text-sm font-semibold mb-3">Channels</div>
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm">Email</div>
                    <div className="text-xs text-zinc-500">
                      Kirim lewat email terverifikasi
                    </div>
                    {!features.EMAIL_ENABLED && (
                      <div className="text-xs text-amber-600 mt-1">
                        Email channel disabled (SMTP not configured)
                      </div>
                    )}
                  </div>
                  <Toggle
                    checked={!!prefs.channels.email}
                    onChange={(v) => updateChannel("email", v)}
                    disabled={!features.EMAIL_ENABLED}
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm">In-app</div>
                    <div className="text-xs text-zinc-500">
                      Tampilkan di panel notifikasi aplikasi
                    </div>
                  </div>
                  <Toggle
                    checked={!!prefs.channels.in_app}
                    onChange={(v) => updateChannel("in_app", v)}
                  />
                </div>
              </div>
              <div className="mt-4 text-xs text-zinc-500" aria-live="polite">
                Status:{" "}
                {savingPrefs
                  ? "Saving…"
                  : savePrefsError
                    ? `Failed: ${savePrefsError}`
                    : "Saved"}
              </div>
            </div>

            {/* Categories */}
            <div className="md:col-span-2">
              <Section title="Security">
                <CatToggle
                  label="New sign-in"
                  checked={!!prefs.categories.security.new_sign_in}
                  onChange={(v) => updateCat("security", "new_sign_in", v)}
                />
                <CatToggle
                  label="Failed login"
                  checked={!!prefs.categories.security.failed_login}
                  onChange={(v) => updateCat("security", "failed_login", v)}
                />
                <CatToggle
                  label="New device"
                  checked={!!prefs.categories.security.new_device}
                  onChange={(v) => updateCat("security", "new_device", v)}
                />
                <CatToggle
                  label="TOTP disabled"
                  checked={!!prefs.categories.security.totp_disabled}
                  onChange={(v) => updateCat("security", "totp_disabled", v)}
                />
              </Section>

              <Section title="Reports">
                <CatToggle
                  label="Weekly digest"
                  checked={!!prefs.categories.reports.weekly_digest}
                  onChange={(v) => updateCat("reports", "weekly_digest", v)}
                />
              </Section>

              <Section title="CVE & Vulnerabilities">
                <CatToggle
                  label="New critical CVE"
                  checked={!!prefs.categories.cves.new_critical}
                  onChange={(v) => updateCat("cves", "new_critical", v)}
                />
              </Section>

              <Section title="Assets">
                <CatToggle
                  label="High-risk asset detected"
                  checked={!!prefs.categories.assets.high_risk}
                  onChange={(v) => updateCat("assets", "high_risk", v)}
                />
              </Section>

              <Section title="Tenant">
                <CatToggle
                  label="Invitation received"
                  checked={!!prefs.categories.tenant.invite}
                  onChange={(v) => updateCat("tenant", "invite", v)}
                />
                <CatToggle
                  label="Role changed"
                  checked={!!prefs.categories.tenant.role_changed}
                  onChange={(v) => updateCat("tenant", "role_changed", v)}
                />
              </Section>
            </div>
          </div>
        </Card>
      </div>

      {/* Toast Notification */}
      {toast.show && (
        <div
          className="fixed bottom-6 right-6 z-50 animate-slide-up"
          role="alert"
          aria-live="polite"
        >
          <div
            className={`rounded-xl shadow-lg px-5 py-4 max-w-md border ${
              toast.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800"
                : "bg-rose-50 dark:bg-rose-900/20 border-rose-200 dark:border-rose-800"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <p
                  className={`text-sm font-medium ${
                    toast.type === "success"
                      ? "text-emerald-900 dark:text-emerald-100"
                      : "text-rose-900 dark:text-rose-100"
                  }`}
                >
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setToast({ show: false, message: "", type: "success" })
                }
                className={`flex-shrink-0 rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/5 transition-colors ${
                  toast.type === "success"
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
                aria-label="Close"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
