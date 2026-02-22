import React from "react";

const riskTone = (label) => {
  const s = String(label || "").toLowerCase();
  if (s === "malicious") return "bg-red-100 text-red-800";
  if (s === "suspicious") return "bg-amber-100 text-amber-800";
  if (s === "clean") return "bg-emerald-100 text-emerald-800";
  return "bg-neutral-200 text-neutral-700";
};

export default function HistoryViewDrawer({ open, item, onClose }) {
  if (!open) return null;
  const r = item || {};
  const providers = Array.isArray(r.reports) ? r.reports : [];

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-end md:items-center justify-center"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-neutral-900 rounded-2xl shadow-xl w-full md:w-[720px] max-h-[80vh] overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b flex items-center justify-between">
          <div className="font-semibold">History Details</div>
          <button className="text-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="grid md:grid-cols-2 gap-3">
            <div className="border rounded-xl p-3">
              <div className="text-xs opacity-60">Value</div>
              <div className="text-sm break-all">{r.value || "-"}</div>
            </div>
            <div className="border rounded-xl p-3">
              <div className="text-xs opacity-60">Type</div>
              <div className="text-sm">{r.type?.toUpperCase?.() || "-"}</div>
            </div>
            <div className="border rounded-xl p-3">
              <div className="text-xs opacity-60">Last Seen</div>
              <div className="text-sm">
                {r.last_seen ? new Date(r.last_seen).toLocaleString() : "-"}
              </div>
            </div>
            <div className="border rounded-xl p-3">
              <div className="text-xs opacity-60">Risk</div>
              <div className="text-sm">
                <span
                  className={`inline-flex items-center text-xs px-2 py-0.5 rounded ${riskTone(
                    r?.risk?.label
                  )}`}
                >
                  {String(r?.risk?.label || "unknown").toUpperCase()}
                  {typeof r?.risk?.score === "number"
                    ? ` (${r.risk.score})`
                    : ""}
                </span>
              </div>
            </div>
          </div>

          <div className="border rounded-xl p-3">
            <div className="text-xs opacity-60 mb-2">Providers</div>
            {providers.length ? (
              <div className="space-y-2">
                {providers.map((p, i) => (
                  <div
                    key={`${p.provider}-${i}`}
                    className="flex items-center justify-between"
                  >
                    <div className="min-w-0">
                      <div className="font-medium">{p.provider}</div>
                      <div className="text-xs opacity-70 truncate">
                        {p.extra?.suggested_threat_label || p.verdict || "-"}
                      </div>
                    </div>
                    <div className="text-xs">
                      {typeof p.score === "number" ? `Score: ${p.score}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-sm opacity-60">No provider data</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
