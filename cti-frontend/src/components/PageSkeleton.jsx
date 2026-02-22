// src/components/PageSkeleton.jsx
import React from "react";

export default function PageSkeleton() {
  return (
    <div className="animate-pulse p-8">
      <div className="h-8 bg-gray-200 dark:bg-gray-800 rounded w-1/3 mb-6" />
      <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-2/3 mb-2" />
      <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-1/2 mb-2" />
      <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-3/4 mb-2" />
      <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-1/4" />
    </div>
  );
}
