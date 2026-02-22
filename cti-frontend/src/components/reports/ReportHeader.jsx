// ==========================
// FILE: src/components/report/ReportHeader.jsx
// ==========================
import React from "react";

export default function ReportHeader({
  start,
  end,
  onRefresh,
  onExportJSON,
  onExportCSV,
  onPrint,
}) {
  return (
    <div className="flex items-center justify-between mb-5">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
          Report
        </h1>
        <p className="text-sm opacity-70">
          Input laporan, pantau tren, dan kelola tiket.
        </p>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={onRefresh} className="btn btn-sm">
          Refresh
        </button>
        <button onClick={onExportJSON} className="btn btn-sm">
          Export JSON
        </button>
        <button onClick={onExportCSV} className="btn btn-sm">
          Export CSV
        </button>
        <button onClick={onPrint} className="btn btn-sm btn-outline">
          Print / PDF
        </button>
      </div>
    </div>
  );
}
