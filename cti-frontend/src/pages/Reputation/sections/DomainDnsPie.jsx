// src/pages/Reputation/sections/DomainDnsPie.jsx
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

export default function DomainDnsPie({ dnsRecords }) {
  if (!dnsRecords) return null;
  const data = Object.entries(dnsRecords).map(([type, values]) => ({
    name: type,
    value: Array.isArray(values) ? values.length : 1,
  }));

  return (
    <div className="mb-4">
      <div className="font-semibold mb-2 text-sm">DNS Record Distribution</div>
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
