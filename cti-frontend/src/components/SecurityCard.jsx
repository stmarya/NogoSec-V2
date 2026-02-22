// src/components/SecurityCard.jsx
import React, { useMemo, useState } from "react";
import {
  changePassword,
  totpEnroll,
  totpVerify,
  totpDisable,
} from "../services/account";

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

function Field({ label, children, hint, error }) {
  return (
    <label className="block mb-3">
      <div className="text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
        {label}
      </div>
      {children}
      {hint && <div className="text-xs text-zinc-500 mt-1">{hint}</div>}
      {error && <div className="text-xs text-rose-600 mt-1">{error}</div>}
    </label>
  );
}

function Input({ ...props }) {
  return (
    <input
      {...props}
      className={`w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm outline-none`}
    />
  );
}

function Strength({ value }) {
  const { score, label } = useMemo(() => {
    let s = 0;
    if (!value) return { score: 0, label: "Very weak" };
    if (value.length >= 12) s++;
    if (/[A-Z]/.test(value) && /[a-z]/.test(value)) s++;
    if (/\d/.test(value)) s++;
    if (/[^A-Za-z0-9]/.test(value)) s++;
    const labels = ["Very weak", "Weak", "Fair", "Good", "Strong"];
    return { score: Math.min(s, 4), label: labels[Math.min(s, 4)] };
  }, [value]);
  return (
    <div className="mt-1">
      <div className="h-1.5 bg-zinc-200 dark:bg-zinc-800 rounded">
        <div
          className="h-1.5 rounded bg-blue-600"
          style={{ width: `${(score / 4) * 100}%` }}
        />
      </div>
      <div className="text-xs text-zinc-500 mt-1">{label}</div>
    </div>
  );
}

