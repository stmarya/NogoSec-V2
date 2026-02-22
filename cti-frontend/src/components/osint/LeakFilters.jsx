// File: src/components/osint/LeakFilters.jsx
// Description: Filters row (search, severity, status, date range) + Upload button

import React from "react";

const severities = ["all", "low", "medium", "high", "critical"];
const statuses = ["all", "new", "investigating", "resolved", "closed"];

export default function LeakFilters({
  query,
  onQueryChange,
  severity,
  onSeverityChange,
  status,
  onStatusChange,
  dateRange,
  onDateRangeChange,
  onOpenUpload,
}) {
  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className="flex flex-1 items-center gap-2">
        <input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search email / username / domain / breach"
          className="w-full md:w-96 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <select
          value={severity}
          onChange={(e) => onSeverityChange(e.target.value)}
          className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 py-2 text-sm"
        >
          {severities.map((s) => (
            <option key={s} value={s}>
              {s.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(e) => onStatusChange(e.target.value)}
          className="rounded-xl border border-neutral-300 dark:border-neutral-700 bg-transparent px-3 py-2 text-sm"
        >
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenUpload}
          className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm px-3 py-2"
        >
          Upload Data (Manual)
        </button>
      </div>
    </div>
  );
}
