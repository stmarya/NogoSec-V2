// src/pages/Reputation/sections/IpActivityPie.jsx
import React from "react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const COLORS = ["#2563eb", "#10b981", "#f59e42", "#ef4444", "#6b7280"];

export default function IpActivityPie({ activity }) {
  if (!activity) return null;
  const data = [
    { name: "Malicious", value: activity.malicious || 0 },
    { name: "Suspicious", value: activity.suspicious || 0 },
    { name: "Clean", value: activity.clean || 0 },
    { name: "Unknown", value: activity.unknown || 0 },
  ];

  return (
    <div className="mb-4">
      <div className="font-semibold mb-2 text-sm">IP Activity Distribution</div>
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
