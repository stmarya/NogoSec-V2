// src/utils/reputation.js
export const ringColor = (score) =>
  score >= 60 ? "#ef4444" : score >= 20 ? "#f59e0b" : "#10b981";

export const verdictTone = (label) =>
  label === "malicious"
    ? "bad"
    : label === "suspicious"
    ? "warn"
    : label === "clean"
    ? "good"
    : "muted";

export function statusTone(s) {
  if (s === "ok") return "good";
  if (s === "auth_error" || s === "server_error") return "bad";
  if (s === "rate_limited") return "warn";
  if (s === "offline") return "muted";
  if (s === "missing_key") return "info";
  return "default";
}

// Compute VT stats into percentages
export function computeVtStats(vtAttr) {
  const stats = vtAttr?.last_analysis_stats || null;
  if (!stats) return null;
  const tot =
    ["malicious", "suspicious", "undetected", "harmless"].reduce(
      (a, k) => a + (stats[k] || 0),
      0
    ) || 1;
  return {
    malware: (100 * (stats.malicious || 0)) / tot,
    suspicious: (100 * (stats.suspicious || 0)) / tot,
    clean: (100 * ((stats.undetected || 0) + (stats.harmless || 0))) / tot,
    threatLabel:
      vtAttr?.popular_threat_classification?.suggested_threat_label || null,
  };
}

export function aggregateReports(reports = []) {
  const verdictOk = new Set(["malicious", "suspicious", "clean"]);
  const usable = reports.filter((r) => {
    const v = String(r.verdict || "").toLowerCase();
    return r.ok !== false && verdictOk.has(v);
  });
  const total = usable.length;
  if (!total) return { usable, agg: null };
  let m = 0,
    s = 0,
    c = 0;
  for (const r of usable) {
    const v = String(r.verdict || "").toLowerCase();
    if (v === "malicious") m++;
    else if (v === "suspicious") s++;
    else if (v === "clean") c++;
  }
  const agg = {
    malware: (100 * m) / total,
    suspicious: (100 * s) / total,
    clean: (100 * c) / total,
    considered: total,
    totalProviders: (reports || []).length,
  };
  return { usable, agg };
}

export function sortReports(reports = []) {
  const sevRank = { malicious: 3, suspicious: 2, clean: 1, unknown: 0 };
  const arr = [...reports];
  return arr.sort((a, b) => {
    if ((a.ok === false) !== (b.ok === false)) return a.ok === false ? 1 : -1;
    const sa = sevRank[(a.verdict || "unknown").toLowerCase()] || 0;
    const sb = sevRank[(b.verdict || "unknown").toLowerCase()] || 0;
    if (sa !== sb) return sb - sa;
    return (b.score || 0) - (a.score || 0);
  });
}
