// src/components/LineChartBySeverity.jsx
import React, { useMemo, useState } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from "recharts";

// Matches DonutChart colors
const COLORS = {
  CRITICAL: "#e11d48", // Rose-600
  HIGH: "#f59e0b",     // Amber-500
  MEDIUM: "#f97316",   // Orange-500
  LOW: "#0ea5e9",      // Sky-500
  UNKNOWN: "#64748b",  // Slate-500
};

const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];

function normalizeSeries(data = []) {
  return (data || []).map((row) => ({
    date: row.date,
    CRITICAL: row.CRITICAL ?? row.critical ?? 0,
    HIGH: row.HIGH ?? row.high ?? 0,
    MEDIUM: row.MEDIUM ?? row.medium ?? 0,
    LOW: row.LOW ?? row.low ?? 0,
    UNKNOWN: row.UNKNOWN ?? row.unknown ?? 0,
  }));
}

// Legend klik-untuk-hide/show
function ClickableLegend({ payload = [], hidden = {}, toggle }) {
  return (
    <ul className="flex flex-wrap gap-3 justify-center text-xs mt-4">
      {payload.map((entry) => {
        const sev = entry.value; 
        const off = !!hidden[sev];
        return (
          <li
            key={sev}
            onClick={() => toggle(sev)}
            className={`flex items-center gap-1.5 cursor-pointer select-none px-2 py-1 rounded transition-all ${
              off ? "opacity-50 grayscale bg-gray-100" : "bg-white shadow-sm ring-1 ring-slate-200"
            } hover:opacity-100`}
            title={off ? "Show" : "Hide"}
          >
            <span
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: COLORS[sev] }}
            />
            <span className="uppercase font-semibold text-slate-600">{sev}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default function LineChartBySeverity({ data = [], isDark = false }) {
  const normalized = useMemo(() => normalizeSeries(data), [data]);
  const fewPoints = normalized.length <= 2;
  const [hidden, setHidden] = useState({});

  const toggle = (sev) =>
    setHidden((h) => ({
      ...h,
      [sev]: !h[sev],
    }));

  if (!normalized.length) {
    return (
      <div className="flex h-full items-center justify-center text-gray-400 text-sm">
        No trend data available.
      </div>
    );
  }

  return (
    <div className="h-full min-h-[220px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={normalized} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            vertical={false}
            stroke={isDark ? "#334155" : "#f1f5f9"}
          />
          <XAxis 
            dataKey="date" 
            stroke={isDark ? "#94a3b8" : "#94a3b8"} 
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            dy={10}
          />
          <YAxis
            stroke={isDark ? "#94a3b8" : "#94a3b8"}
            allowDecimals={false}
            tick={{ fontSize: 10 }}
            tickLine={false}
            axisLine={false}
            width={30}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: isDark ? "#1e293b" : "#ffffff",
              borderRadius: "8px",
              boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)",
              border: "none",
              fontSize: "12px",
            }}
            itemStyle={{ padding: 0 }}
            cursor={{ stroke: isDark ? "#475569" : "#cbd5e1", strokeWidth: 1, strokeDasharray: "4 4" }}
          />
          <Legend
            verticalAlign="bottom"
            align="center"
            content={(props) => (
              <ClickableLegend {...props} hidden={hidden} toggle={toggle} />
            )}
          />

          {SEVERITIES.map((sev) => {
            if (hidden[sev]) return null;
            return (
              <Line
                key={sev}
                type="monotone"
                dataKey={sev}
                stroke={COLORS[sev]}
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 5, strokeWidth: 0, fill: COLORS[sev] }}
                animationDuration={1000}
                connectNulls
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
