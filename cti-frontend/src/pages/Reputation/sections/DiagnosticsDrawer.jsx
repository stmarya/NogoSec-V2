import React from "react";

const statusTone = (s) => {
  if (s === "ok") return "bg-emerald-100 text-emerald-800";
  if (s === "auth_error" || s === "server_error")
    return "bg-red-100 text-red-800";
  if (s === "rate_limited") return "bg-amber-100 text-amber-800";
  if (s === "offline") return "bg-neutral-200 text-neutral-700";
  if (s === "missing_key") return "bg-blue-100 text-blue-800";
  return "bg-neutral-100 text-neutral-800";
};

export default function DiagnosticsDrawer({ open, onClose, diag, loading }) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/40 flex items-end md:items-center justify-center z-50"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-200 dark:border-gray-700/40 w-full md:w-[800px] max-h-[80vh] overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b flex items-center justify-between">
          <div className="font-semibold">Provider Diagnostics</div>
          <button className="text-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="p-4">
          {loading ? (
            <div className="text-sm opacity-70">Testing...</div>
          ) : diag ? (
            <>
              <div className="text-sm mb-3">
                <span className="mr-3">OK: {diag.summary?.ok ?? 0}</span>
                <span className="mr-3">
                  Auth: {diag.summary?.auth_error ?? 0}
                </span>
                <span className="mr-3">
                  429: {diag.summary?.rate_limited ?? 0}
                </span>
                <span className="mr-3">
                  Offline: {diag.summary?.offline ?? 0}
                </span>
                <span>Missing key: {diag.summary?.missing_key ?? 0}</span>
              </div>
              <div className="space-y-2">
                {(diag.providers || []).map((p, i) => (
                  <div
                    key={`${p.provider}-${p.status}-${i}`}
                    className="border rounded-xl p-3 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-medium">{p.provider}</div>
                      <div className="text-xs opacity-70">
                        {p.http_status ? `HTTP ${p.http_status}` : ""}{" "}
                        {p.latency_ms ? `· ${p.latency_ms} ms` : ""}{" "}
                        {p.verdict ? `· verdict: ${p.verdict}` : ""}{" "}
                        {p.note ? `· ${p.note}` : ""}{" "}
                        {p.reason ? `· ${p.reason}` : ""}
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center text-xs px-2 py-0.5 rounded ${statusTone(
                        p.status
                      )}`}
                    >
                      {String(p.status || "").toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="text-sm opacity-70">No data</div>
          )}
        </div>
      </div>
    </div>
  );
}
