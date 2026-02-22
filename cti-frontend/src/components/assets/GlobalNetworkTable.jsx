import React, { useEffect, useState } from "react";
import api from "../../services/api"; // Adjust path if needed
import { ServerIcon } from "@heroicons/react/24/outline";

export default function GlobalNetworkTable() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Pagination & Filtering
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [sortBy, setSortBy] = useState("interface");
  const [sortDir, setSortDir] = useState("asc");

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchDraft), 500);
    return () => clearTimeout(t);
  }, [searchDraft]);

  const fetchNetwork = async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.get("/api/inventory/network", {
        page,
        size,
        search,
        sort_by: sortBy,
        sort_dir: sortDir,
      });
      setItems(resp.items || []);
      setTotal(resp.total || 0);
    } catch (err) {
      console.error(err);
      setError("Failed to load network interfaces.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNetwork();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, size, search, sortBy, sortDir]);

  const onSort = (col) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(col);
    setSortDir("asc");
  };

  const SortHead = ({ label, col }) => {
    const active = sortBy === col;
    const arrow = active ? (sortDir === "asc" ? "↑" : "↓") : "↕";
    return (
      <button
        type="button"
        onClick={() => onSort(col)}
        className="inline-flex items-center gap-1"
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
        <h3 className="text-lg font-semibold text-zinc-800 dark:text-zinc-200">
          Network Interfaces (Aggregated)
        </h3>
        <div className="w-full md:w-auto">
          <input
            type="text"
            placeholder="Search interface or IP..."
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

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm text-zinc-500 dark:text-zinc-400">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-700 dark:bg-zinc-900/50 dark:text-zinc-300">
              <tr>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Interface" col="interface" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="IP Address" col="ip_address" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="MAC Address" col="mac_address" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Family" col="family" />
                </th>
                <th className="px-6 py-3 font-semibold">
                  <SortHead label="Asset / Hostname" col="asset" />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan="5" className="p-8 text-center">
                    Loading...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan="5" className="p-8 text-center">
                    No interfaces found.
                  </td>
                </tr>
              ) : (
                items.map((item, idx) => (
                  <tr
                    key={idx}
                    className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
                  >
                    <td className="px-6 py-4 font-medium text-zinc-900 dark:text-zinc-100">
                      {item.interface}
                    </td>
                    <td className="px-6 py-4 font-mono">{item.ip_address}</td>
                    <td className="px-6 py-4 font-mono text-xs">
                      {item.mac_address || "-"}
                    </td>
                    <td className="px-6 py-4">{item.family}</td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <ServerIcon className="w-4 h-4 text-zinc-400" />
                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                          {item.asset?.hostname || item.asset?.id}
                        </span>
                      </div>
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
