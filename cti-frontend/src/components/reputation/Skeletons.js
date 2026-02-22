import React from "react";

export function SkeletonRing() {
  return (
    <div className="w-[140px] h-[140px] rounded-full border-4 border-neutral-200 dark:border-neutral-700 animate-pulse" />
  );
}

export function SkeletonCard() {
  return (
    <div className="h-[120px] rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 animate-pulse" />
  );
}
