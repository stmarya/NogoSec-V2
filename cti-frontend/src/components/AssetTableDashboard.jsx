import React, { useState, useEffect } from "react";
import { updateAsset, deleteAsset, getAssetById } from "../services/api";
import {
  checkProductEOL,
  getAllProducts,
  normalizeProduct,
} from "../services/eolService";
import api from "../services/api"; // Added explicit api import for suggestions
import SuggestionInput from "./common/SuggestionInput"; // Import reusable component
import { FaEye, FaPen, FaTrash } from "react-icons/fa6";

export default function AssetTable({ items, assets, setItems, onRefresh }) {
  const rows = items ?? assets ?? [];
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [eolStatus, setEolStatus] = useState({}); // { id: { isEol, eolDate, cycle } }

  // Suggestion logic (optional: pre-fetch known products for check)
  const [knownProducts, setKnownProducts] = useState(new Set());
  useEffect(() => {
    getAllProducts().then((list) => setKnownProducts(new Set(list)));
  }, []);

  const isProductKnown = (name) => {
    if (!name) return false;
    const slug = normalizeProduct(name); // Use shared normalization logic
    return knownProducts.has(slug);
  };

  // Check EOL for visible assets
  useEffect(() => {
    let active = true;
    (async () => {
      const newStatus = { ...eolStatus };
      let changed = false;

      for (const row of rows) {
        // 1. Prefer DB
        if (row.eol_status) {
          newStatus[row.id] = {
            isEol: row.eol_status === "EOL",
            eolDate: row.eol_date,
            checked: true,
            status: row.eol_status, // preserve exact string
            manual: row.eol_manual,
          };
          changed = true;
          continue;
        }

        // 2. Fallback to Client-side check (only if DB is empty)
        if (newStatus[row.id] || !row.vendor || !row.product || !row.version)
          continue;

        const result = await checkProductEOL(
          row.product || row.name,
          row.version,
        );
        if (!active) return;
        if (result) {
          newStatus[row.id] = result;
          changed = true;
        } else {
          newStatus[row.id] = { checked: true, isEol: false };
          changed = true;
        }
      }
      if (changed && active) setEolStatus(newStatus);
    })();
    return () => {
      active = false;
    };
  }, [rows]);

  // VIEW state
  const [viewing, setViewing] = useState(null);
  const [viewData, setViewData] = useState(null);
  const [viewLoading, setViewLoading] = useState(false);

  const openView = async (row) => {
    setViewing(row.id);
    setViewData(row);
    setViewLoading(true);
    try {
      const full = await getAssetById(row);
      setViewData({ ...row, ...full });
    } catch (e) {
      if (process.env.NODE_ENV !== "production") {
        console.debug("getAssetById failed:", e);
      }
    } finally {
      setViewLoading(false);
    }
  };
  const closeView = () => {
    setViewing(null);
    setViewData(null);
  };

  const startEdit = (row) => setEditing({ ...row });
  const cancelEdit = () => setEditing(null);

  const saveEdit = async () => {
    try {
      setBusyId(editing.id);

      const payload = {
        name: editing.name,
        vendor: editing.vendor,
        product: editing.product,
        version: editing.version || null,
        environment: editing.environment || "Prod",
        criticality: editing.criticality || "High",
        internet_facing: editing.internet_facing === true,
        owner: editing.owner || "",
        internet_facing: editing.internet_facing === true,
        owner: editing.owner || "",
        description: editing.description || "",
        // EOL Manual Override
        eol_status: editing.eol_status || null,
        eol_date: editing.eol_date || null,
        eol_manual: editing.eol_manual === true,
      };

      await updateAsset(editing, payload);

      if (onRefresh) onRefresh();
      else if (setItems)
        setItems((prev) =>
          prev.map((x) => (x.id === editing.id ? { ...x, ...editing } : x)),
        );
      setEditing(null);
    } catch (e) {
      alert(e?.message || "Failed to update asset");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (row) => {
    if (!window.confirm(`Hapus asset "${row.name}"?`)) return;
    try {
      setBusyId(row.id);
      await deleteAsset(row);
      if (onRefresh) onRefresh();
      else if (setItems)
        setItems((prev) => prev.filter((x) => x.id !== row.id));
    } catch (e) {
      alert(e?.message || "Failed to delete asset");
    } finally {
      setBusyId(null);
    }
  };

  // Fetchers for SuggestionInput
  const fetchVendors = async (q) => {
    try {
      const res = await api.suggest.vendors(q);
      return (res || []).map((v) =>
        typeof v === "string" ? { label: v, key: v } : v,
      );
    } catch {
      return [];
    }
  };
  const fetchProducts = async (q) => {
    if (!editing?.vendor) return [];
    try {
      const res = await api.suggest.products(editing.vendor, q);
      return (res || []).map((p) =>
        typeof p === "string"
          ? { label: p, key: p }
          : { label: p.label, key: p.key },
      );
    } catch {
      return [];
    }
  };

  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-left">
              <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Asset Details
              </th>
              <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Version
              </th>
              <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Support
              </th>
              <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                Risk Score
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
            {rows.map((row) => {
              const eolInfo = eolStatus[row.id];
              const isEol = eolInfo?.isEol;
              const isOld = row?.is_outdated ?? row?.isOutOfDate ?? false;
              const score = Number(row?.risk_score ?? row?.riskScore ?? 0);
              const riskColor =
                score >= 70
                  ? "bg-rose-500"
                  : score >= 40
                    ? "bg-amber-500"
                    : "bg-emerald-500";

              return (
                <tr
                  key={row.id}
                  className="group hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors duration-150"
                >
                  <td className="py-4 px-4">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {row.name}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {row.vendor || "Unknown"}
                      </span>
                      {row.product && (
                        <span className="text-xs text-slate-400">
                          • {row.product}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-4 px-4 text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                      {row.version ?? "unknown"}
                    </span>
                  </td>
                  <td className="py-4 px-4">
                    {/* Explicit EOL Column */}
                    {/* Explicit EOL Column */}
                    {(() => {
                      const status =
                        eolInfo?.status ||
                        (eolInfo?.isEol
                          ? "EOL"
                          : eolInfo?.checked
                            ? "Supported"
                            : "Unknown");
                      const date = eolInfo?.eolDate;
                      const isManual = eolInfo?.manual;

                      let badgeClass =
                        "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400";
                      let dotClass = "bg-slate-500";
                      let label = status;

                      if (status === "EOL") {
                        badgeClass =
                          "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300";
                        dotClass = "bg-red-600 animate-pulse";
                      } else if (status === "Supported") {
                        badgeClass =
                          "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300";
                        dotClass = "bg-emerald-600";
                      } else if (status === "Extended Support") {
                        badgeClass =
                          "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300";
                        dotClass = "bg-amber-600";
                      }

                      return (
                        <div
                          className="flex flex-col gap-0.5"
                          title={`${status} ${date ? `until ${date}` : ""}`}
                        >
                          <div
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-bold w-fit ${badgeClass}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${dotClass}`}
                            />
                            {label}
                            {isManual && (
                              <span
                                className="ml-1 text-[9px] opacity-75 border border-current rounded px-0.5"
                                title="Manual Override"
                              >
                                M
                              </span>
                            )}
                          </div>
                          {date && (
                            <span
                              className={`text-[10px] font-medium opacity-80 ${status === "EOL" ? "text-red-600 dark:text-red-400" : "text-slate-500"}`}
                            >
                              {date}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="py-4 px-4 w-48">
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${riskColor}`}
                          style={{ width: `${Math.min(score, 100)}%` }}
                        />
                      </div>
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200 w-6 text-right">
                        {score}
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* ===== VIEW MODAL (read-only) ===== */}
      {viewing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow p-6 w-full max-w-xl space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold">Asset Details</h3>
              <button onClick={closeView}>Close</button>
            </div>
            {!!viewData && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-gray-500 block">Name</span>
                    {viewData.name}
                  </div>
                  <div>
                    <span className="text-gray-500 block">Vendor</span>
                    {viewData.vendor}
                  </div>
                  <div>
                    <span className="text-gray-500 block">Product</span>
                    {viewData.product}
                  </div>
                  <div>
                    <span className="text-gray-500 block">Version</span>
                    {viewData.version}
                  </div>
                  <div>
                    <span className="text-gray-500 block">Env</span>
                    {viewData.environment}
                  </div>
                  <div>
                    <span className="text-gray-500 block">Criticality</span>
                    {viewData.criticality}
                  </div>
                </div>
                {Array.isArray(viewData?.affected_cves) &&
                  viewData.affected_cves.length > 0 && (
                    <div className="pt-2">
                      <div className="font-semibold mb-1">Related CVEs</div>
                      <ul className="list-disc pl-5 space-y-1 max-h-48 overflow-auto text-xs">
                        {viewData.affected_cves.map((c) => (
                          <li key={c.id || c.cve_id}>
                            <span className="font-mono">
                              {c.cve_id || c.id}
                            </span>{" "}
                            — {c.summary || c.description || ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== DETAILED EDIT MODAL WITH SUGGESTIONS ===== */}
      {editing && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 overflow-y-auto py-10">
          <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-xl p-6 w-full max-w-2xl space-y-5 relative">
            <div className="flex justify-between items-center border-b border-gray-100 dark:border-gray-800 pb-3">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                Edit Asset
              </h3>
              <button
                onClick={cancelEdit}
                className="text-gray-400 hover:text-gray-600"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Asset Name <span className="text-red-500">*</span>
                </label>
                <input
                  className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                  value={editing.name || ""}
                  onChange={(e) =>
                    setEditing((s) => ({ ...s, name: e.target.value }))
                  }
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  {/* Vendor Suggestion */}
                  <SuggestionInput
                    label={
                      <>
                        Vendor <span className="text-red-500">*</span>
                      </>
                    }
                    value={editing.vendor || ""}
                    onChange={(val) =>
                      setEditing((s) => ({ ...s, vendor: val, product: "" }))
                    } // Clear product on vendor change
                    fetcher={fetchVendors}
                    placeholder="e.g. Cisco"
                  />
                </div>
                <div>
                  {/* Product Suggestion */}
                  <SuggestionInput
                    label={
                      <>
                        Product <span className="text-red-500">*</span>
                      </>
                    }
                    value={editing.product || ""}
                    onChange={(val) =>
                      setEditing((s) => ({ ...s, product: val }))
                    }
                    fetcher={fetchProducts}
                    disabled={!editing.vendor}
                    placeholder="e.g. IOS"
                  />
                  {editing.product && (
                    <div className="text-xs mt-1.5">
                      {isProductKnown(editing.product) ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                          ✓ Recognized by EOL Database
                        </span>
                      ) : (
                        <span className="text-amber-500 font-medium flex items-center gap-1">
                          ⚠ Unknown to EOL Database (Check spelling)
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Version
                  </label>
                  <input
                    className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                    value={editing.version || ""}
                    onChange={(e) =>
                      setEditing((s) => ({ ...s, version: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Environment
                  </label>
                  <select
                    className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                    value={editing.environment || "Prod"}
                    onChange={(e) =>
                      setEditing((s) => ({ ...s, environment: e.target.value }))
                    }
                  >
                    <option value="Prod">Prod</option>
                    <option value="UAT">UAT</option>
                    <option value="Dev">Dev</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Criticality
                  </label>
                  <select
                    className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                    value={editing.criticality || "High"}
                    onChange={(e) =>
                      setEditing((s) => ({ ...s, criticality: e.target.value }))
                    }
                  >
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="edit-internet"
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                  checked={editing.internet_facing === true}
                  onChange={(e) =>
                    setEditing((s) => ({
                      ...s,
                      internet_facing: e.target.checked,
                    }))
                  }
                />
                <label
                  htmlFor="edit-internet"
                  className="text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Internet-facing
                </label>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Owner
                </label>
                <input
                  className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                  value={editing.owner || ""}
                  onChange={(e) =>
                    setEditing((s) => ({ ...s, owner: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Description
                </label>
                <textarea
                  className="w-full border rounded-xl px-3 py-2 outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                  rows={3}
                  value={editing.description || ""}
                  onChange={(e) =>
                    setEditing((s) => ({ ...s, description: e.target.value }))
                  }
                />
              </div>
            </div>

            {/* Manual EOL Override Section */}
            <div className="pt-4 border-t border-gray-100 dark:border-zinc-800">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-bold text-gray-900 dark:text-gray-100">
                  End-of-Life Override
                </h4>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="eol-manual"
                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                    checked={editing.eol_manual === true}
                    onChange={(e) =>
                      setEditing((s) => ({
                        ...s,
                        eol_manual: e.target.checked,
                      }))
                    }
                  />
                  <label
                    htmlFor="eol-manual"
                    className="text-xs font-medium text-gray-700 dark:text-gray-300"
                  >
                    Enable Manual Override
                  </label>
                </div>
              </div>

              {editing.eol_manual && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-gray-50 dark:bg-zinc-900/50 p-3 rounded-xl">
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Status
                    </label>
                    <select
                      className="w-full border rounded-lg px-2 py-1.5 text-sm outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                      value={editing.eol_status || ""}
                      onChange={(e) =>
                        setEditing((s) => ({
                          ...s,
                          eol_status: e.target.value,
                        }))
                      }
                    >
                      <option value="">-- Select Status --</option>
                      <option value="Supported">Supported</option>
                      <option value="EOL">EOL</option>
                      <option value="Extended Support">Extended Support</option>
                      <option value="Unknown">Unknown</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                      EOL Date (YYYY-MM-DD)
                    </label>
                    <input
                      type="date"
                      className="w-full border rounded-lg px-2 py-1.5 text-sm outline-none focus:ring-2 ring-blue-100 dark:bg-zinc-950 dark:border-zinc-800"
                      value={editing.eol_date || ""}
                      onChange={(e) =>
                        setEditing((s) => ({ ...s, eol_date: e.target.value }))
                      }
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-gray-100 dark:border-gray-800">
              <button
                className="px-4 py-2 rounded-xl border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:text-gray-300 dark:hover:bg-gray-800"
                onClick={cancelEdit}
              >
                Cancel
              </button>
              <button
                className="px-4 py-2 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-700 disabled:opacity-50"
                onClick={saveEdit}
                disabled={busyId === editing.id}
              >
                {busyId === editing.id ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
