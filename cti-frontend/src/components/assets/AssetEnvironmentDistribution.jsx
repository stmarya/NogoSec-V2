// src/components/assets/AssetEnvironmentDistribution.jsx
import React, { useMemo } from "react";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

function normalizeEnv(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .trim();
  if (!s) return "Unknown";
  if (s === "prod" || s === "production") return "Production";
  if (s === "stag" || s === "stage" || s === "staging") return "Staging";
  if (s === "dev" || s === "development") return "Dev";
  if (s === "test" || s === "testing" || s === "qa") return "Test";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function AssetEnvironmentDistribution({
  assets = [],
  start,
  end,
  className = "",
}) {
  const { data, total } = useMemo(() => {
    const map = new Map();
    for (const a of assets || []) {
      const k = normalizeEnv(a?.environment);
      map.set(k, (map.get(k) || 0) + 1);
    }
    const arr = Array.from(map.entries()).map(([name, value]) => ({
      name,
      value,
    }));
    arr.sort((a, b) => b.value - a.value);
    return { data: arr, total: assets.length };
  }, [assets]);

  return (
    <div
      className={cx(
        "p-4 rounded-2xl border border-slate-200 bg-white dark:bg-slate-900",
        "dark:border-slate-700 shadow-sm flex flex-col",
        className
      )}
    >
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50 mb-1">
        Environment Distribution
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        Komposisi environment untuk {total} asset di halaman ini.
      </p>

      {total === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Tidak ada asset yang sedang ditampilkan.
        </p>
      ) : (
        <div className="space-y-1 max-h-40 overflow-auto pr-1">
          {data.map((row) => (
            <div
              key={row.name}
              className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300"
            >
              <span>{row.name}</span>
              <span className="font-medium">{row.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
