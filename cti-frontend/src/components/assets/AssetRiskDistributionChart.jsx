// src/components/assets/AssetRiskDistributionChart.jsx
import React, { useMemo } from "react";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

// Sama seperti calcRisk di AssetDetailDrawer
function calcRisk(asset) {
  const s = asset?.cve_stats || {};
  const sevScore =
    3 * (s.critical || 0) + 2 * (s.high || 0) + 1 * (s.medium || 0);
  const kev = asset?.has_kev || s.kev || s.known_exploited ? 1 : 0;
  const exposure =
    asset?.internet_facing || asset?.exposure === "Internet" ? 1 : 0;

  const crit = String(asset?.criticality || "").toLowerCase();
  const business = crit === "high" ? 1 : crit === "medium" ? 0.5 : 0.2;

  const ageNorm = Math.min(1, (asset?.oldest_cve_days || 0) / 90);
  const patchMitigation =
    String(asset?.patch_status || "").toLowerCase() === "up-to-date" ? 0.5 : 0;

  const raw =
    0.4 * Math.min(1, sevScore / 6) +
    0.2 * kev +
    0.15 * exposure +
    0.1 * ageNorm +
    0.15 * business -
    0.1 * patchMitigation;

  return Math.max(0, Math.min(100, Math.round(raw * 100)));
}

export default function AssetRiskDistributionChart({
  assets = [],
  start,
  end,
  className = "",
}) {
  const { high, medium, low, total } = useMemo(() => {
    let hi = 0;
    let md = 0;
    let lo = 0;

    for (const a of assets || []) {
      const r = calcRisk(a);
      if (r >= 80) hi += 1;
      else if (r >= 50) md += 1;
      else lo += 1;
    }

    return { high: hi, medium: md, low: lo, total: assets.length };
  }, [assets]);

  return (
    <div
      className={cx(
        "p-4 rounded-2xl border border-slate-200 bg-white dark:bg-slate-900",
        "dark:border-slate-700 shadow-sm flex flex-col",
        className
      )}
    >
      <div className="mb-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
          Risk Distribution (halaman ini)
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Menggunakan risk score yang sama dengan drawer asset, dihitung untuk{" "}
          {total} asset di halaman ini{" "}
          {start && end ? `(periode ${start} s/d ${end})` : ""}.
        </p>
      </div>

      {total === 0 ? (
        <div className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Tidak ada asset pada halaman ini. Ubah filter atau halaman untuk
          melihat distribusi risiko.
        </div>
      ) : (
        <>
          <div className="mt-3 space-y-2">
            <BarRow
              label="High (≥ 80)"
              value={high}
              total={total}
              tone="high"
            />
            <BarRow
              label="Medium (50–79)"
              value={medium}
              total={total}
              tone="medium"
            />
            <BarRow
              label="Low (&lt; 50)"
              value={low}
              total={total}
              tone="low"
            />
          </div>

          <div className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
            Catatan: distribusi ini hanya berdasarkan asset yang sedang
            ditampilkan (bukan seluruh inventory). Untuk angka global idealnya
            disediakan endpoint analytics di backend.
          </div>
        </>
      )}
    </div>
  );
}

function BarRow({ label, value, total, tone }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const toneCls =
    tone === "high"
      ? "bg-rose-400"
      : tone === "medium"
      ? "bg-amber-400"
      : "bg-emerald-400";

  return (
    <div className="flex items-center gap-2">
      <div className="w-32 text-xs text-slate-600 dark:text-slate-300">
        {label}
      </div>
      <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={cx("h-full rounded-full", toneCls)}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="w-14 text-right text-xs text-slate-600 dark:text-slate-300">
        {value} ({pct}%)
      </div>
    </div>
  );
}
