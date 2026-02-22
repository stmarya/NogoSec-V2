// src/components/LineChartComponent.jsx
import React from "react";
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

export default function LineChartComponent({ cveTrend }) {
  const totalNew = cveTrend.reduce((sum, d) => sum + (d.new || 0), 0);
  const totalResolved = cveTrend.reduce((sum, d) => sum + (d.resolved || 0), 0);

  return (
    <div className="rounded-2xl shadow-lg border border-blue-100 dark:border-blue-900 bg-gradient-to-br from-[#1a1c2c] to-[#331a41] text-white p-6 md:p-8 w-full transition-all duration-300 hover:shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h4 className="text-lg md:text-xl font-semibold text-white">
            Open and resolved exposures overtime
          </h4>
          <div className="flex gap-6 mt-1 text-sm">
            <span className="text-pink-400 font-medium">
              Resolved {totalResolved}
            </span>
            <span className="text-purple-400 font-medium">New {totalNew}</span>
          </div>
        </div>
        <div className="flex gap-2 text-xs font-medium">
          <button className="px-2 py-1 rounded bg-white/10 hover:bg-white/20">
            1D
          </button>
          <button className="px-2 py-1 rounded bg-white/10 hover:bg-white/20">
            1W
          </button>
          <button className="px-2 py-1 rounded bg-white/10 hover:bg-white/20">
            1M
          </button>
          <button className="px-2 py-1 rounded bg-white/10 hover:bg-white/20">
            1Y
          </button>
        </div>
      </div>

      {/* Line Chart */}
      {cveTrend.length === 0 ? (
        <p className="text-center text-gray-300">No trend data available.</p>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={cveTrend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff20" />
            <XAxis dataKey="date" stroke="#ccc" />
            <YAxis stroke="#ccc" />
            <Tooltip
              contentStyle={{
                backgroundColor: "#2a2a40",
                borderRadius: 8,
                border: "none",
              }}
              labelStyle={{ color: "#fff" }}
              itemStyle={{ color: "#fff" }}
            />
            <Legend />
            <Line
              type="monotone"
              dataKey="resolved"
              stroke="#f472b6"
              strokeWidth={2}
              dot={false}
              name="Resolved"
            />
            <Line
              type="monotone"
              dataKey="new"
              stroke="#a78bfa"
              strokeWidth={2}
              dot={false}
              name="New"
            />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
