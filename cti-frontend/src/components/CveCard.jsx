// src/components/CveCard.jsx
import React from "react";

const sevColor = {
  CRITICAL: "bg-rose-600",
  HIGH: "bg-amber-500",
  MEDIUM: "bg-orange-500",
  LOW: "bg-sky-500",
  UNKNOWN: "bg-neutral-500",
};

function fmtDate(d) {
  if (!d) return "-";
  try {
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return d;
    return dt.toISOString().slice(0, 10);
  } catch {
    return d;
  }
}

export default function CveCard({ cve, onClick }) {
  const s = (cve?.severity || "UNKNOWN").toUpperCase();
  
  // Severity accent border colors
  const borderColors = {
    CRITICAL: "border-l-rose-600",
    HIGH: "border-l-amber-500",
    MEDIUM: "border-l-orange-500",
    LOW: "border-l-sky-500",
    UNKNOWN: "border-l-gray-400",
  };

  const badgeColors = {
    CRITICAL: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-300",
    HIGH: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    MEDIUM: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300",
    LOW: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
    UNKNOWN: "bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-300",
  };

  return (
    <button
      onClick={onClick}
      className={`relative text-left rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-sm hover:shadow-md transition-all duration-200 p-4 w-full group overflow-hidden border-l-[6px] ${borderColors[s] || borderColors.UNKNOWN}`}
    >
      <div className="flex items-center justify-between gap-3 mb-2">
        <h3 className="text-base font-bold tracking-tight text-gray-900 dark:text-white group-hover:text-blue-600 transition-colors">
          {cve?.id}
        </h3>
        <span
          className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
            badgeColors[s] || badgeColors.UNKNOWN
          }`}
        >
          {s}
        </span>
      </div>
      
      <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
        <span>{fmtDate(cve?.published_date)}</span>
        {cve?.cvss_score ? (
           <>
             <span>•</span>
             <span className="font-semibold text-gray-700 dark:text-gray-300">CVSS {cve.cvss_score}</span>
           </>
        ) : null}
      </div>

      <p className="text-sm text-gray-600 dark:text-gray-400 line-clamp-2 leading-relaxed">
        {cve?.description || cve?.summary || "No description available."}
      </p>
    </button>
  );
}
