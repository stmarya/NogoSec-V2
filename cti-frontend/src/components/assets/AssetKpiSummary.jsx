// src/components/assets/AssetKpiSummary.jsx
import React from "react";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

function Card({ label, value = "-", hint, onClick }) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cx(
        "rounded-2xl border border-slate-200 bg-white dark:bg-slate-900",
        "dark:border-slate-700 px-3 py-3 shadow-sm flex flex-col text-left",
        onClick &&
          "hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer transition"
      )}
    >
      <span className="text-xs text-slate-500 dark:text-slate-400">
        {label}
      </span>
      <span className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-50">
        {value}
      </span>
      {hint ? (
        <span className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
          {hint}
        </span>
      ) : null}
    </Comp>
  );
}

/**
 * Placeholder KPI summary — tidak memanggil backend sama sekali.
 * Nanti bisa di-upgrade untuk pakai data asli dari API analytics.
 */
export default function AssetKpiSummary({
  start,
  end,
  onFilterChange,
  className = "",
}) {
  const emit = (payload) => () => {
    if (typeof onFilterChange === "function") {
      onFilterChange({ payload });
    }
  };

  return (
    <div
      className={cx(
        "rounded-2xl border border-slate-200 bg-white dark:bg-slate-900",
        "dark:border-slate-700 p-4 shadow-sm",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3 mb-3">
        <div>
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            Asset Overview (placeholder)
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Periode {start || "?"} s/d {end || "?"}. Panel ini belum terhubung
            ke backend analytics, jadi angka masih kosong.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card
          label="Total Assets"
          value="-"
          hint="Mengikuti filter & tenant aktif"
        />
        <Card
          label="Assets with Vulnerabilities"
          value="-"
          hint="Memiliki minimal 1 CVE"
          onClick={emit({ has_vuln: true })}
        />
        <Card
          label="Internet-Facing"
          value="-"
          hint="Exposure = Internet"
          onClick={emit({ exposure: "Internet" })}
        />
        <Card
          label="EOL / EOS"
          value="-"
          hint="Perlu prioritas lifecycle"
          onClick={emit({ eol: true })}
        />
      </div>

      <p className="mt-3 text-[11px] text-slate-400 dark:text-slate-500">
        Begitu endpoint analytics aset sudah siap, panel ini bisa di-upgrade
        untuk menampilkan angka sebenarnya tanpa mengubah layout & wiring
        filter.
      </p>
    </div>
  );
}
