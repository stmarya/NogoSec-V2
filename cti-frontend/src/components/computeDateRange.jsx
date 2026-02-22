// src/components/computeDateRange.jsx
import React, { useState, useEffect } from "react";

// helper: format date ke "MMM d, yyyy @ HH:mm"
const fmt = (d) =>
  new Date(d).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

export default function TimeRangeDropdown({
  onApply,
  isTimeRangeActive,
  setIsTimeRangeActive,
  timeRange,
  setTimeRange,
  customStartDate,
  setCustomStartDate,
  customEndDate,
  setCustomEndDate,
  isAutoRefresh,
  setIsAutoRefresh,
  autoRefreshInterval,
  setAutoRefreshInterval,
  onClose,
}) {
  const [relativeValue, setRelativeValue] = useState(15);
  const [relativeUnit, setRelativeUnit] = useState("minutes");
  const [recentRanges, setRecentRanges] = useState([]);

  // load dari localStorage
  useEffect(() => {
    const stored = JSON.parse(localStorage.getItem("trp:recentRanges") || "[]");
    setRecentRanges(stored);
  }, []);

  // simpan ke localStorage & state
  const addRecent = (label) => {
    const arr = [label, ...recentRanges.filter((l) => l !== label)].slice(0, 5);
    localStorage.setItem("trp:recentRanges", JSON.stringify(arr));
    setRecentRanges(arr);
  };

  // Quick Select apply
  const quickSelectApply = () => {
    const label = `Last ${relativeValue} ${relativeUnit}`;
    setTimeRange(`last_${relativeValue}_${relativeUnit}`);
    addRecent(label);
    onApply();
  };

  // Commonly used
  const commonPresets = [
    ["Today", "today"],
    ["Last 24 hours", "last_24_hours"],
    ["Last 7 days", "last_7_days"],
    ["Last 30 days", "last_30_days"],
    ["Last 90 days", "last_90_days"],
    ["Last 1 year", "last_1_year"],
  ];
  const handleCommon = (label, val) => {
    setTimeRange(val);
    addRecent(label);
    onApply();
  };

  // Custom absolute
  const applyCustom = () => {
    const label = `${fmt(customStartDate)} → ${fmt(customEndDate)}`;
    addRecent(label);
    onApply();
  };

  return (
    <div className="transform scale-95 origin-top p-4 space-y-6">
      {/* Quick Select */}
      <div className="space-y-2">
        <h4 className="font-semibold text-sm text-gray-700 dark:text-gray-300">
          Quick select
        </h4>
        <div className="flex space-x-2">
          <select
            disabled
            className="p-1 border rounded dark:bg-gray-700 dark:text-white"
          >
            <option>Last</option>
          </select>
          <input
            type="number"
            min="1"
            value={relativeValue}
            onChange={(e) => setRelativeValue(+e.target.value)}
            className="w-20 p-1 border rounded dark:bg-gray-700 dark:text-white"
          />
          <select
            value={relativeUnit}
            onChange={(e) => setRelativeUnit(e.target.value)}
            className="p-1 border rounded dark:bg-gray-700 dark:text-white"
          >
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
            <option value="weeks">weeks</option>
            <option value="years">years</option>
          </select>
          <button
            onClick={quickSelectApply}
            className="px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm"
          >
            Apply
          </button>
        </div>
      </div>

      {/* Commonly used */}
      <div>
        <h4 className="font-semibold text-sm text-gray-700 dark:text-gray-300 mb-2">
          Commonly used
        </h4>
        <div className="grid grid-cols-2 gap-2 text-blue-600 text-sm">
          {commonPresets.map(([label, val]) => (
            <button
              key={val}
              onClick={() => handleCommon(label, val)}
              className="hover:underline text-left"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Recently used */}
      {recentRanges.length > 0 && (
        <div>
          <h4 className="font-semibold text-sm text-gray-700 dark:text-gray-300 mb-2">
            Recently used
          </h4>
          <div className="space-y-1 text-blue-600 text-sm">
            {recentRanges.map((label, i) => (
              <button
                key={i}
                onClick={() => {
                  // you might want to parse label to set correct state;
                  onApply();
                }}
                className="hover:underline text-left"
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Refresh every */}
      <div className="space-y-2">
        <h4 className="font-semibold text-sm text-gray-700 dark:text-gray-300">
          Refresh every
        </h4>
        <div className="flex space-x-2 items-center">
          <input
            type="number"
            min="0"
            value={autoRefreshInterval / 1000}
            onChange={(e) => setAutoRefreshInterval(+e.target.value * 1000)}
            className="w-20 p-1 border rounded dark:bg-gray-700 dark:text-white"
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">
            seconds
          </span>
          <button
            onClick={() => setIsAutoRefresh((p) => !p)}
            className={`px-3 py-1 rounded text-sm ${
              isAutoRefresh
                ? "bg-green-600 text-white hover:bg-green-700"
                : "bg-gray-200 dark:bg-gray-700 text-gray-800 dark:text-white"
            }`}
          >
            {isAutoRefresh ? "Stop" : "Start"}
          </button>
        </div>
      </div>

      {/* Enable checkboxes & Apply */}
      <div className="flex items-center justify-between">
        <label className="flex items-center space-x-2 text-sm text-gray-900 dark:text-gray-200">
          <input
            type="checkbox"
            checked={isTimeRangeActive}
            onChange={(e) => setIsTimeRangeActive(e.target.checked)}
            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
          />
          <span>Enable Time Range Filter</span>
        </label>
        <button
          onClick={applyCustom}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm"
        >
          Apply
        </button>
      </div>
    </div>
  );
}
