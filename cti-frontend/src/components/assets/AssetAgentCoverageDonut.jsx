// src/components/assets/AssetAgentCoverageDonut.jsx
import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Sector,
} from "recharts";

// Colors: Healthy (Emerald), Issue (Rose), Unknown (Slate)
const STATUS_COLORS = {
  healthy: "#10b981", // Emerald-500
  issue: "#ef4444",   // Red-500
  unknown: "#64748b", // Slate-500
};

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

function classifyAgentStatus(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .trim();
  if (!s) return "unknown";
  if (
    s.includes("healthy") ||
    s.includes("online") ||
    s.includes("running") ||
    s.includes("ok")
  )
    return "healthy";
  if (
    s.includes("error") ||
    s.includes("down") ||
    s.includes("stopped") ||
    s.includes("missing") ||
    s.includes("failed")
  )
    return "issue";
  return "unknown";
}

// Custom Active Shape (Matches AssetVendorDonut)
const renderActiveShape = (props) => {
  const {
    cx,
    cy,
    innerRadius,
    outerRadius,
    startAngle,
    endAngle,
    fill,
    payload,
    value,
  } = props;

  return (
    <g>
      <text x={cx} y={cy} dy={-10} textAnchor="middle" fill="#64748b" className="text-xs font-medium dark:fill-slate-400">
        {payload.name}
      </text>
      <text x={cx} y={cy} dy={20} textAnchor="middle" fill="#0f172a" className="text-xl font-bold dark:fill-white">
        {value}
      </text>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius}
        outerRadius={outerRadius + 8}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        cornerRadius={4}
      />
      <Sector
        cx={cx}
        cy={cy}
        startAngle={startAngle}
        endAngle={endAngle}
        innerRadius={innerRadius - 6}
        outerRadius={innerRadius - 2}
        fill={fill}
        opacity={0.4}
      />
    </g>
  );
};

export default function AssetAgentCoverageDonut({
  assets = [],
  className = "",
}) {
  const { data, total } = useMemo(() => {
    let he = 0;
    let is = 0;
    let un = 0;
    for (const a of assets || []) {
      const cls = classifyAgentStatus(a?.agent_status);
      if (cls === "healthy") he += 1;
      else if (cls === "issue") is += 1;
      else un += 1;
    }
    
    // Sort to keep inconsistent coloring issue at bay, or fixed order
    const result = [
      { name: "Healthy", value: he, color: STATUS_COLORS.healthy },
      { name: "Issue", value: is, color: STATUS_COLORS.issue },
      { name: "Unknown", value: un, color: STATUS_COLORS.unknown },
    ].filter(d => d.value > 0);

    // Sort descending for visual consistency
    result.sort((a, b) => b.value - a.value);

    return { data: result, total: assets.length };
  }, [assets]);

  const [activeIndex, setActiveIndex] = useState(0);

  const onPieEnter = (_, index) => {
    setActiveIndex(index);
  };

  const hasData = data.length > 0;

  return (
    <div
      className={cx(
        "relative flex flex-col rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-zinc-900",
        className
      )}
    >
      <div className="flex items-start justify-between p-5 border-b border-slate-100 dark:border-slate-800/50">
        <div>
           <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
             Agent Coverage
           </h3>
           <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              Security agent installation status.
           </p>
        </div>
        <div className="text-right">
             <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                 {total}
             </div>
             <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                 Total Assets
             </div>
        </div>
      </div>

      {!hasData ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
           <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-3">
              <svg className="w-6 h-6 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
           </div>
           <p className="text-sm font-medium text-slate-900 dark:text-slate-200">No assets found</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-row items-center justify-between p-4 gap-2">
          
          {/* Chart Section - Expanded */}
          <div className="relative h-full min-h-[160px] flex-1 min-w-0">
             <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    activeIndex={activeIndex}
                    activeShape={renderActiveShape}
                    data={data}
                    cx="50%"
                    cy="50%"
                    innerRadius="65%"
                    outerRadius="85%"
                    dataKey="value"
                    onMouseEnter={onPieEnter}
                    paddingAngle={3}
                    cornerRadius={4}
                    stroke="none"
                  >
                    {data.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={entry.color}
                      />
                    ))}
                  </Pie>
                </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Custom Legend Section (Compact & Pushed to Right) */}
          <div className="w-32 flex-shrink-0 pl-2 border-l border-slate-100 dark:border-slate-800/600">
             <div className="space-y-1">
                {data.map((entry, index) => (
                   <div 
                      key={`legend-${index}`}
                      className={`flex items-center group cursor-default p-1 rounded transition-colors ${activeIndex === index ? 'bg-slate-50 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                      onMouseEnter={() => setActiveIndex(index)}
                   >
                      <div className="flex items-center gap-2 overflow-hidden w-full justify-end text-right">
                         {/* CONFIG: Change text-xs to text-sm or text-base to adjust legend font size */}
                         <span className={`text-xs leading-tight font-medium truncate ${activeIndex === index ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}>
                            {entry.name}
                         </span>
                         <div 
                           className={`h-2 w-2 rounded-full flex-shrink-0 shadow-sm transition-transform ${activeIndex === index ? 'scale-125' : ''}`}
                           style={{ backgroundColor: entry.color }}
                         />
                      </div>
                   </div>
                ))}
            </div>
          </div>

        </div>
      )}
    </div>
  );
}
