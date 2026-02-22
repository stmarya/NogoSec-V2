// src/pages/Reputation/sections/HashDetectionPie.jsx
import React from "react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const COLORS = ["#ef4444", "#f59e42", "#10b981", "#6b7280"];

export default function HashDetectionPie({ detectionStats }) {
  if (!detectionStats) return null;
  const data = [
    { name: "Malicious", value: detectionStats.malicious || 0 },
    { name: "Suspicious", value: detectionStats.suspicious || 0 },
    { name: "Clean", value: detectionStats.clean || 0 },
    { name: "Unknown", value: detectionStats.unknown || 0 },
  ];

  return (
    <div className="mb-4">
      <div className="font-semibold mb-2 text-sm">Detection Ratio</div>
      <ResponsiveContainer width="100%" height={180}>
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            innerRadius={40}
            outerRadius={70}
            fill="#8884d8"
            paddingAngle={2}
            dataKey="value"
            label={({ name, percent }) =>
              `${name}: ${(percent * 100).toFixed(0)}%`
            }
          >
            {data.map((entry, index) => (
              <Cell
                key={`cell-${index}`}
                fill={COLORS[index % COLORS.length]}
              />
            ))}
          </Pie>
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
