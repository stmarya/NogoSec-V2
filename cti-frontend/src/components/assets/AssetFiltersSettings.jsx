// src/components/AssetFiltersSettings.jsx
// Slide-over settings panel that holds all filters for Assets page only
// Pure React + Tailwind, no external deps

import React, { useEffect, useRef } from "react";

function Backdrop({ onClick }) {
  return (
    <div
      className="fixed inset-0 bg-black/40 backdrop-blur-[1px] z-40"
      onClick={onClick}
      aria-hidden="true"
    />
  );
}

export default function AssetFiltersSettings({
  open = false,
  onClose,
  filters,
  setFilters,
  onApply,
  onClear,
}) {
  const panelRef = useRef(null);

  // Close on ESC
  useEffect(() => {
    if (!open) return;
    const h = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  // Focus trap to panel
  useEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open]);

  const F = filters || {};
  const update = (k, v) => setFilters?.((prev) => ({ ...prev, [k]: v }));

  return (
    <>
      {open && <Backdrop onClick={onClose} />}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Asset settings"
        className={`fixed top-0 right-0 h-full w-full max-w-xl z-50 transform transition-transform duration-200 ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          className="h-full bg-white dark:bg-gray-900 shadow-xl flex flex-col"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b dark:border-gray-800">
            <div>
              <h2 className="text-lg font-semibold">Asset Settings</h2>
              <p className="text-xs opacity-70">
                Pencarian & filter untuk halaman Assets
              </p>
            </div>
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
              aria-label="Close settings"
            >
              Close
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-6">
            {/* Search */}
            <section>
              <label className="block text-xs font-medium opacity-70 mb-1">
                Keyword
              </label>
              <input
                type="text"
                value={F.q || ""}
                onChange={(e) => update("q", e.target.value)}
                placeholder="Cari nama / vendor / produk / owner..."
                className="w-full px-3 py-2 rounded-md border dark:border-gray-700 bg-white dark:bg-gray-950"
              />
              <p className="text-[11px] opacity-60 mt-1">
                Mendukung pencarian umum di beberapa kolom.
              </p>
            </section>

            {/* Dropdown grid */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Tipe
                </label>
                <select
                  value={F.type || ""}
                  onChange={(e) => update("type", e.target.value || undefined)}
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="server">Server</option>
                  <option value="app">App</option>
                  <option value="network">Network</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Vendor
                </label>
                <input
                  value={F.vendor || ""}
                  onChange={(e) =>
                    update("vendor", e.target.value || undefined)
                  }
                  placeholder="Vendor (e.g., Microsoft)"
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                />
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Status
                </label>
                <select
                  value={F.status || ""}
                  onChange={(e) =>
                    update("status", e.target.value || undefined)
                  }
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="active">Active</option>
                  <option value="retired">Retired</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Severity
                </label>
                <select
                  value={F.severity || ""}
                  onChange={(e) =>
                    update("severity", e.target.value || undefined)
                  }
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Environment
                </label>
                <select
                  value={F.env || ""}
                  onChange={(e) => update("env", e.target.value || undefined)}
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="prod">PROD</option>
                  <option value="uat">UAT</option>
                  <option value="dev">DEV</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  Exposure
                </label>
                <select
                  value={F.exposure || ""}
                  onChange={(e) =>
                    update("exposure", e.target.value || undefined)
                  }
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="internet">Internet-facing</option>
                  <option value="internal">Internal</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  KEV
                </label>
                <select
                  value={F.kev || ""}
                  onChange={(e) => update("kev", e.target.value || undefined)}
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="true">KEV only</option>
                  <option value="false">Exclude KEV</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium opacity-70 mb-1">
                  EOI
                </label>
                <select
                  value={F.eoi || ""}
                  onChange={(e) => update("eoi", e.target.value || undefined)}
                  className="w-full px-3 py-2 rounded-md bg-white dark:bg-gray-950 border dark:border-gray-700"
                >
                  <option value="">(semua)</option>
                  <option value="true">EOI only</option>
                  <option value="false">Exclude EOI</option>
                </select>
              </div>
            </section>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-2 p-4 border-t dark:border-gray-800">
            <button
              onClick={onClear}
              className="px-3 py-2 rounded-md border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              Clear Filters
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-3 py-2 rounded-md border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={onApply}
                className="px-3 py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
