// src/components/DonutChart.jsx
import React, { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Sector,
} from "recharts";

const SEVERITY_COLORS = {
  CRITICAL: "#e11d48", // Rose-600
  HIGH: "#f59e0b",     // Amber-500
  MEDIUM: "#f97316",   // Orange-500
  LOW: "#0ea5e9",      // Sky-500
  UNKNOWN: "#64748b",  // Slate-500
};

// Normalize data for PieChart
function normalizeData(stats = []) {
  // stats expected format: [{ severity: 'CRITICAL', count: 10 }, ...]
  const data = (stats || [])
    .filter(s => s.count > 0)
    .map(s => ({
      name: (s.severity || "UNKNOWN").toUpperCase(),
      value: s.count
    }))
    .sort((a, b) => b.value - a.value);

  const total = data.reduce((acc, cur) => acc + cur.value, 0);
  
  return { data, total };
}

// Custom Active Shape (matches AssetVendorDonut)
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

export default function DonutChart({ severityStats = [], title = "Severity Distribution" }) {
  const { data, total } = useMemo(() => normalizeData(severityStats), [severityStats]);
  const [activeIndex, setActiveIndex] = useState(0);

  const onPieEnter = (_, index) => {
    setActiveIndex(index);
  };

  const hasData = data.length > 0;

  return (
    <div className="w-full h-full flex flex-col">
      <div className="flex items-start justify-between mb-4">
        <div>
           <h3 className="section-title">
             {title}
           </h3>
           <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
             Distribution of CVEs by severity level.
           </p>
        </div>
        <div className="text-right">
             <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight leading-none">
                 {total}
             </div>
             <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mt-1">
                 Total Records
             </div>
        </div>
      </div>

      {!hasData ? (
        <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-400 min-h-[160px]">
           <p>No data available</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-row items-center justify-between gap-2 min-h-0">
          
          {/* Chart Section */}
          <div className="relative flex-1 h-full min-h-[160px] min-w-0">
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
                        fill={SEVERITY_COLORS[entry.name] || SEVERITY_COLORS.UNKNOWN}
                      />
                    ))}
                  </Pie>
                </PieChart>
            </ResponsiveContainer>
          </div>

          {/* Legend Section */}
          <div className="w-28 flex-shrink-0 pl-2 border-l border-slate-100 dark:border-slate-800/600 flex flex-col justify-center">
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
                           style={{ backgroundColor: SEVERITY_COLORS[entry.name] || SEVERITY_COLORS.UNKNOWN }}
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
