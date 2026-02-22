// src/components/CveTopPairsTable.jsx
import React from "react";

export default function CveTopPairsTable({ rows = [], onPick }) {
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const hasData = Array.isArray(rows) && rows.length > 0;

  return (
    <div className="rounded-2xl border dark:border-gray-800 p-3 bg-white dark:bg-gray-900">
      <div className="text-base font-semibold mb-2">Top Vendor + Product</div>

      {!hasData ? (
        <div className="text-sm opacity-70 px-1 py-2">
          Belum ada data untuk periode/tenant ini.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900/60">
              <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left">
                <th>Vendor</th>
                <th>Product</th>
                <th className="text-right">Critical</th>
                <th className="text-right">High</th>
                <th className="text-right">Medium</th>
                <th className="text-right">Low</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 10).map((r, idx) => {
                const key = `${r.vendor || "?"}::${r.product || idx}`;
                const sev = r?.severity || {};
                const CRITICAL = num(sev.CRITICAL ?? sev.critical);
                const HIGH = num(sev.HIGH ?? sev.high);
                const MEDIUM = num(sev.MEDIUM ?? sev.medium);
                const LOW = num(sev.LOW ?? sev.low);
                const total = num(r?.total ?? CRITICAL + HIGH + MEDIUM + LOW);

                const handlePick = () => onPick?.(key);
                const handleKey = (e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick?.(key);
                  }
                };

                return (
                  <tr
                    key={key}
                    className="hover:bg-gray-50 dark:hover:bg-gray-800 cursor-pointer"
                    onClick={handlePick}
                    onKeyDown={handleKey}
                    tabIndex={0}
                    role="button"
                    aria-label={`Pilih ${r.vendor} ${r.product}`}
                  >
                    <td className="px-3 py-2">{r.vendor}</td>
                    <td className="px-3 py-2">{r.product}</td>
                    <td className="px-3 py-2 text-right">{CRITICAL}</td>
                    <td className="px-3 py-2 text-right">{HIGH}</td>
                    <td className="px-3 py-2 text-right">{MEDIUM}</td>
                    <td className="px-3 py-2 text-right">{LOW}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {total}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="text-xs opacity-70 mt-2">
        Klik atau tekan Enter/Space pada baris untuk menampilkan/menyembunyikan
        pair tersebut di grafik.
      </div>
    </div>
  );
}
