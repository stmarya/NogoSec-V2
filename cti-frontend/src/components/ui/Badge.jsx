
import React from 'react';

const COLORS = {
  neutral: "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200",
  primary: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-200",
  success: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200",
  danger: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200",
  info: "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200",
  // specific severities
  critical: "bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-200",
  high: "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-200",
  medium: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200",
  low: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200",
};

export default function Badge({ children, intent = "neutral", className = "" }) {
  const colorClass = COLORS[intent] || COLORS.neutral;
  return (
    <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-semibold ${colorClass} ${className}`}>
      {children}
    </span>
  );
}
