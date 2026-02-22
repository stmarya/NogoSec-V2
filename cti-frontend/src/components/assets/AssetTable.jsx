// src/components/assets/AssetTable.jsx
import React from "react";
import Skeleton from "../common/Skeleton";

// --- Icons ---
const IconEye = () => (
  <svg
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    viewBox="0 0 24 24"
  >
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const IconEdit = () => (
  <svg
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    viewBox="0 0 24 24"
  >
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </svg>
);
const IconTrash = () => (
  <svg
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    viewBox="0 0 24 24"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
  </svg>
);
const IconMore = () => (
  <svg
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    viewBox="0 0 24 24"
  >
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
    <circle cx="5" cy="12" r="1" />
  </svg>
);
const IconMonitored = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="currentColor"
    className="w-4 h-4 text-amber-500"
  >
    <path
      fillRule="evenodd"
      d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z"
      clipRule="evenodd"
    />
  </svg>
);

// --- Badge Helpers ---
const critClass = (val) => {
  const v = String(val || "").toUpperCase();
  if (v === "CRITICAL")
    return "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-200 border border-rose-200 dark:border-rose-800";
  if (v === "HIGH")
    return "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-200 border border-orange-200 dark:border-orange-800";
  if (v === "MEDIUM")
    return "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-200 border border-amber-200 dark:border-amber-800";
  if (v === "LOW")
    return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800";
  return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700";
};

const envClass = (val) => {
  const v = String(val || "").toUpperCase();
  if (v.includes("PROD"))
    return "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-200 border border-blue-200 dark:border-blue-800";
  if (v.includes("UAT") || v.includes("STAGING"))
    return "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800";
  return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700";
};

