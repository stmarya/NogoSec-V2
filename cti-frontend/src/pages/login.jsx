// src/pages/login.jsx
import React, { useMemo, useEffect, useRef, useState } from "react";
import {
  loginWithGoogle,
  saveAuth,
  login as doLogin,
  challengeTotp,
  challengeBackup,
  // NOTE: refreshAccessToken tidak diperlukan di sini
} from "../services/auth";
import { useRBAC } from "../context/RBACContext";
import { useNavigate, useLocation } from "react-router-dom";
import { Turnstile } from "@marsidev/react-turnstile";

// Prefer using centralized safe message helper (from your api.js)
import api, { toUserMessage as apiToUserMessage } from "../services/api";

const IS_PROD =
  typeof process !== "undefined" &&
  process.env &&
  process.env.NODE_ENV === "production";

// Fallback safe message if apiToUserMessage is not available
function fallbackUserMessage(
  err,
  fallback = "Login failed. Please try again.",
) {
  const msg =
    err?.safeMessage ||
    err?.data?.detail ||
    err?.data?.message ||
    err?.message ||
    "";
  const s = String(msg || "").trim();
  if (!s) return fallback;

  // basic redact of technical strings
  const looksTechnical =
    /https?:\/\/\S+/i.test(s) ||
    /\/api\/|Traceback|stack|at\s+\w+\s*\(/i.test(s) ||
    /^(GET|POST|PUT|DELETE|PATCH|OPTIONS)\s+/i.test(s);

  return looksTechnical ? fallback : s;
}

export default function Login() {
  const { refreshRBAC } = useRBAC();
  const nav = useNavigate();
  const loc = useLocation();

  // ✅ safe redirect (prevent open redirect)
  const sp = new URLSearchParams(loc.search);
  const rawRedirect = sp.get("redirect") || sp.get("next");
  const redirectTo =
    rawRedirect && rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : "/";

  // --- ENV ---
  const CLIENT_ID = useMemo(
    () => String(process.env.REACT_APP_GOOGLE_CLIENT_ID || "").trim(),
    [],
  );

  const TURNSTILE_SITE_KEY = useMemo(
    () => String(process.env.REACT_APP_TURNSTILE_SITE_KEY || "").trim(),
    [],
  );

  // If key is empty, we skip captcha requirement (dev-friendly).
  const CAPTCHA_ENABLED = !!TURNSTILE_SITE_KEY;

  // --- UI state ---
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReady, setTurnstileReady] = useState(!CAPTCHA_ENABLED);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaToken, setMfaToken] = useState("");
  const [mfaMode, setMfaMode] = useState("totp"); // 'totp' | 'backup'
  const [mfaCode, setMfaCode] = useState("");

  const [googleError, setGoogleError] = useState("");

  // Guards to avoid GIS double init
  const gisInitRef = useRef(false);

  const showError = (err, fallback) => {
    const msg =
      typeof apiToUserMessage === "function"
        ? apiToUserMessage(err, fallback)
        : fallbackUserMessage(err, fallback);
    if (msg) setError(msg);
  };

  function normalizeMfaCode(raw, mode) {
    const v = String(raw || "");
    if (mode === "backup") return v.replace(/[\s-]/g, "").toUpperCase();
    return v.replace(/[\s-]/g, "");
  }

  // Session expired banner + URL cleanup
  useEffect(() => {
    const params = new URLSearchParams(loc.search);

    // Show session expired message if present
    if (params.get("session_expired")) {
      setError("Your session has expired. Please sign in again.");
    }

    // PRODUCTION URL HYGIENE: Strip all params except whitelisted
    const allowedParams = new Set(["redirect", "session_expired"]);
    const cleanParams = new URLSearchParams();

    for (const [key, value] of params.entries()) {
      if (allowedParams.has(key)) {
        cleanParams.set(key, value);
      }
    }

    const cleanSearch = cleanParams.toString();
    const currentSearch = loc.search.substring(1); // remove leading '?'

    // Only update if params changed (avoid infinite loop)
    if (currentSearch !== cleanSearch) {
      const cleanPath = `/login${cleanSearch ? `?${cleanSearch}` : ""}`;
      window.history.replaceState(null, "", cleanPath);
    }
  }, [loc.search]);

  // ✅ Google GIS init (safe + single init)
  useEffect(() => {
    // Already initialized
    if (gisInitRef.current) return;

    // If no client id, show non-fatal message
    if (!CLIENT_ID) {
      setGoogleError("Google Sign-In is not configured (missing Client ID).");
      return;
    }

    // Script not loaded yet -> show non-fatal
    if (!window.google?.accounts?.id) {
      setGoogleError(
        "Google Sign-In script is not loaded. Please ensure GIS script exists in public/index.html.",
      );
      return;
    }

    try {
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: async (resp) => {
          try {
            setError("");
            setGoogleError("");

            if (!resp?.credential) {
              throw new Error(
                "Google did not return a credential. Please check allowed origins in Google Cloud Console.",
              );
            }

            const data = await loginWithGoogle(resp.credential);

            if (data?.mfa_required) {
              setMfaRequired(true);
              setMfaToken(data.mfa_token || "");
              setMfaMode("totp");
              setMfaCode("");
              setError("");
              return;
            }

            saveAuth(data, true);

            try {
              await refreshRBAC();
            } catch {
              // ignore
            }

            nav(redirectTo, { replace: true });
          } catch (e) {
            if (!IS_PROD) console.error("Google login error:", e);
            setGoogleError(
              fallbackUserMessage(e, "Google login failed. Please try again."),
            );
          }
        },
        ux_mode: "popup",
        cancel_on_tap_outside: true,
        auto_select: false,
      });

      const el = document.getElementById("googleLoginBtn");
      if (el) {
        window.google.accounts.id.renderButton(el, {
          theme: "outline",
          size: "large",
          text: "signin_with",
        });
      }

      gisInitRef.current = true;
    } catch (e) {
      if (!IS_PROD) console.warn("Google init failed:", e);
      setGoogleError(
        fallbackUserMessage(e, "Google Sign-In initialization failed."),
      );
    }
  }, [CLIENT_ID, nav, redirectTo, refreshRBAC]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    // Captcha required only if enabled
    if (CAPTCHA_ENABLED && !turnstileToken) {
      setError("Please complete the CAPTCHA check.");
      return;
    }

    setSubmitting(true);
    setError("");
    setGoogleError("");

    try {
      const data = await doLogin(username, password, {
        captchaToken: CAPTCHA_ENABLED ? turnstileToken : undefined,
      });

      if (data?.mfa_required) {
        setMfaRequired(true);
        setMfaToken(data.mfa_token || "");
        setMfaMode("totp");
        setMfaCode("");
        setError("");

        // reset captcha token (optional)
        setTurnstileToken("");
        return;
      }

      if (data?.access_token) {
        saveAuth(data, true);
        try {
          await refreshRBAC();
        } catch {
          // ignore
        }

        // reset captcha token (optional)
        setTurnstileToken("");
        nav(redirectTo, { replace: true });
        return;
      }

      setError("Unexpected response from server.");
    } catch (err) {
      // ✅ safe error
      showError(
        err,
        "Login failed. Please check your credentials and try again.",
      );
      setTurnstileToken("");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMfaSubmit(e) {
    e.preventDefault();
    if (submitting) return;

    const codeClean = normalizeMfaCode(mfaCode, mfaMode);
    if (!codeClean) {
      setError("Please enter the code.");
      return;
    }

    setSubmitting(true);
    setError("");
    setGoogleError("");

    try {
      const res =
        mfaMode === "backup"
          ? await challengeBackup(mfaToken, codeClean)
          : await challengeTotp(mfaToken, codeClean);

      if (res?.access_token) {
        saveAuth(res, true);
        try {
          await refreshRBAC();
        } catch {
          // ignore
        }
        nav(redirectTo, { replace: true });
      } else {
        setError("MFA challenge failed.");
      }
    } catch (err) {
      showError(err, "Invalid code. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const disableSubmit =
    submitting ||
    !username ||
    !password ||
    (CAPTCHA_ENABLED && (!turnstileReady || !turnstileToken));

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 p-6">
      <div className="w-full max-w-md bg-white shadow-xl rounded-xl p-8">
        <h1 className="page-title text-center mb-6">CTI App — Sign in</h1>

        {!mfaRequired ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            {(error || googleError) && (
              <div className="p-3 text-sm bg-red-50 text-red-700 rounded">
                {error || googleError}
              </div>
            )}

            <div>
              <label className="block text-gray-600 text-sm mb-1">
                Email or Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-400"
                required
                autoComplete="username"
              />
            </div>

            <div>
              <label className="block text-gray-600 text-sm mb-1">
                Password
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-400"
                required
                autoComplete="current-password"
              />
            </div>

            {CAPTCHA_ENABLED ? (
              <div className="flex justify-center my-4 min-h-[65px]">
                <Turnstile
                  siteKey={TURNSTILE_SITE_KEY}
                  onSuccess={(token) => {
                    setTurnstileToken(token);
                    setTurnstileReady(true);
                  }}
                  onError={() => {
                    setTurnstileToken("");
                    setTurnstileReady(false);
                    setError("CAPTCHA failed. Please try again.");
                  }}
                  onExpire={() => {
                    setTurnstileToken("");
                    setTurnstileReady(true);
                  }}
                  options={{ size: "flexible" }}
                />
              </div>
            ) : (
              <div className="text-xs text-gray-500 bg-gray-50 border rounded p-2">
                CAPTCHA is disabled (missing Turnstile site key).
              </div>
            )}

            <button
              type="submit"
              disabled={disableSubmit}
              className="w-full py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? "Signing in..." : "Sign in"}
            </button>

            <div className="flex items-center my-4">
              <div className="flex-1 h-px bg-gray-200" />
              <span className="px-3 body-text-muted">or</span>
              <div className="flex-1 h-px bg-gray-200" />
            </div>

            <div
              id="googleLoginBtn"
              style={{ marginTop: 8, textAlign: "center" }}
            />

            {/* Optional inline hint if Google client not configured */}
            {!CLIENT_ID && (
              <div className="text-xs text-gray-500 mt-2">
                Google Sign-In is not configured.
              </div>
            )}
          </form>
        ) : (
          <form onSubmit={handleMfaSubmit} className="space-y-4">
            {error && (
              <div className="p-3 text-sm bg-red-50 text-red-700 rounded">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between">
              <h2 className="card-title">Two-Factor Authentication</h2>
              <button
                type="button"
                className="btn-text text-blue-600 hover:underline"
                onClick={() => {
                  setError("");
                  setMfaMode(mfaMode === "totp" ? "backup" : "totp");
                  setMfaCode("");
                }}
              >
                {mfaMode === "totp" ? "Use backup code" : "Use 6-digit code"}
              </button>
            </div>

            <label className="block text-gray-600 text-sm mb-1">
              {mfaMode === "totp" ? "6-digit code" : "Backup code"}
            </label>
            <input
              type="text"
              inputMode={mfaMode === "totp" ? "numeric" : "text"}
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-blue-400"
              placeholder={mfaMode === "totp" ? "123456" : "ABCDE-12345"}
              required
              autoComplete="one-time-code"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? "Verifying..." : "Verify & continue"}
            </button>
          </form>
        )}
      </div>

      <div className="mt-8 caption-text text-center">
        © 2025 KRES Dev Team • Built in collaboration
        <p>with Cyber Threat Intelligence Unit</p>
      </div>
    </div>
  );
}