export default function SecurityCard({
  me,
  setMe,
  features,
  className = "lg:col-span-2",
}) {
  // Change password
  const [openPw, setOpenPw] = useState(false);
  const [current, setCurrent] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwErr, setPwErr] = useState("");

  const pwValid = nextPw.length >= 12 && nextPw === confirmPw;

  async function onChangePassword(e) {
    e.preventDefault();
    setPwErr("");
    if (!pwValid) {
      setPwErr(
        "Password minimal 12 karakter dan harus sama dengan konfirmasi."
      );
      return;
    }
    try {
      setPwBusy(true);
      await changePassword({
        current_password: current,
        new_password: nextPw,
        confirm_password: confirmPw,
      });
      setCurrent("");
      setNextPw("");
      setConfirmPw("");
      alert("Password updated.");
      setOpenPw(false);
    } catch (err) {
      setPwErr(err?.message || "Failed to change password");
    } finally {
      setPwBusy(false);
    }
  }

  // TOTP
  const [enrollData, setEnrollData] = useState(null); // { otpauth_url, secret }
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState(null);
  const [mfaBusy, setMfaBusy] = useState(false);

  async function startEnroll() {
    try {
      setMfaBusy(true);
      const res = await totpEnroll();
      setEnrollData(res || null);
      setCode("");
      setBackupCodes(null);
    } catch (e) {
      alert(e?.message || "Failed to start TOTP");
    } finally {
      setMfaBusy(false);
    }
  }

  async function verifyEnroll(e) {
    e.preventDefault();
    try {
      setMfaBusy(true);
      const res = await totpVerify({ code });
      // beberapa backend mengembalikan backup_codes
      if (res?.backup_codes) setBackupCodes(res.backup_codes);
      setEnrollData(null);
      setCode("");
      setMe?.((prev) => ({ ...(prev || {}), mfa_enabled: true }));
      alert("Two-Factor Authentication enabled.");
    } catch (e) {
      alert(e?.message || "Failed to verify code");
    } finally {
      setMfaBusy(false);
    }
  }

  async function disableTotp() {
    if (!window.confirm("Disable Two-Factor Authentication for this account?")) return;
    const code = prompt("Enter your TOTP code or a backup code to confirm:");
    if (!code) return;

    try {
      setMfaBusy(true);
      await totpDisable({ code });
      setMe?.((prev) => ({ ...(prev || {}), mfa_enabled: false }));
      setBackupCodes(null);
      alert("Two-Factor Authentication disabled.");
    } catch (e) {
      alert(e?.message || "Failed to disable TOTP");
    } finally {
      setMfaBusy(false);
    }
  }

  const showPw = !features?.OAUTH_ONLY; // sembunyikan change password kalau OAuth only
  const showTotp = !!features?.TOTP_ENABLED; // sembunyikan panel TOTP jika dimatikan

  return (
    <Card title="Security" className={className}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Change Password */}
        {showPw ? (
          <div>
            <div className="text-sm font-semibold mb-3">Change Password</div>
            {!openPw ? (
              <button
                type="button"
                className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm"
                onClick={() => setOpenPw(true)}
              >
                Open change password
              </button>
            ) : (
              <form onSubmit={onChangePassword}>
                <Field label="Current password">
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={current}
                    onChange={(e) => setCurrent(e.target.value)}
                  />
                </Field>
                <Field
                  label="New password"
                  hint="Minimal 12 karakter; kombinasikan huruf kapital, angka, dan simbol."
                >
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={nextPw}
                    onChange={(e) => setNextPw(e.target.value)}
                  />
                  <Strength value={nextPw} />
                </Field>
                <Field label="Confirm new password" error={pwErr}>
                  <Input
                    type="password"
                    autoComplete="new-password"
                    value={confirmPw}
                    onChange={(e) => setConfirmPw(e.target.value)}
                  />
                </Field>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={!pwValid || pwBusy}
                    className={`px-3 py-2 rounded-lg text-sm ${
                      !pwValid || pwBusy
                        ? "bg-zinc-200 dark:bg-zinc-800 text-zinc-500 cursor-not-allowed"
                        : "bg-blue-600 text-white"
                    }`}
                  >
                    {pwBusy ? "Updating..." : "Update Password"}
                  </button>
                  <button
                    type="button"
                    className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm"
                    onClick={() => {
                      setOpenPw(false);
                      setCurrent("");
                      setNextPw("");
                      setConfirmPw("");
                      setPwErr("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="text-sm text-zinc-500">
            Password dikelola oleh Google (OAuth). Perubahan password
            dinonaktifkan.
          </div>
        )}

        {/* TOTP */}
        {showTotp && (
          <div>
            <div className="text-sm font-semibold mb-3">
              Two-Factor Authentication (TOTP)
            </div>

            {!me?.mfa_enabled && !enrollData && (
              <button
                type="button"
                className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm"
                onClick={startEnroll}
                disabled={mfaBusy}
              >
                {mfaBusy ? "Preparing..." : "Enable 2FA"}
              </button>
            )}

            {!me?.mfa_enabled && enrollData && (
              <form onSubmit={verifyEnroll}>
                <div className="text-sm mb-3">
                  Scan QR dengan Google Authenticator / Authy, lalu masukkan
                  6-digit kode.
                </div>
                <div className="flex items-start gap-4">
                  {/* QR dari otpauth_url (fallback tampilkan secret jika QR gagal) */}
                  <div className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700">
                    <img
                      alt="TOTP QR"
                      className="h-40 w-40"
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(
                        enrollData.otpauth_url || ""
                      )}`}
                      onError={(e) => {
                        e.currentTarget.style.display = "none";
                      }}
                    />
                    {enrollData.secret && (
                      <div className="text-xs text-zinc-500 mt-2">
                        Secret:{" "}
                        <code className="break-all">{enrollData.secret}</code>
                      </div>
                    )}
                  </div>
                  <div className="flex-1">
                    <Field label="6-digit code">
                      <Input
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={code}
                        onChange={(e) =>
                          setCode(e.target.value.replace(/\D/g, ""))
                        }
                      />
                    </Field>
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-lg bg-blue-600 text-white text-sm"
                        disabled={mfaBusy || code.length !== 6}
                      >
                        {mfaBusy ? "Verifying..." : "Verify & Enable"}
                      </button>
                      <button
                        type="button"
                        className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm"
                        onClick={() => {
                          setEnrollData(null);
                          setCode("");
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </form>
            )}

            {me?.mfa_enabled && (
              <div className="space-y-3">
                <div className="text-sm">
                  Status:{" "}
                  <span className="text-emerald-600 font-medium">Enabled</span>
                </div>

                {backupCodes?.length ? (
                  <div>
                    <div className="text-xs text-zinc-500 mb-1">
                      Backup codes (simpan di tempat aman — ditampilkan sekali):
                    </div>
                    <div className="rounded-lg border border-zinc-200 dark:border-zinc-700 p-3 text-sm font-mono space-y-1">
                      {backupCodes.map((c, i) => (
                        <div key={i}>{c}</div>
                      ))}
                    </div>
                    <div className="mt-2">
                      <button
                        type="button"
                        className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm"
                        onClick={() => {
                          navigator.clipboard
                            ?.writeText(backupCodes.join("\n"))
                            .then(
                              () => alert("Copied."),
                              () => alert("Copy failed.")
                            );
                        }}
                      >
                        Copy codes
                      </button>
                    </div>
                  </div>
                ) : null}

                <button
                  type="button"
                  className="px-3 py-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-sm text-rose-600"
                  onClick={disableTotp}
                  disabled={mfaBusy}
                >
                  {mfaBusy ? "Disabling..." : "Disable 2FA"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
