// src/components/assets/AssetEolDonut.jsx
import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Sector,
} from "recharts";

// Colors for EOL Status
const STATUS_COLORS = {
  "Supported": "#10b981", // Emerald-500 (Green)
  "EOL": "#ef4444",       // Red-500 (Red)
  "Extended Support": "#f59e0b", // Amber-500 (Orange)
  "Unknown": "#64748b",   // Slate-500 (Gray)
  "Other": "#8b5cf6",     // Violet-500
};

function normalizeEolData(rows = []) {
  const map = new Map();
  let totalAssets = 0;

  for (const row of rows || []) {
    // EOL Status logic matching the Table
    // If eol_status exists, use it. Else 'Unknown'
    const status = row.eol_status || "Unknown"; 
    
    // Safety: ensure it's a string
    const label = String(status).trim() || "Unknown";

    totalAssets++;
    map.set(label, (map.get(label) || 0) + 1);
  }

  const list = Array.from(map.entries()).map(([name, value]) => ({
    name,
    value,
  }));

  // Sort: EOL first, then Supported, then others
  const priority = { "EOL": 3, "Extended Support": 2, "Supported": 1, "Unknown": 0 };
  list.sort((a, b) => (priority[b.name] || 0) - (priority[a.name] || 0));

  const totalShown = list.reduce((acc, x) => acc + x.value, 0);

  const withPct = list.map((d) => ({
    ...d,
    pct: totalShown > 0 ? (d.value * 100) / totalShown : 0,
  }));

  return {
    data: withPct,
    totalAssets,
  };
}

// Custom Active Shape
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

export default function AssetEolDonut({
  rows = [],
  title = "EOL Status",
  className = "",
}) {
  const { data, totalAssets } = useMemo(
    () => normalizeEolData(rows),
    [rows]
  );
  
  const [activeIndex, setActiveIndex] = useState(0);

  const onPieEnter = (_, index) => {
    setActiveIndex(index);
  };

  const hasData = data.length > 0;

  return (
    <div
      className={`relative flex flex-col rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-zinc-900 ${className}`}
    >
      <div className="flex items-start justify-between p-5 border-b border-slate-100 dark:border-slate-800/50">
        <div>
           <h3 className="text-base font-bold text-slate-900 dark:text-slate-50">
             {title}
           </h3>
           <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
              End-of-Life overview.
           </p>
        </div>
        <div className="text-right">
             <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                 {totalAssets}
             </div>
             <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                 Total Assets
             </div>
        </div>
      </div>

      {!hasData ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
           <p className="text-sm font-medium text-slate-900 dark:text-slate-200">No data</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-row items-center justify-between p-4 gap-2">
          
          {/* Chart */}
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
                        fill={STATUS_COLORS[entry.name] || STATUS_COLORS["Other"]}
                      />
                    ))}
                  </Pie>
                </PieChart>
            </ResponsiveContainer>
          </div>
          
          {/* Legend */}
          <div className="w-32 flex-shrink-0 pl-2 border-l border-slate-100 dark:border-slate-800/600">
             <div className="space-y-1">
                {data.map((entry, index) => (
                   <div 
                      key={`legend-${index}`}
                      className={`flex items-center group cursor-default p-1 rounded transition-colors ${activeIndex === index ? 'bg-slate-50 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}
                      onMouseEnter={() => setActiveIndex(index)}
                   >
                      <div className="flex items-center gap-2 overflow-hidden w-full justify-end text-right">
                         <span className={`text-xs leading-tight font-medium truncate ${activeIndex === index ? 'text-slate-900 dark:text-slate-100' : 'text-slate-600 dark:text-slate-400'}`}>
                            {entry.name}
                         </span>
                         <div 
                           className={`h-2 w-2 rounded-full flex-shrink-0 shadow-sm transition-transform ${activeIndex === index ? 'scale-125' : ''}`}
                           style={{ backgroundColor: STATUS_COLORS[entry.name] || STATUS_COLORS["Other"] }}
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
