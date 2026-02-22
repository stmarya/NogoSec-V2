import React, { useState } from "react";

/**
 * ReportFilterSidebar - Advanced filtering component for Reports page
 * Provides comprehensive filtering options with persist-to-session support
 */
export default function ReportFilterSidebar({ filters, onChange, onApply, onClear }) {
  const [open, setOpen] = useState(false);

  const handleChange = (key, value) => {
    onChange({ ...filters, [key]: value });
  };

  const handleToggleCategory = (cat) => {
    const current = filters.categories || [];
    const updated = current.includes(cat)
      ? current.filter((c) => c !== cat)
      : [...current, cat];
    handleChange("categories", updated);
  };

  const handleApply = () => {
    onApply();
    setOpen(false);
  };

  const handleClearAll = () => {
    onClear();
    setOpen(false);
  };

  return (
    <>
      {/* Toggle Button */}
      <button
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
        aria-label="Toggle filters"
      >
        <svg
          className="w-5 h-5"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
          />
        </svg>
        Filters
        {(filters.categories?.length > 0 ||
          filters.severity ||
          filters.action ||
          filters.status ||
          filters.provider ||
          filters.client) && (
          <span className="ml-1 px-2 py-0.5 bg-white/20 rounded-full text-xs">
            Active
          </span>
        )}
      </button>

      {/* Sidebar Overlay */}
      {open && (
        <div
          className="fixed inset-0 bg-black/40 z-40"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Sidebar Panel */}
      <div
        className={`fixed top-0 right-0 h-full w-80 bg-white dark:bg-neutral-900 shadow-2xl z-50 transform transition-transform duration-300 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Header */}
          <div className="flex items-center justify-between p-4 border-b dark:border-neutral-700">
            <h3 className="text-lg font-semibold">Filter Reports</h3>
            <button
              onClick={() => setOpen(false)}
              className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded"
            >
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                <path
                  fillRule="evenodd"
                  d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                  clipRule="evenodd"
                />
              </svg>
            </button>
          </div>

          {/* Filter Form */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Search Query */}
            <div>
              <label className="block text-sm font-medium mb-1">Search</label>
              <input
                type="text"
                placeholder="IP, URL, ticket code..."
                value={filters.q || ""}
                onChange={(e) => handleChange("q", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Client Filter */}
            <div>
              <label className="block text-sm font-medium mb-1">Client</label>
              <input
                type="text"
                placeholder="Client name..."
                value={filters.client || ""}
                onChange={(e) => handleChange("client", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* Category Multi-Select */}
            <div>
              <label className="block text-sm font-medium mb-2">Category</label>
              <div className="space-y-2">
                {["web_attack", "malware", "malicious_url", "remoting", "other"].map(
                  (cat) => (
                    <label key={cat} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={(filters.categories || []).includes(cat)}
                        onChange={() => handleToggleCategory(cat)}
                        className="rounded border-neutral-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-sm capitalize">
                        {cat.replace("_", " ")}
                      </span>
                    </label>
                  )
                )}
              </div>
            </div>

            {/* Severity Filter */}
            <div>
              <label className="block text-sm font-medium mb-1">Severity</label>
              <select
                value={filters.severity || ""}
                onChange={(e) => handleChange("severity", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              >
                <option value="">All</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="unknown">Unknown</option>
              </select>
            </div>

            {/* Action Filter */}
            <div>
              <label className="block text-sm font-medium mb-1">Action</label>
              <select
                value={filters.action || ""}
                onChange={(e) => handleChange("action", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              >
                <option value="">All</option>
                <option value="blocked">Blocked</option>
                <option value="allowed">Allowed</option>
                <option value="quarantined">Quarantined</option>
                <option value="notified">Notified</option>
                <option value="other">Other</option>
              </select>
            </div>

            {/* Status Filter */}
            <div>
              <label className="block text-sm font-medium mb-1">Status</label>
              <select
                value={filters.status || ""}
                onChange={(e) => handleChange("status", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              >
                <option value="">All</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
                <option value="in_progress">In Progress</option>
              </select>
            </div>

            {/* Provider Filter */}
            <div>
              <label className="block text-sm font-medium mb-1">Provider</label>
              <input
                type="text"
                placeholder="Provider name..."
                value={filters.provider || ""}
                onChange={(e) => handleChange("provider", e.target.value)}
                className="w-full px-3 py-2 border dark:border-neutral-700 rounded-lg bg-white dark:bg-neutral-800 focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="p-4 border-t dark:border-neutral-700 space-y-2">
            <button
              onClick={handleApply}
              className="w-full px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors"
            >
              Apply Filters
            </button>
            <button
              onClick={handleClearAll}
              className="w-full px-4 py-2 border dark:border-neutral-600 hover:bg-neutral-50 dark:hover:bg-neutral-800 rounded-lg font-medium transition-colors"
            >
              Clear All
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
