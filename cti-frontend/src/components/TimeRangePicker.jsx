// src/components/TimeRangePicker.jsx
import React, { useState } from "react";
import { DateRange } from "react-date-range";
import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";
import { addDays } from "date-fns";

export default function TimeRangePicker({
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
}) {
  const [showDateRange, setShowDateRange] = useState(false);
  const [showRelative, setShowRelative] = useState(false);
  const [relativeValue, setRelativeValue] = useState(15);
  const [relativeUnit, setRelativeUnit] = useState("minutes");

  const predefinedRanges = [
    { label: "Today", value: "today" },
    { label: "Last 15 Minutes", value: "last_15_minutes" },
    { label: "Last 30 Minutes", value: "last_30_minutes" },
    { label: "Last 1 Hour", value: "last_1_hour" },
    { label: "Last 24 Hours", value: "last_24_hours" },
    { label: "Last 7 Days", value: "last_7_days" },
    { label: "Last 30 Days", value: "last_30_days" },
    { label: "Last 90 Days", value: "last_90_days" },
    { label: "Last 1 Year", value: "last_1_year" },
    { label: "Custom Range", value: "custom" },
    { label: "Relative", value: "relative" },
  ];

  const handleRangeChange = (ranges) => {
    const { selection } = ranges;
    setCustomStartDate(selection.startDate);
    setCustomEndDate(selection.endDate);
  };

  const handleApplyRelative = () => {
    const now = new Date();
    let start = new Date(now);

    switch (relativeUnit) {
      case "minutes":
        start.setMinutes(now.getMinutes() - relativeValue);
        break;
      case "hours":
        start.setHours(now.getHours() - relativeValue);
        break;
      case "days":
        start.setDate(now.getDate() - relativeValue);
        break;
      case "weeks":
        start.setDate(now.getDate() - relativeValue * 7);
        break;
      case "years":
        start.setFullYear(now.getFullYear() - relativeValue);
        break;
      default:
        break;
    }

    setCustomStartDate(start);
    setCustomEndDate(now);
    onApply(); // trigger fetchAllData
  };

  return (
    <div className="mb-6 p-4 bg-white dark:bg-gray-800 rounded shadow shadow-sm">
      {/* Enable TimeRange Filter */}
      <div className="flex flex-wrap items-center justify-between mb-4">
        <div className="flex items-center">
          <label className="mr-2 text-sm font-medium text-gray-900 dark:text-white">
            Enable Time Range Filter
          </label>
          <input
            type="checkbox"
            checked={isTimeRangeActive}
            onChange={(e) => setIsTimeRangeActive(e.target.checked)}
            className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500"
          />
        </div>

        <button
          onClick={onApply}
          className="px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 text-sm"
        >
          Apply
        </button>
      </div>

      {/* Quick Select */}
      <div className="flex flex-col md:flex-row md:items-center md:space-x-4">
        {/* Quick Select → Horizontal Bar */}
        <div className="flex flex-wrap gap-2 mb-4">
          {predefinedRanges.map((range) => (
            <button
              key={range.value}
              onClick={() => {
                setTimeRange(range.value);

                if (range.value === "custom") {
                  setShowDateRange(true);
                  setShowRelative(false);
                } else if (range.value === "relative") {
                  setShowDateRange(false);
                  setShowRelative(true);
                } else {
                  setShowDateRange(false);
                  setShowRelative(false);
                }

                // Jika TimeRange Active → langsung apply
                if (
                  isTimeRangeActive &&
                  range.value !== "custom" &&
                  range.value !== "relative"
                ) {
                  onApply();
                }
              }}
              className={`px-3 py-1 rounded text-sm border ${
                timeRange === range.value
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-gray-200 dark:bg-gray-700 text-gray-900 dark:text-white border-gray-300"
              } hover:bg-blue-500 hover:text-white transition`}
              disabled={!isTimeRangeActive}
            >
              {range.label}
            </button>
          ))}
        </div>

        {/* Custom Absolute DateRange */}
        {isTimeRangeActive && timeRange === "custom" && showDateRange && (
          <div className="mt-4">
            <DateRange
              ranges={[
                {
                  startDate: customStartDate || addDays(new Date(), -7),
                  endDate: customEndDate || new Date(),
                  key: "selection",
                },
              ]}
              onChange={handleRangeChange}
              showSelectionPreview={true}
              moveRangeOnFirstSelection={false}
              months={1}
              direction="horizontal"
            />
          </div>
        )}

        {/* Relative */}
        {isTimeRangeActive && timeRange === "relative" && showRelative && (
          <div className="flex flex-col space-y-2 mt-4">
            <div className="flex items-center space-x-2">
              <input
                type="number"
                min="1"
                value={relativeValue}
                onChange={(e) => setRelativeValue(parseInt(e.target.value))}
                className="w-20 p-2 border rounded dark:bg-gray-700 dark:text-white"
              />
              <select
                value={relativeUnit}
                onChange={(e) => setRelativeUnit(e.target.value)}
                className="p-2 border rounded dark:bg-gray-700 dark:text-white"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
                <option value="weeks">Weeks</option>
                <option value="years">Years</option>
              </select>
              <button
                onClick={handleApplyRelative}
                className="px-3 py-1 bg-green-600 text-white rounded hover:bg-green-700 text-sm"
              >
                Apply Relative
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Auto Refresh */}
      {/* Auto Refresh */}
      <div className="flex flex-wrap items-center mt-4 space-x-2">
        <label className="text-sm font-medium text-gray-900 dark:text-white">
          Enable Auto Refresh
        </label>
        <input
          type="checkbox"
          checked={isAutoRefresh}
          onChange={(e) => setIsAutoRefresh(e.target.checked)}
          className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500"
        />

        {isAutoRefresh && (
          <>
            <label className="ml-4 text-sm font-medium text-gray-900 dark:text-white">
              Interval:
            </label>
            <select
              value={autoRefreshInterval}
              onChange={(e) => setAutoRefreshInterval(parseInt(e.target.value))}
              className="p-1 border rounded dark:bg-gray-700 dark:text-white"
            >
              <option value={10000}>10 seconds</option>
              <option value={30000}>30 seconds</option>
              <option value={60000}>1 minute</option>
              <option value={300000}>5 minutes</option>
              <option value={900000}>15 minutes</option>
            </select>
          </>
        )}
      </div>
    </div>
  );
}
