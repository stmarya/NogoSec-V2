import React, { useEffect, useState } from "react";
import api from "../../services/api"; // Adjust path if needed
import {
  ExclamationTriangleIcon,
  CheckCircleIcon,
  XCircleIcon,
} from "@heroicons/react/24/outline";

export default function GlobalSoftwareTable({ onViewAsset }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [quality, setQuality] = useState(null);
  const [qualityPolicy, setQualityPolicy] = useState(null);

  // Pagination & Filtering
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [sortDir, setSortDir] = useState("asc");

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchDraft), 500);
    return () => clearTimeout(t);
  }, [searchDraft]);

  const fetchQuality = async () => {
    try {
      const qualityResp = await api.get(
        "/api/inventory/software/quality",
        {
          search,
          sample_size: 100,
          min_confidence: 0.8,
        },
        { timeoutMs: 45000 },
      );
      setQuality(qualityResp || null);
    } catch (err) {
      console.warn("[GlobalSoftwareTable] quality fetch failed:", err);
    }
  };

  const fetchSoftware = async ({ withQuality = true } = {}) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.get(
        "/api/inventory/software",
        {
          page,
          size,
          search,
          sort_by: sortBy,
          sort_dir: sortDir,
          min_confidence: 0.8,
          confidence_action: "flag",
        },
        { timeoutMs: 45000 },
      );

      setItems(resp.items || []);
      setTotal(resp.total || 0);
      setQualityPolicy(resp.quality_policy || null);

      if (withQuality) {
        await fetchQuality();
      }
    } catch (err) {
      console.error(err);
      setError("Failed to load software inventory.");
    } finally {
      setLoading(false);
    }
  };

  const qualityStatusClass =
    quality?.status === "good"
      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
      : quality?.status === "needs_attention"
        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
        : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300";

  const pct = (v) => `${Math.round((Number(v) || 0) * 100)}%`;

  const confidenceTone = (value) => {
    const val = Number(value);
    if (!Number.isFinite(val)) return "text-zinc-500 dark:text-zinc-400";
    if (val >= 0.9) return "text-emerald-600 dark:text-emerald-400";
    if (val >= 0.8) return "text-blue-600 dark:text-blue-400";
    if (val >= 0.6) return "text-amber-600 dark:text-amber-400";
    return "text-red-600 dark:text-red-400";
  };

  useEffect(() => {
    fetchSoftware({ withQuality: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, size, search, sortBy, sortDir]);

  const toggleMonitor = async (item) => {
    try {
      const version =
        item?.version && item.version !== "N/A" ? item.version : "*";
      if (item.is_monitored) {
        await api.del("/api/inventory/monitor", null, {
          body: { vendor: item.vendor, product: item.name, version },
          timeoutMs: 30000,
        });
      } else {
        await api.post(
          "/api/inventory/monitor",
          {
            vendor: item.vendor,
            product: item.name,
            version,
          },
          { timeoutMs: 30000 },
        );
      }

      setItems((prev) => {
        const next = prev.map((row) => {
          if (
            row.name === item.name &&
            row.vendor === item.vendor &&
            row.version === item.version
          ) {
            return { ...row, is_monitored: !row.is_monitored };
          }
          return row;
        });
        return [...next].sort(
          (a, b) =>
            Number(Boolean(b?.is_monitored)) - Number(Boolean(a?.is_monitored)),
        );
      });
      if (page !== 1) setPage(1);

      await fetchSoftware({ withQuality: false });

      // Notify Asset Inventory to refetch (monitored apps create/update assets)
      try {
        window.dispatchEvent(new CustomEvent("inventory:monitor-changed"));
      } catch {
        // ignore
      }
    } catch (err) {
      console.error("Failed to toggle monitor", err);
      // Optional: Show toast error
    }
  };

  const handleViewAsset = async (item) => {
    if (typeof onViewAsset !== "function") return;
    await onViewAsset(item);
  };

  const onSort = (col) => {
    setPage(1);
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(col);
    if (
      [
        "install_count",
        "cve_count",
        "cve_match_confidence",
        "is_monitored",
      ].includes(col)
    ) {
      setSortDir("desc");
    } else {
      setSortDir("asc");
    }
  };

  const SortHead = ({ label, col, align = "left" }) => {
    const active = sortBy === col;
    const arrow = active ? (sortDir === "asc" ? "↑" : "↓") : "↕";
    return (
      <button
        type="button"
        onClick={() => onSort(col)}
        className={`inline-flex items-center gap-1 ${align === "center" ? "justify-center w-full" : ""}`}
      >
        <span>{label}</span>
        <span className={active ? "text-indigo-500" : "text-zinc-400"}>
          {arrow}
        </span>
      </button>
    );
  };

  const totalPages = Math.ceil(total / size);

  return (
    <div className="w-full space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col md:flex-row gap-4 justify-between items-center bg-white dark:bg-zinc-900/50 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <div className="space-y-2 w-full md:w-auto">
          <h3 className="text-lg font-semibold text-zinc-800 dark:text-zinc-200">
            Installed Software (Aggregated)
          </h3>
          {quality && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full font-medium ${qualityStatusClass}`}
              >
                Quality:{" "}
                {quality.status === "good"
                  ? "Good"
                  : quality.status === "needs_attention"
                    ? "Needs Attention"
                    : "No Data"}
              </span>
              <span className="text-zinc-600 dark:text-zinc-300">
                Coverage {pct(quality.coverage_ratio)}
              </span>
              <span className="text-zinc-600 dark:text-zinc-300">
                Low confidence {pct(quality.low_confidence_ratio)}
              </span>
              <span className="text-zinc-600 dark:text-zinc-300">
                Unknown EOL {pct(quality.unknown_eol_ratio)}
              </span>
            </div>
          )}
        </div>
        <div className="w-full md:w-auto">
          <input
            type="text"
            placeholder="Search software..."
            className="w-full md:w-64 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300">
          {error}
        </div>
      )}

      {quality && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 text-sm">
          <div>
            <div className="text-zinc-500 dark:text-zinc-400">
              Evaluated Items
            </div>
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              {quality.evaluated_items ?? "-"}
            </div>
          </div>
          <div>
            <div className="text-zinc-500 dark:text-zinc-400">Sample Size</div>
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              {quality.sample_size ?? "-"}
            </div>
          </div>
          <div>
            <div className="text-zinc-500 dark:text-zinc-400">
              Min Confidence
            </div>
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              {quality.min_confidence ?? "-"}
            </div>
          </div>
          <div>
            <div className="text-zinc-500 dark:text-zinc-400">
              Page Diagnostics
            </div>
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              Low conf {qualityPolicy?.low_confidence_in_page ?? 0} • Unknown
              EOL {qualityPolicy?.unknown_eol_in_page ?? 0}
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm text-zinc-500 dark:text-zinc-400">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300">
              <tr>
                <th className="px-6 py-3 font-semibold text-center">
                  <SortHead label="Monitor" col="is_monitored" align="center" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Software Name" col="name" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Vendor" col="vendor" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Version" col="version" />
                </th>
                <th className="px-6 py-3 font-semibold text-center">
                  <SortHead
                    label="Install Count"
                    col="install_count"
                    align="center"
                  />
                </th>
                <th className="px-6 py-3 font-semibold text-center">
                  <SortHead label="CVEs" col="cve_count" align="center" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Match Method" col="cve_match_method" />
                </th>
                <th className="px-6 py-3 font-semibold text-center">
                  <SortHead
                    label="Confidence"
                    col="cve_match_confidence"
                    align="center"
                  />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Supported" col="eol_status" />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan="9" className="p-8 text-center">
                    Loading...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan="9" className="p-8 text-center">
                    No software found.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr
                    key={idx}
                    onClick={() => handleViewAsset(item)}
                    className={`hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors ${
                      typeof onViewAsset === "function" ? "cursor-pointer" : ""
                    }`}
                  >
                    <td className="px-6 py-4 text-center">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMonitor(item);
                        }}
                        className={`p-1 rounded-full transition-colors ${
                          item.is_monitored
                            ? "text-yellow-500 hover:text-yellow-600 bg-yellow-50 dark:bg-yellow-900/20"
                            : "text-zinc-300 hover:text-zinc-400"
                        }`}
                        title={
                          item.is_monitored
                            ? "Stop Monitoring"
                            : "Monitor this software"
                        }
                      >
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          className="w-6 h-6"
                        >
                          <path
                            fillRule="evenodd"
                            d="M10.788 3.21c.448-1.077 1.976-1.077 2.424 0l2.082 5.007 5.404.433c1.164.093 1.636 1.545.749 2.305l-4.117 3.527 1.257 5.273c.271 1.136-.964 2.033-1.96 1.425L12 18.354 7.373 21.18c-.996.608-2.231-.29-1.96-1.425l1.257-5.273-4.117-3.527c-.887-.76-.415-2.212.749-2.305l5.404-.433 2.082-5.006z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </button>
                    </td>
                    <td className="px-6 py-4 font-medium text-zinc-900 dark:text-zinc-100">
                      <div className="flex items-center gap-2">{item.name}</div>
                    </td>
                    <td className="px-6 py-4">{item.vendor || "-"}</td>
                    <td className="px-6 py-4 font-mono text-zinc-600 dark:text-zinc-400">
                      {item.version || "N/A"}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300">
                        {item.install_count}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex justify-center items-center gap-2">
                        {(item.security?.cve_count || 0) > 0 ? (
                          <>
                            <ExclamationTriangleIcon className="w-5 h-5 text-red-500" />
                            <span className="text-red-600 dark:text-red-400 font-semibold">
                              {item.security?.cve_count || 0}
                            </span>
                          </>
                        ) : (
                          <>
                            <CheckCircleIcon className="w-5 h-5 text-green-500" />
                            <span className="text-green-600 dark:text-green-400">
                              0
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {item.security?.cve_match_method || "-"}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span
                        className={`font-semibold ${confidenceTone(item.security?.cve_match_confidence)}`}
                        title={
                          item.low_confidence
                            ? "Below policy threshold"
                            : "Within policy threshold"
                        }
                      >
                        {Number.isFinite(
                          Number(item.security?.cve_match_confidence),
                        )
                          ? `${Math.round(Number(item.security?.cve_match_confidence) * 100)}%`
                          : "-"}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {!item.is_monitored ? (
                        <span className="text-zinc-500">Not monitored</span>
                      ) : item.security?.eol_status === "EOL" ? (
                        <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                          <XCircleIcon className="w-4 h-4" /> EOL
                        </span>
                      ) : item.security?.eol_status === "Supported" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <CheckCircleIcon className="w-4 h-4" /> Supported
                        </span>
                      ) : item.security?.eol_status ? (
                        <span className="text-amber-600 dark:text-amber-400">
                          {item.security.eol_status}
                        </span>
                      ) : (
                        <span className="text-zinc-500">
                          Unknown (EOL data unavailable)
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <span className="text-sm text-zinc-500">
            Page {page} of {totalPages || 1} (Total: {total})
          </span>
          <div className="flex gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1 rounded bg-zinc-100 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-sm"
            >
              Previous
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded bg-zinc-100 hover:bg-zinc-200 disabled:opacity-50 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-sm"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
