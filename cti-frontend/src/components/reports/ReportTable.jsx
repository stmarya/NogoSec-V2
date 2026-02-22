// ==========================
// FILE: src/components/report/ReportTable.jsx
// ==========================
import React, { useState } from "react";
import Badge from "./Badge";
import { fmtDate } from "./api";
import ReportDetailDrawer from "./ReportDetailDrawer";

export default function ReportTable({ items, onDelete }) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);

  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-zinc-200/60 dark:border-zinc-800 p-4 md:p-5 mt-6">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base md:text-lg font-semibold">Daftar Report</h3>
      </div>
      {items?.length ? (
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead>
              <tr>
                <th>Time</th>
                <th>Client</th>
                <th>Category</th>
                <th>Severity</th>
                <th>Action</th>
                <th>Reputation</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="hover">
                  <td className="whitespace-nowrap">
                    {r.reported_at ? fmtDate(r.reported_at) : ""}
                  </td>
                  <td>{r.client}</td>
                  <td>
                    <Badge tone="violet">
                      {(r.category || "other").toUpperCase()}
                    </Badge>
                  </td>
                  <td>
                    <Badge
                      tone={
                        r.severity === "critical"
                          ? "red"
                          : r.severity === "high"
                          ? "orange"
                          : r.severity === "medium"
                          ? "violet"
                          : "green"
                      }
                    >
                      {(r.severity || "-").toUpperCase()}
                    </Badge>
                  </td>
                  <td>{(r.action || "-").toUpperCase()}</td>
                  <td>{r.rep_status}</td>
                  <td className="text-right">
                    <div className="flex items-center gap-2 justify-end">
                      <button
                        className="btn btn-xs"
                        onClick={() => {
                          setSelected(r);
                          setOpen(true);
                        }}
                      >
                        View
                      </button>
                      <button
                        className="btn btn-xs btn-error"
                        onClick={() => onDelete(r.id)}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="text-sm opacity-70">Belum ada data.</div>
      )}
      <ReportDetailDrawer
        open={open}
        onClose={() => setOpen(false)}
        item={selected}
      />
    </div>
  );
}
