import React from "react";
import { Server, Globe, ShieldAlert, Cpu } from "lucide-react";

export default function AssetKeyMetrics({ stats }) {
  const metrics = [
    {
      label: "Total Assets",
      value: stats.total || 0,
      icon: Server,
      color: "text-blue-500",
      bg: "bg-blue-50 dark:bg-blue-900/20",
    },
    {
      label: "Internet Facing",
      value: stats.internetFacing || 0,
      icon: Globe,
      color: "text-purple-500",
      bg: "bg-purple-50 dark:bg-purple-900/20",
    },
    {
      label: "Vulnerable",
      value: stats.withVulns || 0,
      icon: ShieldAlert,
      color: "text-rose-500",
      bg: "bg-rose-50 dark:bg-rose-900/20",
    },
    {
      label: "End of Life",
      value: stats.eol || 0,
      icon: Cpu,
      color: "text-amber-500",
      bg: "bg-amber-50 dark:bg-amber-900/20",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 h-full">
      {metrics.map((m) => (
        <div
          key={m.label}
          className="flex flex-col justify-between p-4 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-2xl hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
        >
          <div className="flex items-start justify-between">
            <div className={`p-2 rounded-xl ${m.bg}`}>
              <m.icon className={`w-5 h-5 ${m.color}`} />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
              {m.value}
            </div>
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {m.label}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
