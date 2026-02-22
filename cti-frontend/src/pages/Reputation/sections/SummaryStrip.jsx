import React, { useMemo } from "react";
import StatBar from "../../../components/reputation/StatBar";
import { FaShieldAlt, FaExclamationTriangle, FaCheckCircle, FaChevronDown, FaChevronUp } from "react-icons/fa";

function buildTitle(res) {
  const t = res?.observable?.type || "";
  const v = res?.observable?.value || "";
  const vtLabel =
    res?.reports?.find((r) => r.provider === "virustotal")?.raw?.data
      ?.attributes?.popular_threat_classification?.suggested_threat_label || "";
  const label = vtLabel
    ? `Malware – ${vtLabel}`
    : t
    ? t.toUpperCase()
    : "Reputation";
  return { label, name: v || "-" };
}

function getThreatLevel(score) {
  if (score >= 70) return { level: "CRITICAL", color: "red", icon: FaShieldAlt };
  if (score >= 40) return { level: "SUSPICIOUS", color: "orange", icon: FaExclamationTriangle };
  return { level: "SAFE", color: "green", icon: FaCheckCircle };
}

// Helper to get verdict badge color
function getVerdictColor(verdict) {
  if (verdict === "malicious") return "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800";
  if (verdict === "suspicious") return "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-800";
  if (verdict === "clean") return "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800";
  return "bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 border border-gray-200 dark:border-gray-700";
}

