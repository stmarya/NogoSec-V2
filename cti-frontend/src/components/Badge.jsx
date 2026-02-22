// src/components/Badge.jsx
import React from "react";

export default function Badge({ severity }) {
  const sev = (severity || "UNKNOWN").toUpperCase();
  const colorMap = {
    CRITICAL: "bg-red-100 text-red-700",
    HIGH: "bg-orange-100 text-orange-700",
    MEDIUM: "bg-yellow-100 text-yellow-700",
    LOW: "bg-green-100 text-green-700",
    UNKNOWN: "bg-gray-100 text-gray-700",
  };
  const classes = colorMap[sev] || colorMap.UNKNOWN;
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${classes}`}
    >
      {sev}
    </span>
  );
}
