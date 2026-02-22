// src/pages/RouteMonitor.jsx — FULL FINAL VERSION (with extras section)
import React, { useEffect, useState, useMemo } from "react";
import { buildApiUrl } from "../services/api";
import { getToken } from "../services/auth";

// Helper header minimum (auth only)
function getAuthHeaders() {
  const token = getToken();

  const headers = {
    "Content-Type": "application/json",
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  return headers;
}

export default function RouteMonitor() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [filterQuery, setFilterQuery] = useState("");

  async function fetchRoutesHealth() {
    try {
      setLoading(true);
      setError(null);

      const res = await fetch(buildApiUrl("/api/system/routes-health"), {
        headers: getAuthHeaders(),
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = await res.json();
      setData(json);
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Failed to fetch routes health:", err);
      setError(err.message || "Unknown error");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchRoutesHealth();
  }, []);

  const totalExpected = data?.results?.length ?? 0;
  const missingCount = data?.missing_count ?? 0;
  const extraCount = data?.extra_count ?? 0;
  const ok = data?.ok ?? false;

  const filteredResults = useMemo(() => {
    if (!data?.results) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return data.results;
    return data.results.filter((r) => {
      const mod = (r.module || "").toLowerCase();
      const path = (r.path || "").toLowerCase();
      const name = (r.route_name || "").toLowerCase();
      return (
        mod.includes(q) ||
        path.includes(q) ||
        name.includes(q) ||
        r.method.toLowerCase().includes(q)
      );
    });
  }, [data, filterQuery]);

  return (
    <div className="px-6 py-6">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-100">
            API Route Monitor
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Monitoring keberadaan route-route penting di backend CTI App.
            <br className="hidden sm:block" />
            Kalau ada router kehapus atau tidak ter-register, akan muncul di
            bagian <span className="font-medium">Missing Routes</span>. Route
            ekstra (di luar kontrak) ditandai sebagai{" "}
            <span className="font-medium">Extra Routes</span>.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {lastUpdated && (
            <div className="hidden text-xs text-gray-500 dark:text-gray-400 sm:block">
              Last updated:{" "}
              {lastUpdated.toLocaleString(undefined, {
                hour12: false,
              })}
            </div>
          )}
          <button
            onClick={fetchRoutesHealth}
            className="inline-flex items-center rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"
          >
            ⟳ Refresh
          </button>
        </div>
      </div>

      {/* Loading state */}
      {loading && (
        <div className="rounded-2xl border border-gray-200 bg-white p-6 text-sm text-gray-600 shadow-sm dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
          Loading route health...
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-700 dark:bg-red-900/30 dark:text-red-200">
          Gagal mengambil data route health: {error}
        </div>
      )}

      {/* Content */}
      {!loading && data && (
        <>
          {/* Summary cards */}
          <div className="mb-6 grid gap-4 md:grid-cols-4">
            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm panel-hover dark:border-gray-700 dark:bg-gray-900">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Total Expected Routes
              </p>
              <p className="mt-2 text-2xl font-semibold text-gray-900 dark:text-gray-100">
                {totalExpected}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm panel-hover dark:border-gray-700 dark:bg-gray-900">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Missing Routes (Required Only)
              </p>
              <p
                className={`mt-2 text-2xl font-semibold ${
                  missingCount === 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {missingCount}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm panel-hover dark:border-gray-700 dark:bg-gray-900">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Extra Routes (Not in Contract)
              </p>
              <p
                className={`mt-2 text-2xl font-semibold ${
                  extraCount === 0
                    ? "text-gray-700 dark:text-gray-200"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {extraCount}
              </p>
            </div>

            <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm panel-hover dark:border-gray-700 dark:bg-gray-900">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Overall Status
              </p>
              <div className="mt-2 inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-medium">
                <span
                  className={`h-2 w-2 rounded-full ${
                    ok ? "bg-emerald-500" : "bg-red-500"
                  }`}
                />
                <span
                  className={
                    ok
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-red-700 dark:text-red-300"
                  }
                >
                  {ok
                    ? "All required routes registered"
                    : "Some required routes are missing"}
                </span>
              </div>
              {lastUpdated && (
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400 sm:hidden">
                  Last updated:{" "}
                  {lastUpdated.toLocaleString(undefined, {
                    hour12: false,
                  })}
                </p>
              )}
            </div>
          </div>

          {/* Filter bar */}
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex-1">
              <input
                type="text"
                placeholder="Filter by module / path / name..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
              />
            </div>
          </div>

          {/* Detail table (expected routes) */}
          <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm panel-hover dark:border-gray-700 dark:bg-gray-900">
            <div className="border-b border-gray-100 px-4 py-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
              <span className="font-medium">
                Detail Routes ({filteredResults.length})
              </span>{" "}
              • hijau = registered, merah = missing
            </div>
            <div className="max-h-[600px] overflow-auto">
              <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
                <thead className="bg-gray-50 dark:bg-gray-800/60">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Module
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Method
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Path
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Route Name
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Required
                    </th>
                    <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-800 dark:bg-gray-900">
                  {filteredResults.map((r) => {
                    const key = `${r.module}-${r.method}-${r.path}`;
                    const required =
                      typeof r.required === "boolean" ? r.required : true;
                    const exists = !!r.exists;

                    return (
                      <tr
                        key={key}
                        className={
                          !exists && required
                            ? "bg-red-50/60 dark:bg-red-900/20"
                            : ""
                        }
                      >
                        <td className="px-4 py-2 text-xs font-medium text-gray-700 dark:text-gray-200">
                          {r.module || "-"}
                        </td>
                        <td className="px-4 py-2 align-top">
                          <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-xs font-mono font-semibold text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                            {r.method}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-xs font-mono text-gray-800 dark:text-gray-100">
                          {r.path}
                        </td>
                        <td className="px-4 py-2 text-xs text-gray-500 dark:text-gray-400">
                          {r.route_name || (
                            <span className="text-gray-400">-</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {required ? (
                            <span className="inline-flex rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                              Required
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-900/40 dark:text-blue-200">
                              Optional
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          {exists ? (
                            <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                              ✓ Registered
                            </span>
                          ) : required ? (
                            <span className="inline-flex rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/40 dark:text-red-300">
                              ✗ Missing
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                              ⓘ Optional missing
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Extra routes section */}
          {extraCount > 0 && (
            <div className="mt-6 overflow-hidden rounded-2xl border border-amber-200 bg-amber-50/70 shadow-sm dark:border-amber-700 dark:bg-amber-900/10">
              <div className="border-b border-amber-100 px-4 py-3 text-xs text-amber-800 dark:border-amber-800 dark:text-amber-200">
                <span className="font-medium">
                  Extra Routes ({data.extras.length})
                </span>{" "}
                • route terdaftar di FastAPI tapi tidak ada di kontrak
                EXPECTED_ROUTES. Ini belum tentu salah, tapi layak di-review.
              </div>
              <div className="max-h-[400px] overflow-auto">
                <table className="min-w-full divide-y divide-amber-100 text-sm dark:divide-amber-800">
                  <thead className="bg-amber-50 dark:bg-amber-900/30">
                    <tr>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-200">
                        Method
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-200">
                        Path
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-200">
                        Route Name
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-amber-800 dark:text-amber-200">
                        Tags
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100 bg-amber-50/60 dark:divide-amber-800 dark:bg-transparent">
                    {data.extras.map((r, idx) => (
                      <tr key={`${r.method}-${r.path}-${idx}`}>
                        <td className="px-4 py-2 align-top">
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-mono font-semibold text-amber-800 dark:bg-amber-900/60 dark:text-amber-100">
                            {r.method}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-xs font-mono text-amber-900 dark:text-amber-100">
                          {r.path}
                        </td>
                        <td className="px-4 py-2 text-xs text-amber-900 dark:text-amber-100">
                          {r.route_name || (
                            <span className="opacity-60">-</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs text-amber-900 dark:text-amber-100">
                          {Array.isArray(r.tags) && r.tags.length > 0
                            ? r.tags.join(", ")
                            : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
