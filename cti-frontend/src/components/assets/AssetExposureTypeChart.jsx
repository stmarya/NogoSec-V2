// src/components/assets/AssetExposureTypeChart.jsx
import React, { useMemo } from "react";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

export default function AssetExposureTypeChart({
  assets = [],
  start,
  end,
  className = "",
}) {
  const { internetFacing, internal, total } = useMemo(() => {
    let internet = 0;
    let internal = 0;
    for (const a of assets || []) {
      const isInternet =
        a?.internet_facing || String(a?.exposure || "") === "Internet";
      if (isInternet) internet += 1;
      else internal += 1;
    }
    return { internetFacing: internet, internal, total: assets.length };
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
        Exposure by Type
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        Internet-facing vs Internal untuk {total} asset di halaman ini.
      </p>

      {total === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Tidak ada asset yang sedang ditampilkan.
        </p>
      ) : (
        <div className="space-y-2">
          <Row
            label="Internet-Facing"
            value={internetFacing}
            total={total}
            tone="internet"
          />
          <Row
            label="Internal"
            value={internal}
            total={total}
            tone="internal"
          />
        </div>
      )}
    </div>
  );
}

function Row({ label, value, total, tone }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const cls = tone === "internet" ? "bg-indigo-400" : "bg-slate-400";

  return (
    <div className="flex items-center gap-2">
      <span className="w-32 text-xs text-slate-600 dark:text-slate-300">
        {label}
      </span>
      <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={cx("h-full rounded-full", cls)}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="w-14 text-right text-xs text-slate-600 dark:text-slate-300">
        {value} ({pct}%)
      </span>
    </div>
  );
}
