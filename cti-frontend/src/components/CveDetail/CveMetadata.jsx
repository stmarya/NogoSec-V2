// components/CveDetail/CveMetadata.jsx
import React from "react";

export default function CveMetadata({ publishedDate, cvss, severity }) {
  const formatDate = (date) =>
    date
      ? new Date(date).toLocaleString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "N/A";

  const getSeverityClass = (level) => {
    const val = level?.toUpperCase();
    return val === "CRITICAL"
      ? "bg-red-600"
      : val === "HIGH"
      ? "bg-orange-500"
      : val === "MEDIUM"
      ? "bg-yellow-400 text-gray-900"
      : val === "LOW"
      ? "bg-green-400 text-gray-900"
      : "bg-gray-300 text-gray-700";
  };

  const getCvssClass = (score) => {
    if (score >= 9) return "bg-red-600";
    if (score >= 7) return "bg-orange-500";
    if (score >= 4) return "bg-yellow-400 text-gray-900";
    return "bg-green-400 text-gray-900";
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="bg-gray-100 p-4 rounded">
        <p className="text-gray-600 text-sm">Published Date</p>
        <p className="font-semibold text-gray-800">
          {formatDate(publishedDate)}
        </p>
      </div>
      <div className="flex gap-4 items-center">
        <div>
          <p className="text-sm text-gray-500">CVSS</p>
          <span
            className={`inline-block px-3 py-1 rounded text-sm font-semibold ${getCvssClass(
              cvss
            )}`}
          >
            {cvss ?? "N/A"}
          </span>
        </div>
        <div>
          <p className="text-sm text-gray-500">Severity</p>
          <span
            className={`inline-block px-3 py-1 rounded text-sm font-semibold ${getSeverityClass(
              severity
            )}`}
          >
            {severity ?? "N/A"}
          </span>
        </div>
      </div>
    </div>
  );
}
