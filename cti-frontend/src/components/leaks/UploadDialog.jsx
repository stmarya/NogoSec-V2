// src/components/leaks/UploadDialog.jsx
import React, { useRef, useState } from "react";
import { uploadLeaks } from "../../services/leaksApi";
import { XMarkIcon, ArrowUpTrayIcon } from "@heroicons/react/24/outline";

export default function UploadDialog({ open, onClose, onDone }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  if (!open) return null;

  const submit = async () => {
    const f = fileRef.current?.files?.[0];
    if (!f) {
      setMsg("Pilih file CSV/JSON terlebih dulu.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const { data } = await uploadLeaks(f);
      setMsg(
        `Uploaded: ${data.processed || 0}${
          data.skipped ? `, skipped: ${data.skipped}` : ""
        }`
      );
      onDone?.(); // refresh list
    } catch (e) {
      setMsg("Upload gagal.");
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1100]">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[90vw] max-w-md rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold">Upload Leaks (CSV / JSON)</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 inline-flex items-center justify-center rounded hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <XMarkIcon className="w-5 h-5" />
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,.json"
          className="block w-full mb-3"
        />
        {msg && <div className="text-sm mb-2 opacity-80">{msg}</div>}
        <div className="flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded border border-gray-300 dark:border-gray-700"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            <ArrowUpTrayIcon className="w-4 h-4" />
            Upload
          </button>
        </div>
      </div>
    </div>
  );
}
