
import React from "react";

export default function AgentSoftwareTable({ items }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-slate-100 dark:border-slate-800 text-left">
            <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Software Name
            </th>
            <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Vendor
            </th>
            <th className="py-4 px-4 text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Version
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50 dark:divide-slate-800/50">
          {items.map((row, idx) => (
            <tr 
              key={idx} 
              className="group hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors duration-150"
            >
              <td className="py-4 px-4">
                <div className="font-medium text-slate-900 dark:text-slate-100 text-sm">{row.name}</div>
              </td>
              <td className="py-4 px-4 text-sm text-slate-600 dark:text-slate-400">
                {row.publisher || row.vendor || "-"}
              </td>
              <td className="py-4 px-4 text-sm text-slate-600 dark:text-slate-300">
                 <span className="font-mono text-xs bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded">
                    {row.version || "unknown"}
                 </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
