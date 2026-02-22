import React, { useMemo } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

export const SEVERITY_COLORS = {
  CRITICAL: "#06b6d4", // cyan
  HIGH: "#f4c20d", // yellow
  MEDIUM: "#f97316", // orange
  LOW: "#f43f5e", // pink
  UNKNOWN: "#9ca3af", // gray
};

export default function OsintBarChart({
  data = [],
  height = 320,
  showLegend = false,
  withCard = true,
  title,
  ensureBaseline = true,
}) {
  // Jika hanya 1 titik → tambahkan baseline nol sehari sebelumnya
  const series = useMemo(() => {
    if (!ensureBaseline || data.length !== 1) return data;
    const d0 = new Date(data[0].date);
    const prev = new Date(d0);
    prev.setDate(prev.getDate() - 1);
    const zeros = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };
    return [{ date: prev.toISOString().slice(0, 10), ...zeros }, data[0]];
  }, [data, ensureBaseline]);

  const maxY = useMemo(() => {
    let m = 0;
    series.forEach((d) => {
      m = Math.max(
        m,
        d.CRITICAL || 0,
        d.HIGH || 0,
        d.MEDIUM || 0,
        d.LOW || 0,
        d.UNKNOWN || 0
      );
    });
    return Math.ceil(m * 1.2);
  }, [series]);

  const fmtDate = (raw) =>
    raw ? new Date(raw).toISOString().slice(0, 10) : "";

  const Chart = (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer>
        <LineChart
          data={series}
          margin={{ top: 10, right: 24, left: 8, bottom: 8 }}
        >
          <CartesianGrid strokeDasharray="4 4" />
          <XAxis dataKey="date" tickFormatter={fmtDate} minTickGap={24} />
          <YAxis domain={[0, maxY]} allowDecimals={false} />
          <Tooltip labelFormatter={(v) => `Date: ${fmtDate(v)}`} />
          {showLegend && (
            <Legend verticalAlign="bottom" wrapperStyle={{ fontSize: 12 }} />
          )}
          {/* render dot kalau titik sedikit */}
          <Line
            type="monotone"
            dataKey="CRITICAL"
            stroke={SEVERITY_COLORS.CRITICAL}
            dot={series.length <= 2}
            strokeWidth={2.25}
          />
          <Line
            type="monotone"
            dataKey="HIGH"
            stroke={SEVERITY_COLORS.HIGH}
            dot={series.length <= 2}
            strokeWidth={2.25}
          />
          <Line
            type="monotone"
            dataKey="MEDIUM"
            stroke={SEVERITY_COLORS.MEDIUM}
            dot={series.length <= 2}
            strokeWidth={2.25}
          />
          <Line
            type="monotone"
            dataKey="LOW"
            stroke={SEVERITY_COLORS.LOW}
            dot={series.length <= 2}
            strokeWidth={2.25}
          />
          <Line
            type="monotone"
            dataKey="UNKNOWN"
            stroke={SEVERITY_COLORS.UNKNOWN}
            dot={series.length <= 2}
            strokeWidth={2.25}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );

  if (!withCard) return Chart;
  return (
    <div className="rounded-2xl border bg-white dark:bg-slate-900 p-3">
      {title && <div className="font-semibold px-1 pb-2">{title}</div>}
      {Chart}
    </div>
  );
}
