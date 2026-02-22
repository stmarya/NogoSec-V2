import React, { useMemo, useState } from "react";
import { FaCheckCircle, FaExclamationTriangle, FaShieldAlt, FaQuestionCircle, FaExternalLinkAlt, FaCode } from "react-icons/fa";

function getVerdictConfig(verdict) {
  const verdictLower = String(verdict || "unknown").toLowerCase();
  
  const configs = {
    malicious: {
      icon: FaShieldAlt,
      label: "MALICIOUS",
      bgColor: "bg-red-100 dark:bg-red-900/30",
      textColor: "text-red-700 dark:text-red-300",
      borderColor: "border-red-200 dark:border-red-800",
      barColor: "bg-red-500",
    },
    suspicious: {
      icon: FaExclamationTriangle,
      label: "SUSPICIOUS",
      bgColor: "bg-orange-100 dark:bg-orange-900/30",
      textColor: "text-orange-700 dark:text-orange-300",
      borderColor: "border-orange-200 dark:border-orange-800",
      barColor: "bg-orange-500",
    },
    clean: {
      icon: FaCheckCircle,
      label: "CLEAN",
      bgColor: "bg-green-100 dark:bg-green-900/30",
      textColor: "text-green-700 dark:text-green-300",
      borderColor: "border-green-200 dark:border-green-800",
      barColor: "bg-green-500",
    },
    unknown: {
      icon: FaQuestionCircle,
      label: "UNKNOWN",
      bgColor: "bg-gray-100 dark:bg-gray-800",
      textColor: "text-gray-600 dark:text-gray-400",
      borderColor: "border-gray-200 dark:border-gray-700",
      barColor: "bg-gray-400",
    },
  };

  return configs[verdictLower] || configs.unknown;
}

export default function ProviderGrid({ reports = [], onRefresh }) {
  const [hideOffline, setHideOffline] = useState(true);
  const [openRawKey, setOpenRawKey] = useState(null);

  const filtered = useMemo(() => {
    if (!hideOffline) return reports;
    return reports.filter(
      (r) => r.ok !== false && (r.verdict || "unknown") !== "unknown"
    );
  }, [reports, hideOffline]);

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center justify-between">
          <div className="text-base font-semibold text-gray-900 dark:text-gray-100">
            Provider Detections
          </div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                checked={hideOffline}
                onChange={(e) => setHideOffline(e.target.checked)}
              />
              Hide offline/unknown
            </label>
            <button
              className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              onClick={onRefresh}
            >
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Provider List */}
      <div className="p-6 space-y-3">
        {filtered.length > 0 ? (
          filtered.map((r, idx) => {
            const status = String(r.verdict || "unknown").toLowerCase();
            const isOffline = r.ok === false;
            const config = isOffline
              ? { ...getVerdictConfig("unknown"), label: "OFFLINE" }
              : getVerdictConfig(status);

            const Icon = config.icon;
            const threatLabel =
              r.extra?.suggested_threat_label ||
              r.raw?.data?.attributes?.popular_threat_classification
                ?.suggested_threat_label ||
              null;

            const confidence = Number.isFinite(r.score)
              ? Math.max(0, Math.min(100, r.score))
              : null;

            const key = `${r.provider}-${idx}`;
            const isOpen = openRawKey === key;

            return (
              <div
                key={key}
                className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden hover:border-gray-300 dark:hover:border-gray-600 transition-colors"
              >
                {/* Provider Header */}
                <div className="p-4 bg-gray-50 dark:bg-gray-900/50">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white font-bold text-sm">
                        {r.provider?.substring(0, 2).toUpperCase() || "??"}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-gray-900 dark:text-gray-100 truncate">
                          {r.provider}
                        </div>
                        {threatLabel && (
                          <div className="text-xs text-gray-600 dark:text-gray-400 truncate">
                            {threatLabel}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 flex-shrink-0">
                      <div className={`px-3 py-1.5 rounded-lg text-xs font-bold border flex items-center gap-2 ${config.bgColor} ${config.textColor} ${config.borderColor}`}>
                        <Icon className="text-xs" />
                        {config.label}
                      </div>

                      {r.link && (
                        <a
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors flex items-center gap-1.5"
                          href={r.link}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <FaExternalLinkAlt className="text-xs" />
                          Open
                        </a>
                      )}

                      <button
                        className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors flex items-center gap-1.5"
                        onClick={() => setOpenRawKey(isOpen ? null : key)}
                      >
                        <FaCode className="text-xs" />
                        {isOpen ? "Hide" : "Raw"}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Confidence Bar */}
                <div className="px-4 pb-4 pt-2 bg-gray-50 dark:bg-gray-900/50">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-gray-700 dark:text-gray-300">
                        Confidence Score
                      </span>
                      <span className="font-bold text-gray-900 dark:text-gray-100">
                        {confidence !== null ? `${confidence.toFixed(0)}%` : "N/A"}
                      </span>
                    </div>
                    <div className="h-2.5 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${config.barColor} transition-all duration-500`}
                        style={{ width: `${confidence ?? 0}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Raw Data */}
                {isOpen && (
                  <div className="border-t border-gray-200 dark:border-gray-700 p-4 bg-gray-900 dark:bg-gray-950">
                    <pre className="text-xs text-gray-300 whitespace-pre-wrap break-words font-mono overflow-x-auto">
                      {JSON.stringify(r.raw ?? r, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="text-center py-12">
            <FaQuestionCircle className="mx-auto text-4xl text-gray-400 dark:text-gray-600 mb-3" />
            <div className="text-sm font-medium text-gray-600 dark:text-gray-400">
              No detections to show
            </div>
            <div className="text-xs text-gray-500 dark:text-gray-500 mt-1">
              Try adjusting the filters or refreshing the data
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
