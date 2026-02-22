// components/CveDetail/CveMetrics.jsx
import React from "react";

export default function CveMetrics({ metrics }) {
  const data = metrics?.cvssMetricV31?.[0]?.cvssData;
  const exploit = metrics?.cvssMetricV31?.[0]?.exploitabilityScore;
  const impact = metrics?.cvssMetricV31?.[0]?.impactScore;

  if (!data) return null;

  const getVectorClass = (vector) => {
    switch (vector?.toUpperCase()) {
      case "NETWORK":
        return "bg-green-500 text-white";
      case "ADJACENT":
        return "bg-yellow-500 text-gray-900";
      case "LOCAL":
        return "bg-orange-500 text-white";
      case "PHYSICAL":
        return "bg-red-600 text-white";
      default:
        return "bg-gray-300 text-gray-700";
    }
  };

  return (
    <div>
      <h2 className="text-xl font-semibold mb-2">CVSS Metrics</h2>
      <div className="flex flex-wrap gap-4">
        <div className="bg-blue-100 px-4 py-2 rounded">
          <p className="text-gray-600 text-sm">Base Score</p>
          <span className="text-md font-semibold">{data.baseScore}</span>
        </div>
        <div className="bg-blue-100 px-4 py-2 rounded">
          <p className="text-gray-600 text-sm">Severity</p>
          <span className="text-md font-semibold">{data.baseSeverity}</span>
        </div>
        <div className="bg-blue-100 px-4 py-2 rounded">
          <p className="text-gray-600 text-sm">Attack Vector</p>
          <span
            className={`inline-block px-2 py-1 rounded ${getVectorClass(
              data.attackVector
            )}`}
          >
            {data.attackVector}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
        <div className="bg-gray-100 p-4 rounded">
          <p className="text-gray-600 text-sm">Exploitability Score</p>
          <p className="font-semibold text-gray-800">{exploit ?? "N/A"}</p>
        </div>
        <div className="bg-gray-100 p-4 rounded">
          <p className="text-gray-600 text-sm">Impact Score</p>
          <p className="font-semibold text-gray-800">{impact ?? "N/A"}</p>
        </div>
      </div>
    </div>
  );
}
