// ==========================
// FILE: src/components/report/ErrorBanner.jsx
// ==========================
import React from "react";

export default function ErrorBanner({ error, apiBase, onRetry }) {
  if (!error) return null;
  return (
    <div className="mb-4 rounded-xl border border-red-300/50 bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-200 p-3">
      <div className="flex items-start gap-3">
        <span className="mt-0.5">⚠️</span>
        <div className="flex-1">
          <div className="font-semibold">Gagal memuat data dari API</div>
          <div className="text-sm opacity-90 break-all">{String(error)}</div>
          <div className="text-xs mt-2 opacity-90">
            <div>
              <b>API_BASE:</b> {apiBase}
            </div>
            <div className="mt-1">
              Pastikan backend berjalan & CORS diizinkan. Opsi cepat:
            </div>
            <ul className="list-disc ml-5 mt-1">
              <li>
                Set environment: <code>REACT_APP_API_BASE</code> (contoh:{" "}
                <code>http://localhost:8000</code> atau{" "}
                <code>http://127.0.0.1:8000</code>).
              </li>
              <li>
                Jika frontend di port 3000, default target ke <code>:8000</code>{" "}
                di host yang sama.
              </li>
              <li>
                Jika reverse-proxy/same-origin, set ke origin yang benar (mis.{" "}
                <code>https://your-domain</code>).
              </li>
            </ul>
          </div>
          <div className="mt-2">
            <button onClick={onRetry} className="btn btn-xs">
              Coba lagi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
