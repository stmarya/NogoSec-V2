// ==========================
// FILE: src/components/report/ReportKPI.jsx
// ==========================
import React from "react";

function Stat({ label, value, sub }) {
  return (
    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800">
      <div className="text-xs uppercase tracking-wide opacity-70">{label}</div>
      <div className="text-2xl font-bold leading-tight">{value}</div>
      {sub ? <div className="text-xs opacity-70 mt-1">{sub}</div> : null}
    </div>
  );
}

function Card({ title, children }) {
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-zinc-200/60 dark:border-zinc-800 p-4 md:p-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base md:text-lg font-semibold">{title}</h3>
      </div>
      {children}
    </div>
  );
}

export default function ReportKPI({ total }) {
  return (
    <div className="grid lg:grid-cols-3 gap-6 mt-6">
      <Card title="KPI">
        <div className="grid grid-cols-2 gap-3">
          <Stat label="Total Report" value={total ?? 0} />
        </div>
      </Card>
    </div>
  );
}
