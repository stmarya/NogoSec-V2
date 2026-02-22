// src/components/assets/CveTrendChart.jsx
// Final – Line chart CVE trend per severity, multi-color & auto height domain.

import React, { useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
} from "recharts";

const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];

const SEVERITY_COLORS = {
  CRITICAL: "#ef4444", // red-500
  HIGH: "#f97316", // orange-500
  MEDIUM: "#eab308", // yellow-500
  LOW: "#22c55e", // green-500
  UNKNOWN: "#6b7280", // gray-500
};

function normalizeTrendData(raw = []) {
  if (!Array.isArray(raw)) return [];

  const out = raw.map((row) => {
    const date = row.date || row.day || row.bucket || "";
    const obj = { date: date || "" };
    SEVERITY_ORDER.forEach((k) => {
      const v = row[k] ?? row[k.toLowerCase()] ?? 0;
      const n = Number(v);
      obj[k] = Number.isFinite(n) && n > 0 ? n : 0;
    });
    return obj;
  });

  // sort by date string (YYYY-MM-DD dari backend)
  out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return out;
}

function SeverityTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;

  const data = {};
  payload.forEach((p) => {
    if (p && p.dataKey) data[p.dataKey] = p.value;
  });

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
      <div className="mb-1 font-semibold text-slate-900 dark:text-slate-50">
        {label}
      </div>
      {SEVERITY_ORDER.map((sev) => {
        const v = data[sev] || 0;
        if (!v) return null;
        return (
          <div key={sev} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: SEVERITY_COLORS[sev] }}
              />
              <span className="text-slate-600 dark:text-slate-300">
                {sev.charAt(0) + sev.slice(1).toLowerCase()}
              </span>
            </span>
            <span className="font-semibold text-slate-900 dark:text-slate-50">
              {v}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function CveTrendChart({ data = [], title, subtitle }) {
  const series = useMemo(() => normalizeTrendData(data), [data]);

  const hasData =
    series.length > 0 &&
    series.some((row) => SEVERITY_ORDER.some((k) => Number(row[k] || 0) > 0));

  return (
    <div className="flex h-full flex-col">
      {(title || subtitle) && (
        <div className="mb-2 flex flex-col gap-1">
          {title && (
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-50">
              {title}
            </div>
          )}
          {subtitle && (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </div>
          )}
        </div>
      )}

      {!hasData ? (
        <div className="flex h-full items-center justify-center text-xs text-slate-400 dark:text-slate-500">
          Belum ada data tren CVE untuk periode & filter ini.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 11 }}
              tickMargin={8}
              minTickGap={16}
            />
            <YAxis
              tick={{ fontSize: 11 }}
              tickMargin={4}
              allowDecimals={false}
              domain={[0, (dataMax) => (dataMax ? dataMax * 1.2 : 5)]}
            />
            <RTooltip content={<SeverityTooltip />} />
            <Legend
              verticalAlign="bottom"
              height={24}
              wrapperStyle={{ fontSize: 11 }}
            />

            {SEVERITY_ORDER.map((sev) => (
              <Line
                key={sev}
                type="monotone"
                dataKey={sev}
                stroke={SEVERITY_COLORS[sev]}
                strokeWidth={2}
                dot={{ r: 2 }}
                activeDot={{ r: 4 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
