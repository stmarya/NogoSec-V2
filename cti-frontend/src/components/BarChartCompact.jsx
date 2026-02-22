// =======================================================
// src/components/BarChartCompact.jsx (FULL FINAL VERSION)
// Reusable compact horizontal bar chart (Top-N list)
// =======================================================
import React, { useMemo } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
  LabelList,
} from "recharts";

// --- Category color palette (stable) + hash-to-color ---
const PALETTE = [
  "#06b6d4", // teal
  "#facc15", // yellow
  "#f97316", // orange
  "#fb7185", // rose
  "#a3a3a3", // gray
  "#3b82f6", // blue
  "#22c55e", // green
  "#8b5cf6", // violet
  "#f43f5e", // red
  "#eab308", // amber
];
function colorFor(label) {
  let h = 0;
  const s = String(label || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// --- Utility: clamp & measure Y-axis width based on name length ---
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
function calcYAxisWidth(rows, nameKey) {
  const longest =
    rows.reduce((m, r) => Math.max(m, String(r?.[nameKey] ?? "").length), 0) ||
    0;
  // ~7px per char + padding, clamped
  return clamp(Math.round(longest * 7 + 16), 80, 220);
}

// --- Custom Y-axis tick with ellipsis to avoid overlap ---
function YTick({ x, y, payload, maxChars = 26 }) {
  const raw = String(payload?.value ?? "");
  const val = raw.length > maxChars ? raw.slice(0, maxChars - 1) + "…" : raw;
  return (
    <text
      x={x}
      y={y}
      dy={4}
      textAnchor="end"
      fontSize={12}
      fill="currentColor"
      className="opacity-80"
    >
      {val}
    </text>
  );
}

/**
 * BarChartCompact
 * Props:
 * - data: Array<{ name, value }>
 * - max: number (Top-N)
 * - sort: "desc" | "asc" | "none"
 * - height: number (px)
 * - unit: string (e.g., "events")
 * - nameKey: string (default: "name")
 * - valueKey: string (default: "value")
 * - isDark: boolean
 * - loading: boolean
 * - onBarClick: (row) => void
 * - formatValue: (number) => string
 * - showGrid: boolean (default true)
 * - showValues: boolean (default true) → label angka di ujung bar
 */
export default function BarChartCompact({
  data = [],
  max = 10,
  sort = "desc",
  height = 220,
  unit = "",
  nameKey = "name",
  valueKey = "value",
  isDark = false,
  loading = false,
  onBarClick,
  formatValue = (v) =>
    typeof v === "number" ? v.toLocaleString() : String(v ?? ""),
  showGrid = true,
  showValues = true,
}) {
  // Normalize rows: { name, value } guaranteed, filter invalids
  const rows = useMemo(() => {
    const arr = Array.isArray(data) ? data : [];
    let tmp = arr
      .map((d) => ({
        [nameKey]: d?.[nameKey],
        [valueKey]: Number(d?.[valueKey] ?? 0),
      }))
      .filter((d) => d[nameKey] != null);

    if (sort === "desc") tmp.sort((a, b) => b[valueKey] - a[valueKey]);
    else if (sort === "asc") tmp.sort((a, b) => a[valueKey] - b[valueKey]);

    if (Number.isFinite(max) && max > 0) tmp = tmp.slice(0, max);
    return tmp;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, max, sort, nameKey, valueKey]);

  const yWidth = useMemo(() => calcYAxisWidth(rows, nameKey), [rows, nameKey]);

  if (loading) {
    // Simple skeleton (keeps layout)
    return (
      <div
        className="w-full rounded-xl overflow-hidden"
        style={{ height: `${height}px` }}
      >
        <div className="h-full w-full animate-pulse bg-gradient-to-r from-gray-100 via-gray-50 to-gray-100 dark:from-neutral-900 dark:via-neutral-800 dark:to-neutral-900" />
      </div>
    );
  }

  if (!rows.length) {
    return (
      <div
        className="w-full flex items-center justify-center text-sm opacity-60 rounded-xl border border-gray-200 dark:border-neutral-800"
        style={{ height: `${height}px` }}
      >
        No data
      </div>
    );
  }

  // Tooltip theme via CSS variables (fallback ke warna default)
  let gridStroke = isDark ? "#374151" : "#e5e7eb";
  let tBg = isDark ? "#1f2937" : "#ffffff";
  let tBorder = isDark ? "#374151" : "#e5e7eb";
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    try {
      const css = getComputedStyle(document.documentElement);
      gridStroke =
        (isDark
          ? css.getPropertyValue("--grid-stroke-dark")
          : css.getPropertyValue("--grid-stroke")
        )?.trim() || gridStroke;
      tBg =
        (isDark
          ? css.getPropertyValue("--tooltip-bg-dark")
          : css.getPropertyValue("--tooltip-bg")
        )?.trim() || tBg;
      tBorder =
        (isDark
          ? css.getPropertyValue("--tooltip-border-dark")
          : css.getPropertyValue("--tooltip-border")
        )?.trim() || tBorder;
    } catch {}
  }

  return (
    <div className="h-[220px]" style={{ height: `${height}px` }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ top: 8, right: 12, left: 8, bottom: 8 }}
        >
          {showGrid && (
            <CartesianGrid
              horizontal={true}
              vertical={false}
              strokeDasharray="3 3"
              stroke={gridStroke}
            />
          )}
          <XAxis
            type="number"
            tick={{ fontSize: 12 }}
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
            tickFormatter={(n) =>
              typeof n === "number" ? n.toLocaleString() : n
            }
          />
          <YAxis
            dataKey={nameKey}
            type="category"
            width={yWidth}
            axisLine={false}
            tickLine={false}
            tick={(props) => <YTick {...props} />}
          />
          <Tooltip
            formatter={(val) => `${formatValue(val)}${unit ? ` ${unit}` : ""}`}
            contentStyle={{
              backgroundColor: isDark ? "rgba(31, 41, 55, 0.95)" : "rgba(255, 255, 255, 0.95)",
              border: `1px solid ${tBorder}`,
              borderRadius: "8px",
              padding: "8px 12px",
              fontSize: "13px",
              color: isDark ? "#fff" : "#111827",
              boxShadow: isDark ? "0 4px 12px rgba(0,0,0,0.3)" : "0 4px 12px rgba(0,0,0,0.1)"
            }}
            cursor={{
              fill: isDark ? "rgba(55,65,81,.15)" : "rgba(229,231,235,.35)",
            }}
          />
          <Bar
            dataKey={valueKey}
            radius={[8, 8, 8, 8]}
            maxBarSize={26}
            isAnimationActive={true}
            animationDuration={800}
            animationEasing="ease-out"
            onClick={(data, idx) => {
              if (typeof onBarClick === "function") {
                onBarClick(rows[idx], idx);
              }
            }}
            cursor={onBarClick ? "pointer" : "default"}
          >
            {rows.map((entry, i) => (
              <Cell key={`cell-${i}`} fill={colorFor(entry?.[nameKey])} />
            ))}
            {showValues && (
              <LabelList
                dataKey={valueKey}
                position="right"
                formatter={(v) => `${formatValue(v)}${unit ? ` ${unit}` : ""}`}
                style={{ fontSize: 12, opacity: 0.9 }}
              />
            )}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
