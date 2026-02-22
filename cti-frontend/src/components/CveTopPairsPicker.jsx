import React from "react";

export default function CveTopPairsPicker({
  pairs = [],
  selected = [],
  onToggle,
}) {
  if (!pairs.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {pairs.map((p) => {
        const key = `${p.vendor}::${p.product}`;
        const active = selected.includes(key);
        return (
          <button
            key={key}
            onClick={() => onToggle?.(key)}
            className={`px-3 py-1.5 rounded-full border text-sm transition
              ${
                active
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-white dark:bg-gray-900 border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800"
              }`}
            title={`${p.vendor} / ${p.product} • total ${p.total}`}
          >
            {p.vendor} / {p.product}
          </button>
        );
      })}
    </div>
  );
}
