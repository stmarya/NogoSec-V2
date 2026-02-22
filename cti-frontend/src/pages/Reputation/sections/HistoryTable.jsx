import React, { useMemo } from "react";
import { FaChevronLeft, FaChevronRight, FaClock, FaFingerprint, FaGlobe, FaLink, FaServer } from "react-icons/fa";

const nonEmpty = (v) =>
  v !== undefined && v !== null && String(v).trim() !== "";

const toDateString = (raw) => {
  if (!nonEmpty(raw)) return "-";
  const d = new Date(raw);
  return isNaN(d.getTime()) ? String(raw) : d.toLocaleString();
};

const getRiskConfig = (label) => {
  const s = String(label || "").toLowerCase();
  if (s === "malicious") {
    return {
      bg: "bg-red-100 dark:bg-red-900/30",
      text: "text-red-700 dark:text-red-300",
      border: "border-red-200 dark:border-red-800",
    };
  }
  if (s === "suspicious") {
    return {
      bg: "bg-orange-100 dark:bg-orange-900/30",
      text: "text-orange-700 dark:text-orange-300",
      border: "border-orange-200 dark:border-orange-800",
    };
  }
  if (s === "clean") {
    return {
      bg: "bg-green-100 dark:bg-green-900/30",
      text: "text-green-700 dark:text-green-300",
      border: "border-green-200 dark:border-green-800",
    };
  }
  return {
    bg: "bg-gray-100 dark:bg-gray-800",
    text: "text-gray-600 dark:text-gray-400",
    border: "border-gray-200 dark:border-gray-700",
  };
};

const getTypeIcon = (type) => {
  const t = String(type || "").toLowerCase();
  if (t === "ip") return FaServer;
  if (t === "domain") return FaGlobe;
  if (t === "hash") return FaFingerprint;
  if (t === "url") return FaLink;
  return FaServer;
};

export default function HistoryTable({
  rows = [],
  loading = false,
  page = 1,
  size = 20,
  total = 0,
  knownTotal = false,
  hasMore = false,
  onPageChange,
  onSizeChange,
  onSelect,
  onRowView,
}) {
  const totalPagesKnown = useMemo(
    () => Math.max(1, Math.ceil((total || 0) / (size || 20))),
    [total, size]
  );

  const softAbsTotal = (page - 1) * size + rows.length;
  const softTotalPages = Math.max(1, Math.ceil(softAbsTotal / (size || 1)));

  const rightPageText = knownTotal
    ? String(totalPagesKnown)
    : String(softTotalPages);
  const displayTotalText = knownTotal ? String(total) : String(softAbsTotal);

  const canPrev = page > 1;
  const canNext = knownTotal ? page < totalPagesKnown : hasMore;

  const goto = (p) => {
    if (knownTotal) {
      if (p < 1 || p > totalPagesKnown) return;
    } else {
      if (p < 1) return;
      if (p === page + 1 && !hasMore) return;
      if (p > page + 1) return;
    }
    onPageChange?.(p);
  };

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header with Pagination */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          {/* Total Count */}
          <div className="text-sm text-gray-700 dark:text-gray-300">
            Showing <span className="font-bold text-gray-900 dark:text-gray-100">{rows.length}</span> of{" "}
            <span className="font-bold text-gray-900 dark:text-gray-100">{displayTotalText}</span>
          </div>

          {/* Pagination Controls */}
          <div className="flex items-center gap-4">
            {/* Rows per page */}
            <div className="flex items-center gap-2">
              <label className="text-sm text-gray-600 dark:text-gray-400">
                Rows / page
              </label>
              <select
                value={size}
                onChange={(e) => onSizeChange?.(Number(e.target.value))}
                className="px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-600 text-sm text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {/* Page navigation */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => goto(page - 1)}
                disabled={!canPrev}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                aria-label="Previous page"
              >
                <FaChevronLeft className="text-xs" />
              </button>
              <div className="px-3 text-sm text-gray-700 dark:text-gray-300">
                <span className="font-bold text-gray-900 dark:text-gray-100">{page}</span> / {rightPageText}
              </div>
              <button
                type="button"
                onClick={() => goto(page + 1)}
                disabled={!canNext}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                aria-label="Next page"
              >
                <FaChevronRight className="text-xs" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full">
          <thead>
            <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50">
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                Value
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                Type
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                Last Seen
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                Risk
              </th>
              <th className="px-6 py-3 text-right text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={`s-${i}`} className="border-b border-gray-200 dark:border-gray-700/50">
                  <td className="px-6 py-4" colSpan={5}>
                    <div className="h-4 w-3/4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse" />
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center">
                  <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
                    No history yet.
                  </div>
                  <div className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                    Your lookup history will appear here
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((h, idx) => {
                const id = h.id ?? `${h.value}-${h.type}-${idx}`;
                const lastSeen = toDateString(h.last_seen);
                const riskLabel = h?.risk?.label ?? "unknown";
                const riskScore =
                  typeof h?.risk?.score === "number"
                    ? ` (${Math.round(h.risk.score)})`
                    : "";
                const riskConfig = getRiskConfig(riskLabel);
                const TypeIcon = getTypeIcon(h.type);

                const view = () => onRowView?.(h);
                const lookup = () =>
                  onSelect?.({ value: h.value, type: h.type });

                return (
                  <tr
                    key={id}
                    className="border-b border-gray-200 dark:border-gray-700/50 hover:bg-gray-50 dark:hover:bg-gray-900/50 transition-colors cursor-pointer"
                    onDoubleClick={lookup}
                  >
                    <td className="px-6 py-4">
                      <div className="text-sm text-gray-900 dark:text-gray-100 font-mono break-all">
                        {h.value}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 rounded bg-gray-100 dark:bg-gray-700">
                          <TypeIcon className="text-xs text-gray-600 dark:text-gray-400" />
                        </div>
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                          {h.type?.toUpperCase?.() || "-"}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                        <FaClock className="text-xs" />
                        {lastSeen}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center px-3 py-1 rounded-lg text-xs font-bold border ${riskConfig.bg} ${riskConfig.text} ${riskConfig.border}`}
                      >
                        {String(riskLabel).toUpperCase()}{riskScore}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={view}
                        className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
