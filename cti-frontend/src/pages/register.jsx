// src/pages/register.jsx
import React, { useState, useEffect } from "react";
import {
  loginWithGoogle,
  saveAuth,
  register as apiRegister,
  login as apiLogin,
} from "../services/auth";
import { useNavigate } from "react-router-dom";

export default function Register() {
  useEffect(() => {
    if (!window.google) return;
    window.google.accounts.id.initialize({
      client_id: process.env.REACT_APP_GOOGLE_CLIENT_ID,
      callback: async (resp) => {
        try {
          const data = await loginWithGoogle(resp.credential);
          saveAuth(data, true);
          window.location.href = "/";
        } catch (e) {
          console.error("Google register error:", e);
          alert(e.message || "Google register error");
        }
      },
      ux_mode: "popup",
    });
    window.google.accounts.id.renderButton(
      document.getElementById("googleRegisterBtn"),
      { theme: "outline", size: "large", text: "signup_with" }
    );
  }, []);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setErrMsg("");
    if (password !== confirm) {
      setErrMsg("Konfirmasi password tidak sama.");
      return;
    }
    setLoading(true);
    try {
      const resp = await apiRegister({ name, email, username, password });

      if (resp?.access_token || resp?.token || resp?.accessToken) {
        const data = {
          access_token: resp.access_token || resp.token || resp.accessToken,
          token_type: resp.token_type || resp.type || "bearer",
          expires_in: resp.expires_in || resp.expiresIn || null,
        };
        saveAuth(data, remember);
      } else {
        const data = await apiLogin(username, password);
        saveAuth(data, remember);
      }

      navigate("/dashboard", { replace: true });
    } catch (err) {
      setErrMsg(err?.message || "Pendaftaran gagal.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-white flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
        <div className="bg-gradient-to-r from-indigo-600 to-indigo-700 px-6 py-5">
          <h1 className="text-white text-lg font-semibold">
            Daftar Akun CTI App
          </h1>
          <p className="text-white/80 text-xs mt-1">
            Buat akun baru untuk mulai menggunakan dashboard.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="bg-white p-6 space-y-4">
          {errMsg && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 text-red-700 px-3 py-2 text-sm"
            >
              {errMsg}
            </div>
          )}

          <div>
            <label htmlFor="name" className="block text-gray-700 text-sm mb-1">
              Nama
            </label>
            <input
              id="name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-400"
              required
              disabled={loading}
            />
          </div>

          <div>
            <label htmlFor="email" className="block text-gray-700 text-sm mb-1">
              Email
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-400"
              required
              disabled={loading}
            />
          </div>

          <div>
            <label
              htmlFor="username"
              className="block text-gray-700 text-sm mb-1"
            >
              Username
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-400"
              required
              disabled={loading}
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-gray-700 text-sm mb-1"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className="w-full px-4 py-2 pr-10 border rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-400"
                required
                disabled={loading}
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute right-2 top-1/2 -trangray-y-1/2 px-2 py-1 text-gray-500 hover:text-gray-700"
                aria-label={
                  showPw ? "Sembunyikan password" : "Tampilkan password"
                }
              >
                {showPw ? (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-10-8-10-8a18.3 18.3 0 0 1 5.06-6.94M9.9 4.24A10.94 10.94 0 0 1 12 4c7 0 10 8 10 8a18.33 18.33 0 0 1-4.13 5.94M1 1l22 22" />
                  </svg>
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M1 12s3-8 11-8 11 8 11 8-3 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="confirm"
              className="block text-gray-700 text-sm mb-1"
            >
              Konfirmasi Password
            </label>
            <input
              id="confirm"
              type={showPw ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              className="w-full px-4 py-2 border rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-400"
              required
              disabled={loading}
            />
          </div>

          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                className="rounded border-gray-300"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                disabled={loading}
              />
              Ingat saya (simpan di perangkat ini)
            </label>

            <a
              href="/login"
              className="text-sm text-indigo-600 hover:text-indigo-700"
            >
              Sudah punya akun? Masuk
            </a>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 text-white py-2 rounded-md hover:bg-indigo-700 transition disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? "Memproses…" : "Daftar & Masuk"}
          </button>
        </form>
        {/* Google Register Button */}
        <div id="googleRegisterBtn" style={{ marginTop: 12 }}></div>
      </div>

      <div className="mt-8 text-xs text-gray-400 text-center">
        © 2025 KRES Dev Team • Built with CTI Unit
      </div>
    </div>
  );
}
