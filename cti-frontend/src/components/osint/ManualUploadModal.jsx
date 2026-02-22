// src/components/osint/ManualUploadModal.jsx
import React, { useState } from "react";
import { uploadLeaksManual } from "../../services/leaks";

/**
 * Modal upload (sederhana & fleksibel):
 * - File: apapun (CSV/JSON/TXT) langsung dikirim ke server tanpa normalisasi klien.
 * - Paste: JSON array / {leak_records:[...]} / NDJSON → dikirim apa adanya sebagai file.
 * - Tampilkan info dari server (rows/inserted/skipped/errors).
 */

export default function ManualUploadModal({ open, onClose, onUploaded }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("file"); // 'file' | 'paste'
  const [raw, setRaw] = useState("");
  const [preview, setPreview] = useState([]);
  const [error, setError] = useState("");
  const [serverInfo, setServerInfo] = useState(null);

  if (!open) return null;

  // ---- parser untuk paste (tanpa validasi minimal) ----
  function parseJsonLoose(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      const lines = (text || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length > 0) {
        try {
          data = lines.map((l) => JSON.parse(l));
        } catch {
          throw new Error("Bukan JSON/NDJSON valid.");
        }
      } else {
        throw new Error("Input kosong.");
      }
    }
    if (!Array.isArray(data) && Array.isArray(data?.leak_records)) {
      data = data.leak_records;
    }
    if (!Array.isArray(data)) {
      data = [data]; // single object → arraykan
    }
    return data;
  }

  const resetState = () => {
    setFile(null);
    setRaw("");
    setPreview([]);
    setError("");
    setServerInfo(null);
    setTab("file");
  };

  const safeClose = () => {
    if (busy) return;
    resetState();
    onClose?.();
  };

  // ---- FILE: kirim apa adanya ----
  const doUploadFile = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setServerInfo(null);

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await uploadLeaksManual(fd);
      setServerInfo(res || {});
      if ((res?.inserted ?? 0) > 0) {
        onUploaded?.();
        resetState();
        onClose?.();
      }
    } catch (e) {
      const msg = e?.response?.data?.detail || e?.message || "Upload gagal.";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  // ---- PASTE: tampilkan preview & kirim sebagai file JSON mentah ----
  const doParsePaste = () => {
    try {
      const arr = parseJsonLoose(raw || "[]");
      setPreview(arr.slice(0, 15));
      setError("");
    } catch (e) {
      setPreview([]);
      setError(e?.message || "Gagal parse JSON.");
    }
  };

  const doUploadPaste = async () => {
    if (!raw || busy) return;
    setBusy(true);
    setError("");
    setServerInfo(null);

    try {
      const arr = parseJsonLoose(raw || "[]");
      const blob = new Blob([JSON.stringify(arr)], {
        type: "application/json",
      });
      const fd = new FormData();
      fd.append("file", blob, "leaks.json");
      const res = await uploadLeaksManual(fd);
      setServerInfo(res || {});
      if ((res?.inserted ?? 0) > 0) {
        onUploaded?.();
        resetState();
        onClose?.();
      }
    } catch (e) {
      const msg = e?.response?.data?.detail || e?.message || "Upload gagal.";
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={safeClose} />
      <div className="absolute inset-0 flex items-center justify-center p-4">
        <div className="w-full max-w-2xl bg-white dark:bg-neutral-900 rounded-2xl p-4 border border-neutral-200 dark:border-neutral-800 shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTab("file")}
                className={`px-3 py-2 rounded-xl text-sm ${
                  tab === "file"
                    ? "bg-neutral-200 dark:bg-neutral-800 font-medium"
                    : "text-neutral-500"
                }`}
              >
                Upload File (CSV/JSON/TXT)
              </button>
              <button
                type="button"
                onClick={() => setTab("paste")}
                className={`px-3 py-2 rounded-xl text-sm ${
                  tab === "paste"
                    ? "bg-neutral-200 dark:bg-neutral-800 font-medium"
                    : "text-neutral-500"
                }`}
              >
                Paste JSON
              </button>
            </div>
            <button
              type="button"
              onClick={safeClose}
              className="text-xs text-neutral-500 hover:text-neutral-700"
              disabled={busy}
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          {error && (
            <div className="mb-3 rounded-xl border border-red-300 bg-red-50 dark:bg-red-900/20 dark:border-red-500 px-3 py-2 text-xs text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          {serverInfo && (
            <div className="mb-3 rounded-xl border border-blue-300 bg-blue-50 dark:bg-blue-900/20 dark:border-blue-500 px-3 py-2 text-xs text-blue-900 dark:text-blue-100">
              <div>
                <b>Server</b> — rows={String(serverInfo.rows ?? "-")},
                normalized={String(serverInfo.normalized ?? "-")}, deduped=
                {String(serverInfo.deduped ?? "-")}, inserted=
                {String(serverInfo.inserted ?? "-")}, skipped=
                {String(serverInfo.skipped ?? "-")}, kind=
                {String(serverInfo.kind ?? "-")}, size=
                {String(serverInfo.debug_size ?? "-")}B
              </div>
              {Array.isArray(serverInfo.errors) &&
                serverInfo.errors.length > 0 && (
                  <div className="mt-1">
                    Errors: {serverInfo.errors.join(" | ")}
                  </div>
                )}
            </div>
          )}

          {tab === "file" ? (
            <>
              <p className="text-sm text-neutral-500">
                Pilih file <code>.csv</code>, <code>.json</code>, atau{" "}
                <code>.txt</code>. Sistem akan menerima apa adanya dan
                menormalkan di server.
              </p>
              <div className="mt-3">
                <input
                  type="file"
                  accept=".csv,.json,.txt,application/json,text/csv,text/plain"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  disabled={busy}
                />
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={safeClose}
                  className="rounded-xl border px-3 py-2 text-sm"
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!file || busy}
                  onClick={doUploadFile}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {busy ? "Uploading…" : "Upload"}
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-neutral-500">
                Tempel <b>JSON array</b>,{" "}
                <code>{"{ leak_records: [...] }"}</code>, atau NDJSON (1 objek
                per baris). Klik <b>Validate</b> untuk melihat preview.
              </p>
              <textarea
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                rows={10}
                className="w-full mt-3 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent p-3 text-sm font-mono"
                placeholder='Contoh: [{"url":"...","identity":"...","password":"..."}]'
                disabled={busy}
              />
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={doParsePaste}
                  className="rounded-xl border px-3 py-2 text-sm"
                  disabled={!raw || busy}
                >
                  Validate
                </button>
                <button
                  type="button"
                  disabled={!raw || busy}
                  onClick={doUploadPaste}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {busy ? "Uploading…" : "Upload parsed JSON"}
                </button>
              </div>
              {preview.length > 0 && (
                <div className="mt-4 text-xs max-h-48 overflow-auto">
                  <div className="mb-1 text-neutral-500">
                    Preview 15 record pertama (raw).
                  </div>
                  <pre className="bg-neutral-100 dark:bg-neutral-800 p-3 rounded-xl">
                    {JSON.stringify(preview, null, 2)}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
