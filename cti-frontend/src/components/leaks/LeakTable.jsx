// src/components/leaks/LeakTable.jsx
import React from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
} from "@heroicons/react/24/outline";

const sevColor = (s = "") => {
  const v = s.toLowerCase();
  if (v === "critical") return "bg-red-600/15 text-red-600 border-red-600/30";
  if (v === "high")
    return "bg-orange-500/15 text-orange-500 border-orange-500/30";
  if (v === "medium")
    return "bg-amber-500/15 text-amber-500 border-amber-500/30";
  if (v === "low")
    return "bg-emerald-500/15 text-emerald-500 border-emerald-500/30";
  return "bg-slate-500/15 text-slate-500 border-slate-500/30";
};

export default function LeakTable({
  items = [],
  page,
  size,
  total,
  onPageChange,
  onView,
}) {
  const lastPage = Math.max(1, Math.ceil((total || 0) / (size || 20)));

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden bg-white dark:bg-gray-900">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300">
          <tr>
            <th className="text-left px-4 py-3 w-[200px]">Breach</th>
            <th className="text-left px-4 py-3">Identity</th>
            <th className="text-left px-4 py-3">Data Types</th>
            <th className="text-left px-4 py-3">Pwd</th>
            <th className="text-left px-4 py-3">Conf.</th>
            <th className="text-left px-4 py-3">Severity</th>
            <th className="text-left px-4 py-3">Status</th>
            <th className="text-left px-4 py-3 w-20">Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 && (
            <tr>
              <td className="px-4 py-10 text-center text-gray-500" colSpan={8}>
                No data
              </td>
            </tr>
          )}
          {items.map((it) => {
            const idObj = (it.identities && it.identities[0]) || {};
            const identity =
              it.identity_plain || idObj.plain || idObj.masked || "-";
            const dt = (it.data_types || []).join(", ");
            return (
              <tr
                key={it.id}
                className="border-t border-gray-100 dark:border-gray-800"
              >
                <td className="px-4 py-3">
                  <div className="font-medium">{it.breach_title}</div>
                  <div className="text-xs opacity-70">{it.source}</div>
                </td>
                <td className="px-4 py-3">{identity}</td>
                <td className="px-4 py-3">{dt || "-"}</td>
                <td className="px-4 py-3">{it.password_exposure || "-"}</td>
                <td className="px-4 py-3">{(it.confidence ?? 0) + "%"}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs ${sevColor(
                      it.severity
                    )}`}
                  >
                    {it.severity || "-"}
                  </span>
                </td>
                <td className="px-4 py-3 capitalize">{it.status || "-"}</td>
                <td className="px-4 py-3">
                  <button
                    onClick={() => onView?.(it)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
                    title="View"
                  >
                    <EyeIcon className="w-4 h-4" />
                    View
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* pagination */}
      <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 dark:border-gray-800 text-sm">
        <div>
          Page <b>{page}</b> / {lastPage} • Total {total || 0}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onPageChange(Math.max(1, page - 1))}
            disabled={page <= 1}
            className="w-8 h-8 inline-flex items-center justify-center rounded border border-gray-300 dark:border-gray-700 disabled:opacity-40"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>
          <button
            onClick={() => onPageChange(Math.min(lastPage, page + 1))}
            disabled={page >= lastPage}
            className="w-8 h-8 inline-flex items-center justify-center rounded border border-gray-300 dark:border-gray-700 disabled:opacity-40"
          >
            <ChevronRightIcon className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
