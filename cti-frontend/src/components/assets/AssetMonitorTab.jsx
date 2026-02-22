// src/components/assets/AssetMonitorTab.jsx
// Watchlist view — shows assets marked is_monitored = true
import React, { useEffect, useState, useCallback, useMemo } from "react";
import { assets as assetsApi } from "../../services/api";

// ---- Icons ----
const IconStar = ({ filled }) =>
  filled ? (
    <svg viewBox="0 0 24 24" fill="currentColor" className="w-4 h-4">
      <path
        fillRule="evenodd"
        d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z"
        clipRule="evenodd"
      />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="w-4 h-4"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11.48 3.499a.562.562 0 011.04 0l2.125 5.111a.563.563 0 00.475.345l5.518.442c.499.040.701.663.321.988l-4.204 3.602a.563.563 0 00-.182.557l1.285 5.385a.562.562 0 01-.84.61l-4.725-2.885a.563.563 0 00-.586 0L6.982 20.54a.562.562 0 01-.84-.61l1.285-5.386a.562.562 0 00-.182-.557l-4.204-3.602a.562.562 0 01.321-.988l5.518-.442a.563.563 0 00.475-.345L11.48 3.5z"
      />
    </svg>
  );

const IconAgent = ({ active }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    className={`w-4 h-4 ${active ? "text-emerald-500" : "text-slate-400"}`}
  >
    <rect x="2" y="3" width="20" height="14" rx="2" />
    <line x1="8" y1="21" x2="16" y2="21" />
    <line x1="12" y1="17" x2="12" y2="21" />
  </svg>
);

const sevBadge = (stats) => {
  if (!stats) return null;
  const { critical = 0, high = 0, kev = 0 } = stats;
  if (kev > 0)
    return {
      label: `${kev} KEV`,
      cls: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 border border-rose-200 dark:border-rose-800",
    };
  if (critical > 0)
    return {
      label: `${critical} Critical`,
      cls: "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300 border border-rose-200 dark:border-rose-800",
    };
  if (high > 0)
    return {
      label: `${high} High`,
      cls: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300 border border-orange-200 dark:border-orange-800",
    };
  return null;
};

export default function AssetMonitorTab({ onView, onToggleMonitor }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(null); // asset id being toggled
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState("asc");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await assetsApi.list({ monitored_only: "true", size: 200 });
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleUnmonitor = async (item) => {
    setToggling(item.id);
    try {
      await assetsApi.toggleMonitor(item.id);
      setItems((prev) => prev.filter((a) => a.id !== item.id));
      onToggleMonitor?.();
    } finally {
      setToggling(null);
    }
  };

  const onSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(col);
    setSortDir(col === "cve" ? "desc" : "asc");
  };

  const sortedItems = useMemo(() => {
    const arr = [...items];
    const direction = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      let av;
      let bv;
      if (sortBy === "vendor") {
        av = String(a?.vendor || "").toLowerCase();
        bv = String(b?.vendor || "").toLowerCase();
      } else if (sortBy === "version") {
        av = String(a?.version || "").toLowerCase();
        bv = String(b?.version || "").toLowerCase();
      } else if (sortBy === "cve") {
        av = Number(a?.cve_stats?.total ?? a?.cve_count ?? 0);
        bv = Number(b?.cve_stats?.total ?? b?.cve_count ?? 0);
      } else if (sortBy === "agent") {
        av = Number(Boolean(a?.has_agent));
        bv = Number(Boolean(b?.has_agent));
      } else {
        av = String(a?.name || "").toLowerCase();
        bv = String(b?.name || "").toLowerCase();
      }

      if (av < bv) return -1 * direction;
      if (av > bv) return 1 * direction;
      return 0;
    });
    return arr;
  }, [items, sortBy, sortDir]);

  const SortHead = ({ label, col }) => {
    const active = sortBy === col;
    const arrow = active ? (sortDir === "asc" ? "↑" : "↓") : "↕";
    return (
      <button
        type="button"
        onClick={() => onSort(col)}
        className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 inline-flex items-center gap-1"
      >
        <span>{label}</span>
        <span className={active ? "text-indigo-500" : "text-slate-400"}>
          {arrow}
        </span>
      </button>
    );
  };

  // ---- Empty State ----
  if (!loading && items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center gap-4">
        <div className="p-5 rounded-2xl bg-amber-50 dark:bg-amber-900/20 text-amber-500">
          <IconStar filled={false} />
        </div>
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
            Your watchlist is empty
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-xs">
            Go to the <strong>Asset Inventory</strong> tab and click the ⭐ star
            button on any asset to add it here.
          </p>
        </div>
      </div>
    );
  }

  // ---- Loading skeletons ----
  if (loading) {
    return (
      <div className="space-y-3 p-2">
        {[...Array(4)].map((_, i) => (
          <div
            key={i}
            className="h-[76px] animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/60"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-zinc-900 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800/60">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <span className="text-amber-500">
              <IconStar filled />
            </span>
            Watchlist
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {items.length} asset{items.length !== 1 ? "s" : ""} monitored
          </p>
        </div>
        <button
          onClick={load}
          className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          Refresh
        </button>
      </div>

      <div className="grid grid-cols-5 gap-3 px-6 py-2 border-b border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-800/20">
        <SortHead label="Asset" col="name" />
        <SortHead label="Vendor" col="vendor" />
        <SortHead label="Version" col="version" />
        <SortHead label="CVEs" col="cve" />
        <SortHead label="Agent" col="agent" />
      </div>

      {/* List */}
      <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
        {sortedItems.map((item) => {
          const badge = sevBadge(item.cve_stats);
          const totalCves = item.cve_stats?.total ?? item.cve_count ?? 0;
          const isToggling = toggling === item.id;

          return (
            <div
              key={item.id}
              className="group flex items-center gap-4 px-6 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors cursor-pointer"
              onClick={() => onView?.(item)}
            >
              {/* Agent indicator dot */}
              <div title={item.has_agent ? "Agent linked" : "No agent"}>
                <IconAgent active={!!item.has_agent} />
              </div>

              {/* Main info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {item.name}
                  </span>
                  {item.environment && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-300 border border-indigo-100 dark:border-indigo-800 flex-shrink-0">
                      {item.environment}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{item.vendor || "—"}</span>
                  <>
                    <span className="opacity-40">·</span>
                    <span className="font-mono">{item.version || "N/A"}</span>
                  </>
                </div>
              </div>

              {/* CVE / severity badge */}
              <div className="flex-shrink-0 flex items-center gap-2">
                {badge ? (
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                ) : totalCves > 0 ? (
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {totalCves} CVEs
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">No CVEs</span>
                )}
              </div>

              {/* Unmonitor (star) button */}
              <button
                disabled={isToggling}
                onClick={(e) => {
                  e.stopPropagation();
                  handleUnmonitor(item);
                }}
                title="Remove from Watchlist"
                className="flex-shrink-0 p-1.5 rounded-md text-amber-500 hover:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors opacity-0 group-hover:opacity-100 disabled:opacity-50"
              >
                {isToggling ? (
                  <svg
                    className="animate-spin w-4 h-4"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8v8H4z"
                    />
                  </svg>
                ) : (
                  <IconStar filled />
                )}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
