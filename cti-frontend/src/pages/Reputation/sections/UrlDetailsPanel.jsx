// src/pages/Reputation/sections/UrlDetailsPanel.jsx
import React from "react";
import { FaLink, FaGlobe, FaFileCode, FaShieldAlt, FaExchangeAlt } from "react-icons/fa";

export default function UrlDetailsPanel({ urlData }) {
  if (!urlData) return null;
  const {
    url,
    domain,
    reputation,
    blacklists = [],
    redirects = [],
    content_type,
    threat_label,
    related_hashes = [],
    scan_result = {},
  } = urlData;

  const reputationColor =
    reputation === "malicious" ? "red" :
    reputation === "suspicious" ? "orange" : "green";

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className={`p-2 rounded-lg flex-shrink-0 bg-${reputationColor}-100 dark:bg-${reputationColor}-900/30`}>
              <FaLink className={`text-${reputationColor}-600 dark:text-${reputationColor}-400`} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-gray-900 dark:text-gray-100 truncate">
                {url}
              </div>
              {domain && (
                <div className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 mt-1">
                  <FaGlobe className="text-xs" />
                  {domain}
                </div>
              )}
            </div>
          </div>
          <div className={`px-3 py-1.5 rounded-lg text-sm font-medium flex-shrink-0 ml-3 bg-${reputationColor}-100 dark:bg-${reputationColor}-900/30 text-${reputationColor}-700 dark:text-${reputationColor}-300 border border-${reputationColor}-200 dark:border-${reputationColor}-800`}>
            {reputation || "Unknown"}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="p-6 space-y-6">
        {/* Threat Info */}
        <div className="grid md:grid-cols-2 gap-4">
          {threat_label && (
            <div>
              <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                Threat Label
              </div>
              <div className="px-3 py-2 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-lg text-sm font-medium border border-red-200 dark:border-red-800">
                {threat_label}
              </div>
            </div>
          )}
          {content_type && (
            <div>
              <div className="flex items-center gap-2text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
                <FaFileCode className="text-xs" />
                Content Type
              </div>
              <div className="px-3 py-2 bg-gray-100 dark:bg-gray-900 rounded-lg text-sm text-gray-900 dark:text-gray-100">
                {content_type}
              </div>
            </div>
          )}
        </div>

        {/* Scan Result */}
        {scan_result?.provider && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Scan Result
            </div>
            <div className="px-3 py-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
                  {scan_result.provider}
                </span>
                <span className="text-sm text-blue-700 dark:text-blue-300">
                  {scan_result.detections} detections
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Blacklists */}
        {blacklists.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-2">
              <FaShieldAlt className="text-red-500" />
              <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">
                Blacklists
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {blacklists.map((b, idx) => (
                <span key={idx} className="px-3 py-1.5 bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-lg text-sm font-medium border border-red-200 dark:border-red-800">
                  {b}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Redirects */}
        {redirects.length > 0 && (
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              <FaExchangeAlt className="text-xs" />
              Redirects
            </div>
            <div className="space-y-2">
              {redirects.map((redirect, idx) => (
                <div key={idx} className="px-3 py-2 bg-orange-50 dark:bg-orange-900/20 rounded-lg text-sm text-orange-700 dark:text-orange-300 break-all">
                  {redirect}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Related Hashes */}
        {related_hashes.length > 0 && (
          <div>
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase mb-2">
              Related File Hashes
            </div>
            <div className="space-y-2">
              {related_hashes.map((hash, idx) => (
                <div key={idx} className="px-3 py-2 bg-gray-50 dark:bg-gray-900 rounded-lg text-xs font-mono text-gray-900 dark:text-gray-100 break-all">
                  {hash}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
