// src/components/assets/AssetVendorDonut.jsx
// Final – Donut untuk Top 10 Vendor dengan desain premium & modern
// Fitur: Hollow Donut, Center Text, Custom Legend, Premium Colors

import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Sector,
} from "recharts";

// Premium Color Palette (Vibrant & Distinct)
const COLORS = [
  "#6366f1", // Indigo-500
  "#ec4899", // Pink-500
  "#14b8a6", // Teal-500
  "#f59e0b", // Amber-500
  "#8b5cf6", // Violet-500
  "#ef4444", // Red-500
  "#0ea5e9", // Sky-500
  "#10b981", // Emerald-500
  "#f97316", // Orange-500
  "#64748b", // Slate-500
];

function normalizeVendorData(rows = []) {
  const map = new Map();
  let totalCveAllPairs = 0;

  for (const row of rows || []) {
    const vendorRaw =
      row.vendor || row.VENDOR || row.vendor_name || "Unknown vendor";
    const vendor = String(vendorRaw || "Unknown").trim() || "Unknown vendor";

    const totalFromRow =
      row.total ??
      row.TOTAL ??
      row.count;

    // If explicit count exists, use it. Otherwise assume it's a raw row -> 1
    const total = totalFromRow !== undefined ? (Number(totalFromRow) || 0) : 1;
    
    if (total <= 0) continue;

    totalCveAllPairs += total;
    map.set(vendor, (map.get(vendor) || 0) + total);
  }

  const list = Array.from(map.entries()).map(([name, value]) => ({
    name,
    value,
  }));

  // Sort Descending
  list.sort((a, b) => b.value - a.value);

  const top10 = list.slice(0, 10);
  const totalCveTop = top10.reduce((acc, x) => acc + x.value, 0);

  const withPct = top10.map((d) => ({
    ...d,
    pct: totalCveTop > 0 ? (d.value * 100) / totalCveTop : 0,
  }));

  return {
    data: withPct,
    totalCveAllPairs,
    vendorCount: list.length,
    totalShown: totalCveTop,
  };
}

// Custom Active Shape untuk hover effect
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

export default function AssetVendorDonut({
  rows = [],
  title = "Vendor Distribution",
  className = "",
}) {
  const { data, vendorCount } = useMemo(
    () => normalizeVendorData(rows),
    [rows]
  );
  
  // Dynamic subtitle based on inferred mode? 
  // For simplicity, we keep it generic or update.
  const subtitle = "Top 10 vendors by asset count.";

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
              {subtitle}
           </p>
        </div>
        <div className="text-right">
             <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                 {vendorCount}
             </div>
             <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                 Total Vendors
             </div>
        </div>
      </div>

      {!hasData ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
           <div className="h-12 w-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-3">
              <svg className="w-6 h-6 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
              </svg>
           </div>
           <p className="text-sm font-medium text-slate-900 dark:text-slate-200">No vendor data found</p>
           <p className="text-xs text-slate-500 mt-1">Try adjusting your time range or filters.</p>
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
                        fill={COLORS[index % COLORS.length]}
                      />
                    ))}
                  </Pie>
                </PieChart>
            </ResponsiveContainer>
          </div>
          
          {/* Legend Section (Compact & Pushed to Right) */}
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
                           style={{ backgroundColor: COLORS[index % COLORS.length] }}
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
