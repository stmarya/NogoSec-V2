// =================================================
// src/components/reports/ChartsSection.jsx (FINAL)
// Clean, props-based version — no embedded samples/duplicates
// =================================================
import React, { useMemo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
];

export default function ChartsSection({
  trend = [],
  severityDist = [],
  actionsDist = [],
  loading,
}) {
  // Determine which series exist in trend data.
  const seriesKeys = useMemo(() => {
    if (!Array.isArray(trend) || trend.length === 0) return [];
    const known = [
      "CRITICAL",
      "HIGH",
      "MEDIUM",
      "LOW",
      "INFO",
      "Total",
      "total",
    ]; // include common keys
    const allKeys = new Set();
    trend.forEach((d) => Object.keys(d || {}).forEach((k) => allKeys.add(k)));
    // Drop non-series keys
    allKeys.delete("date");
    // Put known in fixed order then append unknowns
    const orderedKnown = known.filter((k) => allKeys.has(k));
    const unknowns = [...allKeys].filter((k) => !known.includes(k));
    return [...orderedKnown, ...unknowns];
  }, [trend]);

  return (
    <div className="grid md:grid-cols-3 gap-4">
      {/* Trend line chart */}
      <div className="md:col-span-2 card">
        <div className="card-header">Trend</div>
        <div className="card-body h-[280px]">
          {(!trend || trend.length === 0) && !loading ? (
            <div className="h-full w-full flex items-center justify-center text-sm opacity-60">
              No data
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trend}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                {seriesKeys.map((key, idx) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    stroke={COLORS[idx % COLORS.length]}
                    dot={false}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Pie charts */}
      <div className="grid gap-4">
        <div className="card">
          <div className="card-header">Severity Distribution</div>
          <div className="card-body h-[140px]">
            {(!severityDist || severityDist.length === 0) && !loading ? (
              <div className="h-full w-full flex items-center justify-center text-sm opacity-60">
                No data
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={severityDist}
                    dataKey="value"
                    nameKey="name"
                    outerRadius={55}
                    label
                  >
                    {severityDist.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
        <div className="card">
          <div className="card-header">Action Distribution</div>
          <div className="card-body h-[140px]">
            {(!actionsDist || actionsDist.length === 0) && !loading ? (
              <div className="h-full w-full flex items-center justify-center text-sm opacity-60">
                No data
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={actionsDist}
                    dataKey="value"
                    nameKey="name"
                    outerRadius={55}
                    label
                  >
                    {actionsDist.map((_, idx) => (
                      <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