export default function SummaryStrip({ res, aggStats, vtStats, onResubmit }) {
  const reports = res?.reports || [];
  const [detailsExpanded, setDetailsExpanded] = React.useState(false);

  const confidence = useMemo(() => {
    const consideredReports = reports.filter(
      (r) =>
        r.ok !== false &&
        ["malicious", "suspicious", "clean"].includes(r.verdict)
    );
    if (!consideredReports.length) return null;
    const verdictFactor = (v) =>
      v === "malicious" ? 1 : v === "suspicious" ? 0.5 : 0;
    const normScore = (s, verdict) => {
      if (Number.isFinite(s)) return Math.max(0, Math.min(100, s));
      if (verdict === "malicious") return 80;
      if (verdict === "suspicious") return 50;
      return 0;
    };
    const impact = consideredReports.map(
      (r) => verdictFactor(r.verdict) * normScore(r.score, r.verdict)
    );
    return impact.reduce((a, b) => a + b, 0) / impact.length;
  }, [reports]);

  // Provider breakdown with verdicts
  const providerBreakdown = useMemo(() => {
    const validReports = reports.filter(r => r.ok !== false);
    return validReports.map(r => ({
      name: r.provider,
      verdict: r.verdict || 'unknown',
      score: Number.isFinite(r.score) ? Math.round(r.score) : null,
      link: r.link,
    }));
  }, [reports]);

  // Enhanced breakdown with provider counts
  const detailedBreakdown = useMemo(() => {
    const malicious = providerBreakdown.filter(p => p.verdict === 'malicious');
    const suspicious = providerBreakdown.filter(p => p.verdict === 'suspicious');
    const clean = providerBreakdown.filter(p => p.verdict === 'clean');
    const unknown = providerBreakdown.filter(p => !['malicious', 'suspicious', 'clean'].includes(p.verdict));

    return {
      malicious: { count: malicious.length, providers: malicious },
      suspicious: { count: suspicious.length, providers: suspicious },
      clean: { count: clean.length, providers: clean },
      unknown: { count: unknown.length, providers: unknown },
      total: providerBreakdown.length,
    };
  }, [providerBreakdown]);

  if (!res) return null;
  const { label, name } = buildTitle(res);

  // === Threat Score Computation ===
  const majority = aggStats?.malware ?? null;
  const vt = vtStats?.malware ?? null;
  const considered = aggStats?.considered ?? 0;

  let wM = 0.45,
    wC = 0.25,
    wV = vt != null ? 0.3 : 0;
  const parts = [
    { w: wM, v: majority },
    { w: wC, v: confidence },
    { w: wV, v: vt },
  ].filter((p) => p.v != null && Number.isFinite(p.v));
  const W = parts.reduce((a, p) => a + p.w, 0);
  let score = W > 0 ? parts.reduce((a, p) => a + p.w * p.v, 0) / W : 0;

  // guard rails
  if (considered < 3) score = Math.max(0, score - 10);
  if ((aggStats?.clean ?? 0) >= 40 && (aggStats?.malware ?? 0) >= 40)
    score = Math.max(0, score - 10);
  if ((aggStats?.suspicious ?? 0) >= 40 && (aggStats?.malware ?? 0) < 20)
    score = Math.max(0, score - 5);

  const maliciousScores = reports
    .filter((r) => r.verdict === "malicious" && r.ok !== false)
    .map((r) => (Number.isFinite(r.score) ? r.score : 80));
  const median = (arr) => {
    if (!arr.length) return 0;
    const s = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };
  if (
    (aggStats?.malware ?? 0) >= 70 ||
    (maliciousScores.length >= 3 && median(maliciousScores) >= 80)
  ) {
    score = Math.max(score, 70);
  }
  if (vt != null && vt >= 80 && maliciousScores.length >= 1) {
    score = Math.max(score, 75);
  }
  score = Math.max(0, Math.min(100, Math.round(score)));

  const threat = getThreatLevel(score);
  const ThreatIcon = threat.icon;

  // Calculate percentage breakdown
  const total = detailedBreakdown.total || 1;
  const breakdown = {
    malicious: Math.round((detailedBreakdown.malicious.count / total) * 100),
    suspicious: Math.round((detailedBreakdown.suspicious.count / total) * 100),
    clean: Math.round((detailedBreakdown.clean.count / total) * 100),
    notRated: Math.round((detailedBreakdown.unknown.count / total) * 100),
  };

  const colorClasses = {
    red: {
      bg: "bg-red-500",
      text: "text-red-700 dark:text-red-300",
      badge: "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800",
    },
    orange: {
      bg: "bg-orange-500",
      text: "text-orange-700 dark:text-orange-300",
      badge: "bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-800",
    },
    green: {
      bg: "bg-green-500",
      text: "text-green-700 dark:text-green-300",
      badge: "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800",
    },
  };

  const colors = colorClasses[threat.color];

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-6 py-4 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium border ${colors.badge}`}>
              <ThreatIcon className="text-xs" />
              {label}
            </div>
            <div className="mt-2 text-lg font-semibold text-gray-900 dark:text-gray-100 break-all">
              {name}
            </div>
          </div>
          <button
            onClick={onResubmit}
            className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            Resubmit
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="p-6">
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Stats Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">
                Providers
              </div>
              <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                {aggStats?.considered ?? "-"}
                <span className="text-sm font-normal text-gray-500 dark:text-gray-400">
                  /{aggStats?.totalProviders ?? "-"}
                </span>
              </div>
            </div>

            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4">
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">
                Confidence
              </div>
              <div className="text-2xl font-bold text-gray-900 dark:text-gray-100">
                {confidence ? confidence.toFixed(1) : "-"}
              </div>
            </div>

            <div className="border border-gray-200 dark:border-gray-700 rounded-lg p-4 col-span-2">
              <div className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase mb-1">
                Threat Label
              </div>
              <div className="text-base font-semibold text-gray-900 dark:text-gray-100 truncate">
                {vtStats?.threatLabel || "No specific threat identified"}
              </div>
            </div>
          </div>

          {/* Threat Score Display */}
          <div className="flex items-center justify-center">
            <div className="text-center space-y-3">
              <div className={`inline-flex items-center justify-center w-32 h-32 rounded-full ${colors.bg}`}>
                <div className="text-center text-white">
                  <div className="text-xs font-medium uppercase tracking-wide opacity-90">
                    Threat Score
                  </div>
                  <div className="text-5xl font-bold mt-1">{score}</div>
                </div>
              </div>
              <div className={`text-sm font-bold ${colors.text} uppercase tracking-wide`}>
                {threat.level}
              </div>
              {/* Progress Bar */}
              <div className="w-full max-w-[200px] mx-auto">
                <div className="h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${colors.bg} transition-all duration-500`}
                    style={{ width: `${score}%` }}
                  />
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400 mt-1 text-center">
                  {score}/100
                </div>
              </div>
            </div>
          </div>

          {/* Breakdown Bars */}
          <div className="space-y-3">
            <button
              onClick={() => setDetailsExpanded(!detailsExpanded)}
              className="w-full flex items-center justify-between text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
            >
              <span>Detection Breakdown</span>
              {detailsExpanded ? <FaChevronUp className="text-xs" /> : <FaChevronDown className="text-xs" />}
            </button>
            
            {/* Summary Bars */}
            <StatBar
              label={`MALWARE (${detailedBreakdown.malicious.count})`}
              value={breakdown.malicious}
              variant="malicious"
            />
            <StatBar
              label={`SUSPICIOUS (${detailedBreakdown.suspicious.count})`}
              value={breakdown.suspicious}
              variant="suspicious"
            />
            <StatBar 
              label={`CLEAN (${detailedBreakdown.clean.count})`} 
              value={breakdown.clean} 
              variant="clean" 
            />
            <StatBar
              label={`NOT RATED (${detailedBreakdown.unknown.count})`}
              value={breakdown.notRated}
              variant="muted"
            />

            {/* Expanded Provider Details */}
            {detailsExpanded && (
              <div className="mt-4 space-y-3 border-t border-gray-200 dark:border-gray-700 pt-3">
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase">
                  Provider Details
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {providerBreakdown.map((provider, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-2 rounded-lg bg-gray-50 dark:bg-gray-900/50 border border-gray-200 dark:border-gray-700"
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-900 dark:text-gray-100 capitalize truncate">
                          {provider.name}
                        </span>
                        {provider.link && (
                          <a
                            href={provider.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-blue-600 dark:text-blue-400 hover:underline text-xs"
                            title="View details"
                          >
                            ↗
                          </a>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {provider.score !== null && (
                          <span className="text-xs font-mono text-gray-600 dark:text-gray-400">
                            {provider.score}
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded text-xs font-bold ${getVerdictColor(provider.verdict)}`}>
                          {provider.verdict.toUpperCase()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
