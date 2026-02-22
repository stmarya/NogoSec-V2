// src/components/assets/AssetTopRiskTable.jsx
import React, { useMemo } from "react";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

// Sama rumus risk dengan drawer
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

function riskBadge(risk) {
  if (risk >= 80) return "High";
  if (risk >= 50) return "Medium";
  return "Low";
}

export default function AssetTopRiskTable({
  assets = [],
  start,
  end,
  onSelectAsset,
  className = "",
}) {
  const rows = useMemo(() => {
    const list = (assets || []).map((a) => {
      const r = calcRisk(a);
      const stats = a?.cve_stats || {};
      const cveTotal = stats.total ?? a?.cve_count ?? 0;
      const exposure =
        a?.internet_facing || a?.exposure === "Internet"
          ? "Internet"
          : "Internal";
      return {
        asset: a,
        id: a.id,
        name: a.name || a.hostname || a.ip || `Asset ${a.id}`,
        risk: r,
        riskLabel: riskBadge(r),
        cveTotal,
        exposure,
        environment: a.environment || "-",
        patchStatus: a.patch_status || "-",
      };
    });

    list.sort((a, b) => b.risk - a.risk);
    return list.slice(0, 5);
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
        Top Risk Assets
      </h3>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
        5 aset dengan risk score tertinggi di halaman ini
        {start && end ? ` (periode ${start} s/d ${end})` : ""}.
      </p>

      {rows.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Tidak ada asset yang sedang ditampilkan.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                <th className="py-1.5 pr-3">Asset</th>
                <th className="py-1.5 pr-3">Risk</th>
                <th className="py-1.5 pr-3">CVE</th>
                <th className="py-1.5 pr-3">Exposure</th>
                <th className="py-1.5 pr-3">Env</th>
                <th className="py-1.5 pr-3">Patch</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  onClick={() => onSelectAsset?.(row.asset)}
                >
                  <td className="py-1.5 pr-3 text-slate-900 dark:text-slate-50">
                    {row.name}
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="font-semibold">{row.risk}</span>
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {row.riskLabel}
                      </span>
                    </span>
                  </td>
                  <td className="py-1.5 pr-3">{row.cveTotal}</td>
                  <td className="py-1.5 pr-3">{row.exposure}</td>
                  <td className="py-1.5 pr-3">{row.environment}</td>
                  <td className="py-1.5 pr-3">{row.patchStatus}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
        Klik baris untuk membuka drawer detail asset. Risk score dihitung di
        frontend berdasarkan CVE stats, KEV, exposure, criticality, usia CVE,
        dan status patch.
      </p>
    </div>
  );
}
