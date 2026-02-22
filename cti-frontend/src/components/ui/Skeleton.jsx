import React from "react";

/**
 * Basic Skeleton
 * Usage: <Skeleton className="h-4 w-32" />
 */
export function Skeleton({ className = "", ...props }) {
  return (
    <div
      className={`animate-pulse rounded bg-gray-200/80 dark:bg-gray-700/60 ${className}`}
      {...props}
    />
  );
}

/**
 * Metric Card Skeleton
 * Mimics the layout of the KPI cards on Dashboard
 */
export function MetricCardSkeleton() {
  return (
    <div className="rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-800 p-5 flex flex-col items-center justify-center h-32 space-y-3">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-8 w-16" />
      <Skeleton className="h-3 w-12" />
    </div>
  );
}

/**
 * Chart Skeleton
 * Mimics a generic chart panel
 */
export function ChartSkeleton({ height = "h-48" }) {
  return (
    <div className="rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-800 p-5 w-full">
      <div className="mb-4 flex items-center justify-between">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-20 rounded-lg" />
      </div>
      <Skeleton className={`w-full ${height} rounded-lg`} />
    </div>
  );
}

/**
 * Table Skeleton
 * Mimics a data table
 */
export function TableSkeleton({ rows = 5 }) {
  return (
    <div className="rounded-xl border border-gray-200/80 dark:border-gray-800/80 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/50 px-6 py-3 flex gap-4">
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-4 w-1/4" />
      </div>
      {/* Rows */}
      <div className="divide-y divide-gray-100 dark:divide-gray-700/50">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="px-6 py-4 flex gap-4">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-1/4" />
            <Skeleton className="h-4 w-1/6" />
            <Skeleton className="h-4 w-1/4 ml-auto" />
          </div>
        ))}
      </div>
    </div>
  );
}
