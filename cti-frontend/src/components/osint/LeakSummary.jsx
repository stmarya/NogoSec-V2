// File: src/components/osint/LeakSummary.jsx
// Description: Metric summary cards wrapper using existing MetricCard

import React from "react";
import MetricCard from "../MetricCard";

export default function LeakSummary({ stats }) {
  const data = stats || {
    total: 0,
    newThisWeek: 0,
    exposedAccounts: 0,
    highSeverity: 0,
    sources: 0,
  };
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
      <MetricCard title="Total Leaks" value={data.total} trend={data.trend} />
      <MetricCard title="New This Week" value={data.newThisWeek} />
      <MetricCard title="Exposed Accounts" value={data.exposedAccounts} />
      <MetricCard title="High Severity" value={data.highSeverity} />
      <MetricCard title="Sources Coverage" value={data.sources} />
    </div>
  );
}
