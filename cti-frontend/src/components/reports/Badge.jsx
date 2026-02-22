// ==========================
// FILE: src/components/report/Badge.jsx
// ==========================
import React from "react";

export default function Badge({ children, tone = "zinc" }) {
  const cls =
    {
      zinc: "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200",
      green:
        "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
      red: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
      orange:
        "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300",
      violet:
        "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-300",
      yellow:
        "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300",
    }[tone] || "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200";
  return (
    <span className={`px-2 py-1 rounded-full text-xs font-medium ${cls}`}>
      {children}
    </span>
  );
}