function Badge({ children, className = "" }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${className}`}
    >
      {children}
    </span>
  );
}

export default function AssetTable({
  items = [],
  loading = false,
  page = 1,
  size = 10,
  total = 0,
  onPageChange,
  onSizeChange,
  onView,
  onEdit,
  onDelete,
  onQuickAction,
  onRowClick,
  onToggleMonitor,
  onSort,
  sortBy,
  sortDir,
}) {
  const totalPages = Math.max(1, Math.ceil((total || 0) / (size || 10)));

  // Dynamic columns
  const hasProduct = items.some((a) => a?.product);
  const hasEnvironment = items.some((a) => a?.environment);
  const hasCriticality = items.some((a) => a?.criticality);

  const SortHead = ({ label, col, align = "left" }) => {
    const active = sortBy === col;
    const arrow = active ? (sortDir === "asc" ? "↑" : "↓") : "↕";
    return (
      <button
        type="button"
        onClick={() => onSort?.(col)}
        className={`inline-flex items-center gap-1 ${align === "right" ? "justify-end w-full" : ""}`}
      >
        <span>{label}</span>
        <span className={active ? "text-indigo-500" : "text-slate-400"}>
          {arrow}
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-zinc-900">
      {/* --- HEADER --- */}
      <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800/60">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Asset Inventory
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Showing{" "}
            <span className="font-medium text-slate-900 dark:text-white">
              {items.length}
            </span>{" "}
            of{" "}
            <span className="font-medium text-slate-900 dark:text-white">
              {total}
            </span>{" "}
            total assets
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Rows:
          </span>
          <div className="relative">
            <select
              value={size}
              onChange={(e) => onSizeChange?.(Number(e.target.value))}
              className="appearance-none rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-3 pr-8 text-xs font-semibold text-slate-700 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {[5, 10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-slate-500">
              <svg
                className="h-3 w-3"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M19 9l-7 7-7-7"
                />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {/* --- TABLE --- */}
      <div className="overflow-x-auto min-h-[300px]">
        <table className="min-w-full text-left text-sm whitespace-nowrap">
          <thead className="bg-slate-50/50 dark:bg-slate-800/20">
            <tr className="border-b border-slate-100 dark:border-slate-800/60">
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <SortHead label="Asset" col="name" />
              </th>
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <SortHead label="Vendor" col="vendor" />
              </th>
              {hasProduct && (
                <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <SortHead label="Product" col="product" />
                </th>
              )}
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <SortHead label="Version" col="version" />
              </th>
              {hasEnvironment && (
                <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <SortHead label="Env" col="environment" />
                </th>
              )}
              {hasCriticality && (
                <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <SortHead label="Criticality" col="criticality" />
                </th>
              )}
              <th className="px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <SortHead label="CVEs" col="cve_count" />
              </th>
              <th className="px-6 py-3 text-right text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Action
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 bg-white dark:bg-zinc-900/50">
            {loading && items.length === 0 ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-6 py-4" colSpan={8}>
                    <div className="flex gap-4">
                      <Skeleton className="w-24 h-4 ml-0" />
                      <Skeleton className="w-16 h-4" />
                      <Skeleton className="w-12 h-4" />
                    </div>
                  </td>
                </tr>
              ))
            ) : items.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-6 py-12 text-center text-slate-400 dark:text-slate-500 italic"
                >
                  No assets found. Try adjusting your filters.
                </td>
              </tr>
            ) : (
              items.map((item) => {
                const cves = item?.cve_stats?.total ?? item?.cve_count ?? 0;
                return (
                  <tr
                    key={item.id}
                    onClick={() => onRowClick?.(item)}
                    className="group hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {item.name || "-"}
                        </div>
                        {item.is_monitored && (
                          <span title="In Watchlist">
                            <IconMonitored />
                          </span>
                        )}
                        {!item.is_monitored && item.has_monitored_software && (
                          <span
                            title="Has Monitored Software"
                            className="opacity-50"
                          >
                            <IconMonitored />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-600 dark:text-slate-400">
                      {item.vendor || "-"}
                    </td>
                    {hasProduct && (
                      <td className="px-6 py-4 text-slate-500 dark:text-slate-400">
                        {item.product || "-"}
                      </td>
                    )}
                    <td className="px-6 py-4 text-slate-500 dark:text-slate-400 font-mono text-xs">
                      {item.version || "-"}
                    </td>
                    {hasEnvironment && (
                      <td className="px-6 py-4">
                        <Badge className={envClass(item.environment)}>
                          {item.environment || "Unknown"}
                        </Badge>
                      </td>
                    )}
                    {hasCriticality && (
                      <td className="px-6 py-4">
                        <Badge className={critClass(item.criticality)}>
                          {item.criticality || "Unknown"}
                        </Badge>
                      </td>
                    )}
                    <td className="px-6 py-4">
                      {cves > 0 ? (
                        <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300">
                          {cves}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-xs">-</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-60 group-hover:opacity-100 transition-opacity">
                        {onToggleMonitor && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleMonitor(item);
                            }}
                            title={
                              item.is_monitored
                                ? "Remove from Watchlist"
                                : "Add to Watchlist"
                            }
                            className={`p-1.5 rounded-md transition-colors ${
                              item.is_monitored
                                ? "text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/30"
                                : "text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                            }`}
                          >
                            {item.is_monitored ? (
                              <IconMonitored />
                            ) : (
                              <svg
                                width="18"
                                height="18"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.5"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.040.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
                                />
                              </svg>
                            )}
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onView?.(item);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 dark:hover:text-indigo-300 transition-colors"
                          title="View Details"
                        >
                          <IconEye />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit?.(item);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/30 dark:hover:text-amber-300 transition-colors"
                          title="Edit Asset"
                        >
                          <IconEdit />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete?.(item);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/30 dark:hover:text-rose-300 transition-colors"
                          title="Delete Asset"
                        >
                          <IconTrash />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onQuickAction?.(item);
                          }}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white transition-colors"
                          title="More Actions"
                        >
                          <IconMore />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* --- FOOTER / PAGINATION --- */}
      <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 dark:border-slate-800/60 bg-slate-50/30 dark:bg-slate-900/30">
        <button
          onClick={() => onPageChange?.(page - 1)}
          disabled={page <= 1}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 bg-white border border-slate-200 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          Previous
        </button>

        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
          Page {page} of {totalPages}
        </span>

        <button
          onClick={() => onPageChange?.(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 bg-white border border-slate-200 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          Next
        </button>
      </div>
    </div>
  );
}
