// src/components/AssetStatCards.jsx
import React from "react";

/**
 * Kartu metrik bergaya Dashboard:
 * - Tanpa warna border; hanya border netral tipis + shadow halus
 * - Konten full center (judul & angka)
 * - Klik = quick filter (opsional), tanpa label "Filter" saat hover
 */
function Card({ title, value, sub, onClick }) {
  const Wrapper = typeof onClick === "function" ? "button" : "div";
  return (
    <Wrapper
      onClick={onClick}
      className={[
        "group relative w-full text-left rounded-2xl",
        "bg-white dark:bg-gray-900",
        "border border-gray-200 dark:border-gray-800", // netral, bukan berwarna
        "shadow-sm hover:shadow-md transition-all",
        "focus:outline-none focus:ring-2 ring-offset-2 ring-blue-300 dark:ring-offset-gray-950",
        "px-5 py-4 md:px-6 md:py-5",
        typeof onClick === "function" ? "cursor-pointer" : "",
      ].join(" ")}
      aria-pressed="false"
    >
      <div className="text-center">
        {/* Judul: sama gaya dengan dashboard (tebal & center) */}
        <div className="text-base md:text-lg font-semibold text-gray-800 dark:text-gray-100 tracking-tight">
          {title}
        </div>
        {/* Angka besar—match dashboard cards */}
        <div className="mt-1.5 md:mt-2 text-3xl md:text-4xl font-extrabold text-gray-900 dark:text-gray-100">
          {value}
        </div>
        {sub ? (
          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {sub}
          </div>
        ) : null}
      </div>
    </Wrapper>
  );
}

/**
 * Props:
 * - summary: { total, atRisk, internetRisk, eol }
 * - loading: boolean
 * - onQuickFilter: (key: 'atRisk' | 'internetRisk' | 'eol') => void
 */
export default function AssetStatCards({
  summary = {},
  loading = false,
  onQuickFilter,
}) {
  const S = summary || {};
  const val = (x) => (loading ? "…" : x ?? 0);

  return (
    <div className="relative" role="group" aria-label="Asset statistics">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <Card title="Total Assets" value={val(S.total)} />
        <Card
          title="At Risk (Crit/High/KEV)"
          value={val(S.atRisk)}
          onClick={() => onQuickFilter?.("atRisk")}
        />
        <Card
          title="Internet-Facing at Risk"
          value={val(S.internetRisk)}
          onClick={() => onQuickFilter?.("internetRisk")}
        />
        <Card
          title="EOL / EOS"
          value={val(S.eol)}
          onClick={() => onQuickFilter?.("eol")}
        />
      </div>

      {/* Overlay loading halus */}
      {loading && (
        <div
          className="pointer-events-none absolute inset-0 bg-white/40 dark:bg-black/20 backdrop-blur-[1px] rounded-2xl"
          aria-hidden="true"
        >
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="animate-spin h-6 w-6 rounded-full border-2 border-gray-400 border-t-transparent" />
          </div>
        </div>
      )}
    </div>
  );
}
