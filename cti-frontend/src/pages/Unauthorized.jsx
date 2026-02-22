import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ShieldExclamationIcon } from "@heroicons/react/24/outline";

export default function Unauthorized() {
  const [params] = useSearchParams();
  const from = params.get("from") || "";

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6 bg-gray-50 dark:bg-gray-900 rounded-2xl m-4">
      <div className="rounded-full bg-red-100 p-4 dark:bg-red-900/20 mb-6">
        <ShieldExclamationIcon className="h-16 w-16 text-red-600 dark:text-red-400" />
      </div>

      <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
        Access Denied
      </h1>
      
      <p className="text-gray-600 dark:text-gray-400 max-w-md mb-8">
        You do not have permission to access this resource.
        {from && (
          <span className="block mt-2 text-xs font-mono bg-gray-100 dark:bg-gray-800 p-1 rounded text-gray-500 break-all">
            Path: {from}
          </span>
        )}
      </p>

      <div className="flex gap-4">
        <Link
          to="/dashboard"
          className="px-6 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-500 transition-colors"
        >
          Return to Dashboard
        </Link>
        <button
            onClick={() => window.history.back()}
            className="px-6 py-2 rounded-lg border border-gray-300 dark:border-gray-700 font-semibold hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-300"
        >
            Go Back
        </button>
      </div>
    </div>
  );
}
