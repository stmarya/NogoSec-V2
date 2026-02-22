// src/pages/Reputation/sections/HashDetailsPanel.jsx
import React from "react";
import { FaFingerprint, FaFile, FaClock, FaLink } from "react-icons/fa";

export default function HashDetailsPanel({ hashData }) {
  if (!hashData) return null;
  const {
    hash,
    file_names = [],
    file_type,
    detection_ratio,
    threat_label,
    first_seen,
    last_seen,
    file_size,
    related_urls = [],
    static_analysis = {},
  } = hashData;

  const getThreatColor = (label) => {
    if (!label) return "gray";
    const l = String(label).toLowerCase();
    if (l.includes("trojan") || l.includes("malware") || l.includes("virus")) return "red";
    if (l.includes("suspicious")) return "orange";
    return "green";
  };

  const threatColor = getThreatColor(threat_label);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg bg-${threatColor}-100 dark:bg-${threatColor}-900/30`}>
              <FaFingerprint className={`text-${threatColor}-600 dark:text-${threatColor}-400`} />
            </div>
            <div>
              <div className="text-sm font-mono text-gray-600 dark:text-gray-400">File Hash</div>
              <div className="flex items-center gap-2 mt-1">
                {file_type && (
                  <span className="px-2 py-1 bg-gray-200 dark:bg-gray-700 rounded text-xs font-medium">
                    {file_type}
                  </span>
                )}
                {file_size && (
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {(file_size / 1024).toFixed(2)} KB
                  </span>
                )}
              </div>
            </div>
          </div>
          {threat_label && (
            <div className={`px-3 py-1.5 rounded-lg text-sm font-medium bg-${threatColor}-100 dark:bg-${threatColor}-900/30 text-${threatColor}-700 dark:text-${threatColor}-300 border border-${threatColor}-200 dark:border-${threatColor}-800`}>
              {threat_label}
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* Detection Ratio */}
        {detection_ratio && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Detection Ratio
            </div>
            <div className="grid grid-cols-4 gap-2">
              {Object.entries(detection_ratio).map(([key, value]) => (
                <div key={key} className="px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg text-center">
                  <div className="text-xs text-gray-600 dark:text-gray-400 capitalize mb-1">{key}</div>
                  <div className="text-lg font-bold text-gray-900 dark:text-gray-100">{value || 0}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* File Names */}
        {file_names.length > 0 && (
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              <FaFile className="text-xs" />
              File Names
            </div>
            <div className="space-y-2">
              {file_names.map((name, idx) => (
                <div key={idx} className="px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg text-sm font-mono text-gray-900 dark:text-gray-100 break-all">
                  {name}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Timeline */}
        <div className="grid md:grid-cols-2 gap-4">
          {first_seen && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                <FaClock className="text-xs" />
                First Seen
              </div>
              <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
                {first_seen}
              </div>
            </div>
          )}
          {last_seen && (
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                <FaClock className="text-xs" />
                Last Seen
              </div>
              <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
                {last_seen}
              </div>
            </div>
          )}
        </div>

        {/* Related URLs */}
        {related_urls.length > 0 && (
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              <FaLink className="text-xs" />
              Related URLs
            </div>
            <div className="space-y-2">
              {related_urls.map((url, idx) => (
                <div key={idx} className="px-3 py-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg text-sm text-blue-700 dark:text-blue-300 break-all">
                  {url}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Static Analysis */}
        {Object.keys(static_analysis).length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Static Analysis
            </div>
            <div className="space-y-2">
              {Object.entries(static_analysis).map(([k, v]) => (
                <div key={k} className="flex items-start gap-3 px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg">
                  <span className="text-xs font-bold text-gray-700 dark:text-gray-300 uppercase min-w-[100px]">
                    {k}:
                  </span>
                  <span className="text-sm text-gray-900 dark:text-gray-100 break-all">
                    {Array.isArray(v) ? v.join(", ") : String(v)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
