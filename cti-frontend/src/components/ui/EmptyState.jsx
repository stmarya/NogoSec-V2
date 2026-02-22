import React from "react";
import { ArchiveBoxXMarkIcon } from "@heroicons/react/24/outline";

export default function EmptyState({
  title = "No data found",
  description = "We couldn't find anything matching your criteria.",
  icon: Icon = ArchiveBoxXMarkIcon,
  action,
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="rounded-full bg-gray-100 dark:bg-gray-800 p-4 mb-4">
        <Icon className="h-8 w-8 text-gray-500 dark:text-gray-400" />
      </div>
      <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
        {title}
      </h3>
      <p className="mt-1 text-sm text-gray-500 max-w-sm">{description}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
