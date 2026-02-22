// src/components/BarChartComponent.jsx
import React from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as ReTooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";

export default function BarChartComponent({ cveTrend }) {
  const total = cveTrend.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="w-full flex flex-col items-center justify-center">
      <h4 className="text-xl font-bold mb-4 text-blue-600 dark:text-blue-400 tracking-wide">
        CVE Trend Over Time
      </h4>
      {total === 0 ? (
        <p className="text-center text-gray-500">No trend data available.</p>
      ) : (
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={cveTrend}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="date" stroke="#a3a3a3" />
            <YAxis stroke="#a3a3a3" />
            <ReTooltip />
            <Bar
              dataKey="count"
              fill="#6366f1"
              barSize={30}
              radius={[8, 8, 0, 0]}
              isAnimationActive={true}
            />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
