// =======================================================
// src/components/LineChartByCategory.jsx (FULL FINAL VERSION)
// Responsive, controllable height + nicer axes
// =======================================================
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

// Palet warna stabil
const PALETTE = [
  "#06b6d4",
  "#facc15",
  "#f97316",
  "#fb7185",
  "#a3a3a3",
  "#3b82f6",
  "#22c55e",
  "#8b5cf6",
  "#f43f5e",
  "#eab308",
];
const colorFor = (label) => {
  let h = 0,
    s = String(label || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
};

// --- Normalisasi dataset ---
function normalizeSeries(data = []) {
  const rows = Array.isArray(data)
    ? data
    : Array.isArray(data?.data)
    ? data.data
    : [];
  if (!rows.length) return { keys: [], rows: [] };

  const NON_SERIES = new Set(["date", "total", "category", "count"]);
  const hasPivot = rows.some((r) =>
    Object.keys(r || {}).some((k) => !NON_SERIES.has(String(k).toLowerCase()))
  );
  if (hasPivot) {
    const keys = Array.from(
      new Set(
        rows.flatMap((r) =>
          Object.keys(r || {}).filter((k) => !NON_SERIES.has(k.toLowerCase()))
        )
      )
    ).sort((a, b) => a.localeCompare(b));
    const clean = rows.map((r) => {
      const obj = { date: r.date };
      keys.forEach((k) => (obj[k] = Number(r[k] ?? 0)));
      return obj;
    });
    return { keys, rows: clean };
  }

  if ("category" in rows[0]) {
    const byDate = new Map();
    for (const r of rows) {
      const d = r.date;
      const cat = String(r.category || "").trim();
      const val = Number(r.value ?? r.count ?? 0) || 0;
      if (!d || !cat) continue;
      if (!byDate.has(d)) byDate.set(d, { date: d });
      const obj = byDate.get(d);
      obj[cat] = (obj[cat] || 0) + val;
    }
    const pivoted = Array.from(byDate.values()).sort((a, b) =>
      String(a.date).localeCompare(String(b.date))
    );
    const keys = Array.from(
      new Set(
        pivoted.flatMap((r) =>
          Object.keys(r).filter(
            (k) =>
              !["date", "total", "category", "count"].includes(k.toLowerCase())
          )
        )
      )
    ).sort((a, b) => a.localeCompare(b));
    const clean = pivoted.map((r) => {
      const obj = { date: r.date };
      keys.forEach((k) => (obj[k] = Number(r[k] ?? 0)));
      return obj;
    });
    return { keys, rows: clean };
  }

  const only = rows.map((r) => ({ date: r.date, COUNT: Number(r.count ?? 0) }));
  return { keys: ["COUNT"], rows: only };
}

function ClickableLegend({ payload, hidden = {}, toggle }) {
  const items = Array.isArray(payload) ? payload : [];
  return (
    <ul className="flex flex-wrap gap-4 text-xs md:text-sm mt-2">
      {items.map((entry) => {
        const name = entry.value;
        const off = !!hidden[name];
        return (
          <li
            key={name}
            onClick={() => toggle(name)}
            className={`flex items-center gap-2 cursor-pointer select-none ${
              off ? "opacity-45 line-through" : "opacity-90"
            } hover:opacity-100`}
            title={off ? "Show" : "Hide"}
          >
            <span
              className="inline-block w-3 h-3 rounded-full"
              style={{ backgroundColor: colorFor(name) }}
            />
            <span className="uppercase">{name}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default function LineChartByCategory({
  data = [],
  isDark = false,
  height = "clamp(230px, 34vh, 360px)",
}) {
  const { keys, rows } = useMemo(() => normalizeSeries(data), [data]);
  const fewPoints = rows.length <= 2;
  const [hidden, setHidden] = useState({});
  const toggle = (name) => setHidden((h) => ({ ...h, [name]: !h[name] }));

  if (!rows.length || keys.length === 0) {
    return (
      <p className="text-center text-gray-500">No trend data available.</p>
    );
  }

  const shouldAnimate = rows.length > 1;
  const hStyle =
    typeof height === "number" ? { height: `${height}px` } : { height };

  const formatDate = (d) => {
    if (!d) return d;
    const dd = new Date(d);
    if (Number.isNaN(+dd)) return d;
    return dd.toLocaleDateString(undefined, {
      month: "short",
      day: "2-digit",
    });
  };

  return (
    <div style={hStyle}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={rows}
          margin={{ top: 8, right: 8, left: 0, bottom: 8 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={isDark ? "#374151" : "#e5e7eb"}
          />
          <XAxis
            dataKey="date"
            stroke={isDark ? "#d1d5db" : "#374151"}
            tickFormatter={formatDate}
            minTickGap={18}
          />
          <YAxis
            stroke={isDark ? "#d1d5db" : "#374151"}
            allowDecimals={false}
            width={36}
            domain={[0, "dataMax + 1"]}
          />
          <Tooltip
            formatter={(val) =>
              typeof val === "number" ? val.toLocaleString() : val
            }
            labelFormatter={(l) => `Date: ${l}`}
            contentStyle={{
              backgroundColor: isDark ? "#1f2937" : "#ffffff",
              borderRadius: 8,
              color: isDark ? "#fff" : "#111827",
              border: `1px solid ${isDark ? "#374151" : "#e5e7eb"}`,
            }}
            labelStyle={{ color: isDark ? "#fff" : "#111827" }}
            itemStyle={{ color: isDark ? "#fff" : "#111827" }}
            cursor={{ stroke: isDark ? "#6b7280" : "#9ca3af", strokeWidth: 1 }}
          />
          <Legend
            verticalAlign="bottom"
            align="center"
            content={(p) => (
              <ClickableLegend {...p} hidden={hidden} toggle={toggle} />
            )}
          />

          {keys.map((name) => {
            if (hidden[name]) return null;
            return (
              <Line
                key={name}
                type="monotone"
                dataKey={name}
                stroke={colorFor(name)}
                strokeWidth={2}
                dot={fewPoints ? { r: 4 } : false}
                activeDot={{ r: 6 }}
                isAnimationActive={shouldAnimate}
                animationDuration={700}
                animationEasing="ease-out"
                connectNulls
              />
            );
          })}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
