// src/components/MetricCard.jsx
import React from "react";

export default function MetricCard({ title, value, change, icon, tooltip }) {
  const isPositive = String(change).startsWith("+");
  
  return (
    <div className="w-full flex flex-col justify-between h-full" title={tooltip}>
      <div className="flex justify-between items-start mb-2">
        <span className="text-sm font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider">
          {title}
        </span>
        {icon && (
          <div className="p-2 rounded-lg bg-gray-50 dark:bg-gray-700/50 border border-gray-100 dark:border-gray-700">
            {icon}
          </div>
        )}
      </div>
      
      <div className="flex items-end justify-between mt-auto">
        <div className="text-3xl font-bold text-gray-900 dark:text-white tracking-tight">
          {value}
        </div>
        <span
          className={`text-xs font-semibold px-2 py-0.5 rounded-full mb-1 ${
            isPositive
              ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
              : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
          }`}
        >
          {change}
        </span>
      </div>
    </div>
  );
}
