import React from "react";

export default function AssetHealthGauge({ score = 0, totalAssets = 0 }) {
  // Score 0-100.
  // Circle params
  const radius = 80;
  const stroke = 12;
  const normalizedRadius = radius - stroke * 2;
  const circumference = normalizedRadius * 2 * Math.PI;
  // SAFEGUARD: Ensure valid finite number
  const validScore = Number.isFinite(Number(score)) ? Number(score) : 0;
  const strokeDashoffset = circumference - (validScore / 100) * circumference;

  let color = "text-emerald-500";
  let label = "Excellent";
  if (validScore < 50) {
    color = "text-rose-500";
    label = "Critical";
  } else if (validScore < 80) {
    color = "text-amber-500";
    label = "Warning";
  }

  return (
    <div className="relative flex flex-col items-center justify-center p-6 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-3xl shadow-sm">
      <h3 className="text-sm font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-4">
        Security Health Score
      </h3>
      
      <div className="relative">
        {/* Background Circle */}
        <svg
          height={radius * 2}
          width={radius * 2}
          className="rotate-[-90deg]"
        >
          <circle
            stroke="currentColor"
            fill="transparent"
            strokeWidth={stroke}
            r={normalizedRadius}
            cx={radius}
            cy={radius}
            className="text-zinc-100 dark:text-zinc-800"
          />
          {/* Progress Circle */}
          <circle
            stroke="currentColor"
            fill="transparent"
            strokeWidth={stroke}
            strokeDasharray={circumference + " " + circumference}
            style={{ strokeDashoffset, strokeLinecap: "round" }}
            r={normalizedRadius}
            cx={radius}
            cy={radius}
            className={`transition-all duration-1000 ease-out ${color}`}
          />
        </svg>

        {/* Center Text */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-4xl font-bold ${color}`}>{Math.round(validScore)}</span>
          <span className="text-xs font-medium text-zinc-400 mt-1">%</span>
        </div>
      </div>

      <div className="mt-4 text-center">
        <div className={`text-lg font-bold ${color}`}>{label}</div>
        <div className="text-xs text-zinc-400 mt-1">
          Based on {totalAssets} assets analysis
        </div>
      </div>
    </div>
  );
}
