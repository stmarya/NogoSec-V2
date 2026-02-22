// cti-frontend/src/components/ProfileSettingsModal.jsx
import React, { useEffect, useState } from "react";
import { POST, buildApiUrl } from "../services/api";
import account from "../services/account";
import { QRCodeCanvas } from "qrcode.react";

function Tab({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      className={
        "px-3 py-2 text-sm rounded-md " +
        (active
          ? "bg-blue-600 text-white"
          : "bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-gray-100")
      }
    >
      {children}
    </button>
  );
}

function getSelectedTenant() {
  try {
    return (
      sessionStorage.getItem("selected_tenant") ||
      localStorage.getItem("selected_tenant") ||
      ""
    );
  } catch {
    return "";
  }
}
function setSelectedTenant(slug) {
  try {
    if (slug) sessionStorage.setItem("selected_tenant", slug);
  } catch {}
}

export default function ProfileSettingsModal({
  open,
  onClose,
  initialTab = "account",
}) {
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab || "account");
  }, [open, initialTab]);

  // ---------- privilege gating (admin only) ----------
  const [canSwitchTenants, setCanSwitchTenants] = useState(false);
  const detectPrivileges = async () => {
    try {
      const r = await fetch(buildApiUrl("/auth/rbac-me"), {
        credentials: "include",
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        const perms = d?.permissions || d?.perms || [];
        const roles = d?.roles || [];
        const role = d?.role;
        const allowed =
          (Array.isArray(perms) && perms.includes("tenant:switch")) ||
          (Array.isArray(roles) && roles.includes("rbac_admin")) ||
          (role && /admin/i.test(String(role)));
        setCanSwitchTenants(!!allowed);
        return;
      }
    } catch {}
    try {
      const r = await fetch(buildApiUrl("/auth/me"), {
        credentials: "include",
      });
      const d = await r.json().catch(() => ({}));
      const role = d?.role;
      const perms = d?.permissions;
      const allowed =
        (Array.isArray(perms) && perms.includes("tenant:switch")) ||
        (role && /admin/i.test(String(role)));
      setCanSwitchTenants(!!allowed);
    } catch {}
  };

  // ============= ACCOUNT =============
  const [me, setMe] = useState({ name: "", email: "" });
  const [savingMe, setSavingMe] = useState(false);

  // use account.getMe
  const loadMe = async () => {
    try {
      const data = await account.getMe();
      setMe({ name: data?.name || "", email: data?.email || "" });
    } catch (e) {
      if (e?.response?.status !== 401) throw e;
    }
  };

  // use account.updateMe
  const saveMe = async (e) => {
    e?.preventDefault?.();
    setSavingMe(true);
    try {
      await account.updateMe(me);
      setSavingMe(false);
      try {
        window.dispatchEvent(new CustomEvent("profile:updated"));
      } catch {}
    } catch (e) {
      setSavingMe(false);
      alert(e?.message || "Failed to update profile");
    }
  };

  // Change Email (verified) -> stays using raw fetch / or ideally moved to account.js but keeping limited scope for now
  // Using generic api request helper would be better but let's stick to fixing the known broken parts first (MFA/Security)
  // For consistency, let's keep email change as is or use POST helper if available.
  // account.js doesn't have email change helpers yet.
  // IMPORTANT: The prompt issue was specifically about Security/MFA.
  // However, raw fetch in loadMe/saveMe was also broken.

  const [newEmail, setNewEmail] = useState("");
  const [emailToken, setEmailToken] = useState("");
  const [emailMsg, setEmailMsg] = useState("");
  const ALLOW_RETURN_TOKEN = process.env.NODE_ENV !== "production";

  const requestChangeEmail = async (e) => {
    e?.preventDefault?.();
    setEmailMsg("");
    try {
      const requestUrl = ALLOW_RETURN_TOKEN
        ? `${buildApiUrl("/auth/email-change/request")}?return_token=1`
        : buildApiUrl("/auth/email-change/request");
      const d = await POST(requestUrl, { new_email: newEmail });
      setEmailMsg(
        ALLOW_RETURN_TOKEN
          ? "Verification token issued. Check your email. (Dev: token shown below)"
          : "Verification email sent. Check your inbox.",
      );
      if (ALLOW_RETURN_TOKEN && d?.token) setEmailToken(d.token);
      if (!ALLOW_RETURN_TOKEN) setEmailToken("");
    } catch (e) {
      setEmailMsg(e?.message || "Failed");
    }
  };
  const confirmChangeEmail = async (e) => {
    e?.preventDefault?.();
    setEmailMsg("");
    try {
      await POST(buildApiUrl("/auth/email-change/confirm"), {
        token: emailToken,
      });
      setEmailMsg("Email updated.");
      await loadMe();
    } catch (e) {
      setEmailMsg(e?.message || "Failed");
    }
  };

  // ============= SECURITY =============
  const [pwd, setPwd] = useState({ current: "", new1: "", new2: "" });
  const [secMsg, setSecMsg] = useState("");

  const doChangePassword = async (e) => {
    e.preventDefault();
    setSecMsg("");
    if (!pwd.new1 || pwd.new1 !== pwd.new2) {
      setSecMsg("New password & confirmation do not match");
      return;
    }
    try {
      await account.changePassword({
        current_password: pwd.current,
        new_password: pwd.new1,
        confirm_password: pwd.new2,
      });
      setSecMsg("Password changed");
    } catch (e) {
      setSecMsg(e?.message || "Failed to change password");
    }
  };

  // MFA (TOTP) - Enhanced state management
  const [mfa, setMfa] = useState({
    enabled: false,
    secret: "",
    otpauth_url: "",
  });
  const [mfaEnableCode, setMfaEnableCode] = useState("");
  const [mfaDisableCode, setMfaDisableCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState({
    setup: false,
    enable: false,
    disable: false,
  });
  const [mfaError, setMfaError] = useState("");

  const loadMfa = async () => {
    setMfaLoading((prev) => ({ ...prev, setup: true }));
    setMfaError("");
    try {
      // Load QR code for setup
      const d = await account.getMfaQR();
      if (d?.secret || d?.otpauth_url) {
        setMfa((s) => ({ ...s, ...d }));
      }
    } catch (e) {
      console.error("Failed to load MFA setup:", e);
      // Don't show error for already-enabled case
      if (!e?.message?.includes("already enabled")) {
        setMfaError("Failed to load MFA setup. Please refresh the page.");
      }
    } finally {
      setMfaLoading((prev) => ({ ...prev, setup: false }));
    }
  };

  const loadMfaStatus = async () => {
    try {
      // Check current MFA status from user profile
      const userInfo = await account.getMe();
      setMfa((prev) => ({
        ...prev,
        enabled: Boolean(userInfo?.mfa_enabled),
      }));
    } catch (e) {
      console.error("Failed to load MFA status:", e);
    }
  };

  const doEnableMfa = async (e) => {
    e.preventDefault();
    setMfaError("");

    // Client-side validation
    const code = mfaEnableCode.trim().replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) {
      setMfaError(
        "Please enter a valid 6-digit code from your authenticator app",
      );
      return;
    }

    setMfaLoading((prev) => ({ ...prev, enable: true }));
    try {
      const result = await account.enableMfa({ code });

      // Refresh state from backend
      await Promise.all([loadMfaStatus(), loadBackupStatus()]);

      setMfaEnableCode(""); // Clear input
      setSecMsg(
        "Two-Factor Authentication enabled successfully! Please save your backup codes.",
      );

      // Show backup codes if returned
      if (result?.backup_codes) {
        setCodesView(result.backup_codes);
      }
    } catch (e) {
      const msg = e?.message || e?.data?.detail || "Failed to enable MFA";
      setMfaError(msg);
    } finally {
      setMfaLoading((prev) => ({ ...prev, enable: false }));
    }
  };

  const doDisableMfa = async (e) => {
    e.preventDefault();
    setMfaError("");

    const code = mfaDisableCode.trim().replace(/\s/g, "");
    if (!code) {
      setMfaError("Please enter your TOTP code or backup code to disable MFA");
      return;
    }

    // Confirmation dialog
    if (
      !window.confirm(
        "Are you sure you want to disable Two-Factor Authentication?\n\n" +
          "This will make your account less secure.",
      )
    ) {
      return;
    }

    setMfaLoading((prev) => ({ ...prev, disable: true }));
    try {
      await account.disableMfa({ code });

      // Refresh state from backend
      await Promise.all([loadMfaStatus(), loadBackupStatus()]);

      setMfaDisableCode(""); // Clear input
      setCodesView(null); // Clear backup codes
      setSecMsg("Two-Factor Authentication has been disabled.");
    } catch (e) {
      const msg = e?.message || e?.data?.detail || "Failed to disable MFA";
      setMfaError(msg);
    } finally {
      setMfaLoading((prev) => ({ ...prev, disable: false }));
    }
  };

  // Backup Codes
  const [codesStatus, setCodesStatus] = useState({
    total: 0,
    remaining: 0,
    last_generated_at: null,
  });
  const [codesView, setCodesView] = useState(null);

  const loadBackupStatus = async () => {
    try {
      const d = await account.getBackupCodes();
      setCodesStatus(d || {});
    } catch {}
  };
  const generateCodes = async () => {
    try {
      const d = await account.generateBackupCodes();
      if (d?.backup_codes) {
        setCodesView(d.backup_codes);
        // Refresh status locally or reload
        loadBackupStatus();
      }
    } catch (e) {
      alert(e?.message || "Failed");
    }
  };
  const regenCodes = async () => {
    if (!window.confirm("Regenerate backup codes? Old codes will be invalid."))
      return;
    try {
      const d = await account.regenBackupCodes();
      if (d?.backup_codes) {
        setCodesView(d.backup_codes);
        loadBackupStatus();
      }
    } catch (e) {
      alert(e?.message || "Failed");
    }
  };

  // Sessions
  const [sessions, setSessions] = useState([]);
  const loadSessions = async () => {
    const r = await fetch(buildApiUrl("/auth/sessions"), {
      credentials: "include",
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && Array.isArray(d?.items)) setSessions(d.items);
  };
  const logoutOthers = async () => {
    await fetch(buildApiUrl("/auth/logout-others"), {
      method: "POST",
      credentials: "include",
    });
    await loadSessions();
  };
  const revokeOne = async (sid) => {
    await fetch(buildApiUrl(`/auth/sessions/${encodeURIComponent(sid)}`), {
      method: "DELETE",
      credentials: "include",
    });
    await loadSessions();
  };

  // Audit log (me) — soft-fail kalau endpoint belum ada
  const [audit, setAudit] = useState([]);
  const loadAudit = async () => {
    try {
      const r = await fetch(`${buildApiUrl("/audit/me")}?limit=20`, {
        credentials: "include",
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && Array.isArray(d?.items)) setAudit(d.items);
    } catch {}
  };

  // ============= TENANTS =============
  const [tenants, setTenants] = useState([]);
  const [tenantMsg, setTenantMsg] = useState("");

  const loadTenants = async () => {
    const r = await fetch(buildApiUrl("/api/auth/me-tenants"), {
      credentials: "include",
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
    setTenants(Array.isArray(d?.memberships) ? d.memberships : []);
  };
  const switchTenantNow = (slug) => {
    setSelectedTenant(slug);
    try {
      window.dispatchEvent(
        new CustomEvent("tenant:changed", { detail: { slug } }),
      );
    } catch {}
    setTenantMsg(`Switched to ${slug}`);
  };
  const setDefaultTenant = async (slug) => {
    try {
      const r = await fetch(buildApiUrl("/api/users/me/settings"), {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ default_tenant_slug: slug }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        alert(d?.detail || `HTTP ${r.status}`);
        return;
      }
      try {
        localStorage.setItem("selected_tenant", slug);
      } catch {}
      setTenantMsg(`Default tenant set to ${slug}`);
    } catch (e) {
      console.error(e);
      alert("Failed to set default tenant");
    }
  };

  // ============= NOTIFICATIONS (per-tenant) =============
  const [notif, setNotif] = useState({
    email_enabled: true,
    telegram_enabled: false,
    whatsapp_enabled: false,
    telegram_chat_id: "",
    whatsapp_number: "",
  });
  const [notifMsg, setNotifMsg] = useState("");
  const loadNotif = async () => {
    const r = await fetch(buildApiUrl("/api/users/me/notifications"), {
      credentials: "include",
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
    setNotif((s) => ({ ...s, ...d }));
  };
  const saveNotif = async (e) => {
    e?.preventDefault?.();
    const r = await fetch(buildApiUrl("/api/users/me/notifications"), {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(notif),
    });
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      alert(d?.detail || `HTTP ${r.status}`);
    } else {
      setNotifMsg("Saved.");
      setTimeout(() => setNotifMsg(""), 1500);
    }
  };
  const sendTestNotif = async () => {
    setNotifMsg("");
    const r = await fetch(buildApiUrl("/api/users/me/notifications/test"), {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: !!notif.email_enabled,
        telegram: !!notif.telegram_enabled,
        whatsapp: !!notif.whatsapp_enabled,
        message: "Test notification from Profile Settings",
      }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) {
      const res = d?.result || d;
      const parts = [];
      if (typeof res?.email !== "undefined")
        parts.push(`Email:${res.email ? "✓" : "×"}`);
      if (typeof res?.telegram !== "undefined")
        parts.push(`Telegram:${res.telegram ? "✓" : "×"}`);
      if (typeof res?.whatsapp !== "undefined")
        parts.push(`WhatsApp:${res.whatsapp ? "✓" : "×"}`);
      setNotifMsg(`Test sent → ${parts.join(" | ")}`);
    } else {
      setNotifMsg(d?.detail || `HTTP ${r.status}`);
    }
    setTimeout(() => setNotifMsg(""), 4000);
  };

  // boot - load MFA status on open
  useEffect(() => {
    if (!open) return;
    Promise.allSettled([
      detectPrivileges(),
      loadMe(),
      loadTenants(),
      loadMfa(),
      loadMfaStatus(), // Check if MFA is enabled
      loadNotif(),
      loadBackupStatus(),
      loadSessions(),
      loadAudit(),
    ]).catch(() => {});
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-4xl rounded-2xl bg-white dark:bg-gray-900 p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">Profile &amp; Settings</h3>
          <button className="text-sm opacity-80" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="flex gap-2 mb-4">
          <Tab active={tab === "account"} onClick={() => setTab("account")}>
            Account
          </Tab>
          <Tab active={tab === "security"} onClick={() => setTab("security")}>
            Security
          </Tab>
          <Tab active={tab === "tenants"} onClick={() => setTab("tenants")}>
            Tenants &amp; Roles
          </Tab>
          <Tab
            active={tab === "notifications"}
            onClick={() => setTab("notifications")}
          >
            Notifications
          </Tab>
        </div>

        {/* ACCOUNT */}
        {tab === "account" && (
          <div className="space-y-6">
            <form onSubmit={saveMe} className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm mb-1">Name</label>
                <input
                  className="w-full rounded-md border px-3 py-2"
                  value={me.name}
                  onChange={(e) => setMe({ ...me, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm mb-1">Email</label>
                <input
                  type="email"
                  className="w-full rounded-md border px-3 py-2"
                  value={me.email}
                  onChange={(e) => setMe({ ...me, email: e.target.value })}
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 border rounded-md"
                >
                  Close
                </button>
                <button
                  disabled={savingMe}
                  className="px-3 py-2 bg-blue-600 text-white rounded-md"
                >
                  {savingMe ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>

            {/* Verified change email */}
            <div className="p-4 border rounded-md">
              <h4 className="font-semibold mb-2">Change email (verified)</h4>
              <form onSubmit={requestChangeEmail} className="flex gap-2 mb-2">
                <input
                  type="email"
                  placeholder="New email address"
                  className="rounded-md border px-3 py-2 flex-1"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                />
                <button className="px-3 py-2 rounded-md border">Request</button>
              </form>
              <form
                onSubmit={confirmChangeEmail}
                className="flex gap-2 items-center"
              >
                <input
                  placeholder="Verification token"
                  className="rounded-md border px-3 py-2 flex-1"
                  value={emailToken}
                  onChange={(e) => setEmailToken(e.target.value)}
                />
                <button className="px-3 py-2 rounded-md bg-blue-600 text-white">
                  Confirm
                </button>
              </form>
              {emailMsg && (
                <div className="text-sm mt-2 opacity-80">{emailMsg}</div>
              )}
            </div>
          </div>
        )}

        {/* SECURITY */}
        {tab === "security" && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 gap-6">
              <form onSubmit={doChangePassword} className="space-y-3">
                <h4 className="font-semibold mb-1">Change password</h4>
                <input
                  type="password"
                  placeholder="Current password"
                  className="w-full rounded-md border px-3 py-2"
                  onChange={(e) => setPwd({ ...pwd, current: e.target.value })}
                />
                <input
                  type="password"
                  placeholder="New password (min 12 chars)"
                  className="w-full rounded-md border px-3 py-2"
                  onChange={(e) => setPwd({ ...pwd, new1: e.target.value })}
                />
                <input
                  type="password"
                  placeholder="Confirm new password"
                  className="w-full rounded-md border px-3 py-2"
                  onChange={(e) => setPwd({ ...pwd, new2: e.target.value })}
                />
                {secMsg && <div className="text-sm opacity-80">{secMsg}</div>}
                <button className="px-3 py-2 bg-blue-600 text-white rounded-md">
                  Update Password
                </button>
              </form>

              <div className="space-y-3">
                <h4 className="font-semibold mb-1">Two-factor (TOTP)</h4>

                {/* Error display */}
                {mfaError && (
                  <div className="text-sm text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 p-2 rounded">
                    {mfaError}
                  </div>
                )}

                {mfa.enabled ? (
                  <>
                    <div className="text-sm mb-2">
                      ✅ MFA is enabled. To disable, enter code:
                    </div>
                    <form
                      onSubmit={doDisableMfa}
                      className="flex gap-2 items-center"
                    >
                      <input
                        placeholder="TOTP or backup code"
                        className="rounded-md border px-3 py-2 flex-1"
                        value={mfaDisableCode}
                        onChange={(e) => setMfaDisableCode(e.target.value)}
                        disabled={mfaLoading.disable}
                      />
                      <button
                        className="px-3 py-2 bg-red-600 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                        disabled={mfaLoading.disable}
                      >
                        {mfaLoading.disable ? "Disabling..." : "Disable MFA"}
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    {mfaLoading.setup ? (
                      <div className="text-sm opacity-70">Loading setup...</div>
                    ) : (
                      <>
                        {mfa.otpauth_url && (
                          <div className="p-2 border rounded-md">
                            <QRCodeCanvas value={mfa.otpauth_url} size={160} />
                          </div>
                        )}
                        <div className="text-xs opacity-80">
                          Secret: <code>{mfa.secret || "-"}</code>
                        </div>
                        <form
                          onSubmit={doEnableMfa}
                          className="flex gap-2 items-center"
                        >
                          <input
                            placeholder="Enter 6-digit code"
                            className="rounded-md border px-3 py-2 flex-1"
                            value={mfaEnableCode}
                            onChange={(e) => setMfaEnableCode(e.target.value)}
                            disabled={mfaLoading.enable}
                            maxLength={6}
                          />
                          <button
                            className="px-3 py-2 bg-blue-600 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={mfaLoading.enable}
                          >
                            {mfaLoading.enable
                              ? "Verifying..."
                              : "Verify & Enable"}
                          </button>
                        </form>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-6">
              <div>
                <h4 className="font-semibold mb-2">MFA Backup codes</h4>
                <div className="text-sm mb-2">
                  Remaining: <b>{codesStatus.remaining}</b> /{" "}
                  {codesStatus.total}{" "}
                  {codesStatus.last_generated_at && (
                    <span className="opacity-70">
                      {" "}
                      (last generated:{" "}
                      {new Date(codesStatus.last_generated_at).toLocaleString()}
                      )
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={generateCodes}
                    className="px-3 py-2 rounded-md border"
                  >
                    Generate
                  </button>
                  <button
                    onClick={regenCodes}
                    className="px-3 py-2 rounded-md bg-blue-600 text-white"
                  >
                    Regenerate
                  </button>
                </div>
              </div>
              <div>
                {Array.isArray(codesView) && codesView.length > 0 && (
                  <div className="p-3 border rounded-md">
                    <div className="text-sm mb-2">
                      Copy and store these codes safely. They will be shown{" "}
                      <b>once</b>.
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {codesView.map((c, i) => (
                        <code
                          key={i}
                          className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-800"
                        >
                          {c}
                        </code>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <h4 className="font-semibold">Active sessions</h4>
                <button
                  onClick={logoutOthers}
                  className="px-3 py-2 rounded-md bg-red-600 text-white"
                >
                  Sign out other sessions
                </button>
              </div>
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100 dark:bg-gray-800">
                    <tr>
                      <th className="text-left p-2">Device / UA</th>
                      <th className="text-left p-2">IP</th>
                      <th className="text-left p-2">Last seen</th>
                      <th className="text-left p-2">Status</th>
                      <th className="text-right p-2">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr
                        key={s.session_id}
                        className="odd:bg-white even:bg-gray-50 dark:odd:bg-gray-900 dark:even:bg-gray-800"
                      >
                        <td className="p-2">{s.user_agent || "-"}</td>
                        <td className="p-2">{s.ip || "-"}</td>
                        <td className="p-2">
                          {s.last_seen_at
                            ? new Date(s.last_seen_at).toLocaleString()
                            : s.created_at
                              ? new Date(s.created_at).toLocaleString()
                              : "-"}
                        </td>
                        <td className="p-2">
                          {s.revoked
                            ? "Revoked"
                            : s.is_current
                              ? "Current"
                              : "Active"}
                        </td>
                        <td className="p-2 text-right">
                          {!s.is_current && !s.revoked ? (
                            <button
                              onClick={() => revokeOne(s.session_id)}
                              className="px-2 py-1 rounded border"
                            >
                              Sign out
                            </button>
                          ) : (
                            <span className="opacity-50">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!sessions.length && (
                      <tr>
                        <td colSpan={5} className="p-3 text-center opacity-70">
                          No sessions.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div>
              <h4 className="font-semibold mb-2">Recent activity</h4>
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-gray-100 dark:bg-gray-800">
                    <tr>
                      <th className="text-left p-2">Time</th>
                      <th className="text-left p-2">Event</th>
                      <th className="text-left p-2">Details</th>
                      <th className="text-left p-2">IP</th>
                      <th className="text-left p-2">UA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map((a) => (
                      <tr
                        key={a.id}
                        className="odd:bg-white even:bg-gray-50 dark:odd:bg-gray-900 dark:even:bg-gray-800"
                      >
                        <td className="p-2">
                          {a.created_at
                            ? new Date(a.created_at).toLocaleString()
                            : "-"}
                        </td>
                        <td className="p-2">{a.event_type}</td>
                        <td className="p-2">
                          <code className="text-xs block max-w-[28rem] overflow-hidden text-ellipsis whitespace-nowrap">
                            {typeof a.details === "object"
                              ? JSON.stringify(a.details)
                              : String(a.details || "")}
                          </code>
                        </td>
                        <td className="p-2">{a.ip || "-"}</td>
                        <td className="p-2">
                          <span className="text-xs block max-w-[20rem] overflow-hidden text-ellipsis whitespace-nowrap">
                            {a.user_agent || "-"}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {!audit.length && (
                      <tr>
                        <td colSpan={5} className="p-3 text-center opacity-70">
                          No activity.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TENANTS */}
        {tab === "tenants" && (
          <div>
            <div className="text-xs mb-2 opacity-70">
              Active tenant: <b>{getSelectedTenant() || "(none)"}</b>
            </div>
            <div className="text-xs mb-4 text-green-700">{tenantMsg}</div>
            <table className="w-full text-sm border rounded-md overflow-hidden">
              <thead className="bg-gray-100 dark:bg-gray-800">
                <tr>
                  <th className="text-left p-2">Tenant</th>
                  <th className="text-left p-2">Slug</th>
                  <th className="text-left p-2">Role</th>
                  <th className="text-right p-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((t) => (
                  <tr
                    key={t.id || t.slug}
                    className="odd:bg-white even:bg-gray-50 dark:odd:bg-gray-900 dark:even:bg-gray-800"
                  >
                    <td className="p-2">{t.name}</td>
                    <td className="p-2">{t.slug}</td>
                    <td className="p-2">
                      <span className="px-2 py-1 rounded bg-gray-200 dark:bg-gray-700">
                        {t.role}
                      </span>
                    </td>
                    <td className="p-2 text-right">
                      {canSwitchTenants ? (
                        <>
                          <button
                            onClick={() => switchTenantNow(t.slug)}
                            className="px-2 py-1 mr-2 rounded bg-blue-600 text-white"
                          >
                            Use now
                          </button>
                          <button
                            onClick={() => setDefaultTenant(t.slug)}
                            className="px-2 py-1 rounded border"
                          >
                            Make default
                          </button>
                        </>
                      ) : (
                        <span className="text-xs opacity-60">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* NOTIFICATIONS */}
        {tab === "notifications" && (
          <form onSubmit={saveNotif} className="grid grid-cols-2 gap-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!notif.email_enabled}
                onChange={(e) =>
                  setNotif((s) => ({ ...s, email_enabled: e.target.checked }))
                }
              />
              Email enabled
            </label>
            <div />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!notif.telegram_enabled}
                onChange={(e) =>
                  setNotif((s) => ({
                    ...s,
                    telegram_enabled: e.target.checked,
                  }))
                }
              />
              Telegram enabled
            </label>
            <input
              placeholder="Telegram chat id"
              className="rounded-md border px-3 py-2"
              value={notif.telegram_chat_id || ""}
              onChange={(e) =>
                setNotif((s) => ({ ...s, telegram_chat_id: e.target.value }))
              }
            />
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!notif.whatsapp_enabled}
                onChange={(e) =>
                  setNotif((s) => ({
                    ...s,
                    whatsapp_enabled: e.target.checked,
                  }))
                }
              />
              WhatsApp enabled
            </label>
            <input
              placeholder="WhatsApp number"
              className="rounded-md border px-3 py-2"
              value={notif.whatsapp_number || ""}
              onChange={(e) =>
                setNotif((s) => ({ ...s, whatsapp_number: e.target.value }))
              }
            />
            <div className="col-span-2 flex items-center justify-between">
              <div className="text-xs opacity-70">{notifMsg}</div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={sendTestNotif}
                  className="px-3 py-2 border rounded-md"
                >
                  Send test
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 border rounded-md"
                >
                  Close
                </button>
                <button className="px-3 py-2 bg-blue-600 text-white rounded-md">
                  Save
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
