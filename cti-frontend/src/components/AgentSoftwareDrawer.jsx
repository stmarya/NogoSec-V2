
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import api from "../services/api"; 



function cx(...a) {
  return a.filter(Boolean).join(" ");
}



function uiErrorMessage(_err, fallback) {
  return fallback || "Terjadi kesalahan. Silakan coba lagi.";
}

function isAbortError(e) {
  if (e?.name === "AbortError") return true;
  if (e?.code === "ERR_CANCELED") return true;
  const msg = String(e?.message || "").toLowerCase();
  return (
    msg.includes("aborted") ||
    msg.includes("canceled") ||
    msg.includes("cancelled")
  );
}

function SevBadge({ sev }) {
  const s = (sev || "UNKNOWN").toUpperCase();
  const m = {
    CRITICAL:
      "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200 border border-red-200 dark:border-red-800",
    HIGH: "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-200 border border-orange-200 dark:border-orange-800",
    MEDIUM:
      "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200 border border-yellow-200 dark:border-yellow-800",
    LOW: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200 border border-green-200 dark:border-green-800",
    UNKNOWN:
      "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700",
    NONE: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700",
  };
  return (
    <span
      className={cx(
        "px-2 py-1 rounded-lg text-xs font-medium",
        m[s] || m.UNKNOWN
      )}
    >
      {s}
    </span>
  );
}

function SummaryCard({
  title,
  value,
  tone = "neutral",
  active = false,
  onClick,
}) {
  const toneCls =
    tone === "critical"
      ? "bg-gradient-to-br from-red-50 to-red-100/50 dark:from-red-900/40 dark:to-red-950/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-200"
      : tone === "high"
      ? "bg-gradient-to-br from-orange-50 to-orange-100/50 dark:from-orange-900/40 dark:to-orange-950/30 border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-200"
      : tone === "medium"
      ? "bg-gradient-to-br from-amber-50 to-amber-100/50 dark:from-amber-900/40 dark:to-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
      : tone === "low"
      ? "bg-gradient-to-br from-emerald-50 to-emerald-100/50 dark:from-emerald-900/40 dark:to-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
      : "bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400";

  const activeCls = active
    ? "ring-2 ring-zinc-900 dark:ring-white scale-[1.02] shadow-md"
    : "hover:scale-[1.02] hover:shadow-sm";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "relative p-3 rounded-2xl border text-left transition-all duration-200 group overflow-hidden",
        toneCls,
        activeCls
      )}
      title={`Filter by ${title}`}
    >
      <div className="relative z-10 flex flex-col items-start gap-1">
         <span className={cx(
            "text-[10px] uppercase tracking-wider font-bold opacity-70", 
            tone==="neutral" ? "text-zinc-500" : "text-current"
         )}>
            {title}
         </span>
         <span className="text-2xl font-bold tracking-tight">
            {value}
         </span>
      </div>
      
      {/* Decorative Icon BG */}
      <div className="absolute -bottom-2 -right-2 opacity-10 group-hover:opacity-20 transition-opacity rotate-[-15deg]">
         {tone === "critical" && <svg width="40" height="40" fill="currentColor" viewBox="0 0 24 24"><path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V8h2v5z"/></svg>}
         {tone === "high" && <svg width="40" height="40" fill="currentColor" viewBox="0 0 24 24"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>}
      </div>
    </button>
  );
}

function detectKev(cve) {
  return Boolean(
    cve?.known_exploited ||
      cve?.kev ||
      cve?.is_kev ||
      cve?.isKEV ||
      cve?.intel?.kev ||
      cve?.intel?.known_exploited
  );
}

function severityRank(sev) {
  const s = (sev || "UNKNOWN").toUpperCase();
  if (s === "CRITICAL") return 5;
  if (s === "HIGH") return 4;
  if (s === "MEDIUM") return 3;
  if (s === "LOW") return 2;
  if (s === "UNKNOWN") return 1;
  return 0;
}


export default function AgentSoftwareDrawer({ software, onClose }) {
  const [cves, setCves] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [activeSeverity, setActiveSeverity] = useState("");
  
  const headerLine = `${software?.publisher || software?.vendor || "Unknown Vendor"} • ${software?.name || "Unknown Product"} • ${software?.version || "Unknown Version"}`;


  // Summary aggregation
  const summary = useMemo(() => {
    const agg = { total: 0, critical: 0, high: 0, medium: 0, low: 0, kev: 0 };
    for (const c of cves || []) {
      agg.total += 1;
      const sev = (c?.severity || "UNKNOWN").toUpperCase();
      if (sev === "CRITICAL") agg.critical += 1;
      else if (sev === "HIGH") agg.high += 1;
      else if (sev === "MEDIUM") agg.medium += 1;
      else if (sev === "LOW") agg.low += 1;
      if (detectKev(c)) agg.kev += 1;
    }
    return agg;
  }, [cves]);

  const filteredCves = useMemo(() => {
    if (!activeSeverity) return cves;
    return cves.filter(c => (c.severity || "UNKNOWN").toUpperCase() === activeSeverity);
  }, [cves, activeSeverity]);

  const fetchCves = useCallback(async () => {
    if (!software?.name || !software?.version) return;
    
    setLoading(true);
    setErr("");
    
    try {
        // Use Global Search API to find CVEs for product + version
        // This emulates "Assets" drawer by finding relevant CVEs dynamically
        // Use fuzzy product matching instead of q (text search) for better accuracy
        const res = await api.get("/api/cves/search", { 
            params: { 
                product: software.name, 
                version: software.version,
                limit: 100 
            }
        });
        
        const items = res?.items || res || [];
        // Dedup and Sort
        const sorted = items.sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
        
        setCves(sorted);
    } catch (e) {

        if (isAbortError(e)) return;
        setErr(uiErrorMessage(e, "Gagal memuat CVE."));
    } finally {
        setLoading(false);
    }
  }, [software]);

  useEffect(() => {
    fetchCves();
  }, [fetchCves]);
  
  // ESC close
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);


  return (
    <div
      className="fixed inset-0 z-[9999] flex justify-end"
      role="dialog"
      aria-modal="true"
      style={{ margin: 0, padding: 0 }}
    >
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/40 backdrop-blur-sm" 
        onClick={onClose} 
      />

      {/* Drawer Panel */}
      <div className="fixed inset-y-0 right-0 w-full max-w-3xl bg-white/95 dark:bg-zinc-950/95 backdrop-blur-xl shadow-2xl border-l border-white/20 dark:border-zinc-800 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="sticky top-0 z-10 border-b border-zinc-200/50 dark:border-zinc-800/50 bg-white/50 dark:bg-zinc-950/50 backdrop-blur-md">
          <div className="px-6 py-5 flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20 shrink-0">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>
                </div>
                <div>
                  <h3 className="text-xl font-bold text-zinc-900 dark:text-white truncate">
                    {software?.name}
                  </h3>
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                     {headerLine}
                  </div>
                </div>
            </div>
            
            <button
                onClick={onClose}
                className="p-2 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-400 dark:hover:bg-red-900/30 transition-all"
            >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
          
           {/* Summary Cards */}
            <div className="px-6 pb-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <SummaryCard title="Total" value={summary.total} tone="neutral" active={!activeSeverity} onClick={() => setActiveSeverity("")} />
                  <SummaryCard title="Critical" value={summary.critical} tone="critical" active={activeSeverity==="CRITICAL"} onClick={() => setActiveSeverity("CRITICAL")} />
                  <SummaryCard title="High" value={summary.high} tone="high" active={activeSeverity==="HIGH"} onClick={() => setActiveSeverity("HIGH")} />
                  <SummaryCard title="Medium" value={summary.medium} tone="medium" active={activeSeverity==="MEDIUM"} onClick={() => setActiveSeverity("MEDIUM")} />
                  <SummaryCard title="Low" value={summary.low} tone="low" active={activeSeverity==="LOW"} onClick={() => setActiveSeverity("LOW")} />
                </div>
            </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-auto p-6 space-y-3">
             {loading && (
                  <div className="animate-pulse space-y-3">
                      {[1,2,3].map(i => <div key={i} className="h-20 bg-gray-100 dark:bg-zinc-900 rounded-xl" />)}
                  </div>
             )}
             
             {!loading && !err && filteredCves.length === 0 && (
                <div className="text-center py-10 text-zinc-500">
                    No vulnerabilities found for this software version.
                </div>
             )}

             {filteredCves.map(cve => (
                <div key={cve.id || cve.cve_id} className="p-4 rounded-xl border border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                    <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-blue-600 dark:text-blue-400 font-bold text-sm hover:underline cursor-pointer">
                                {cve.id || cve.cve_id}
                            </span>
                             <SevBadge sev={cve.severity} />
                             {detectKev(cve) && <span className="text-[10px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded uppercase">KEV</span>}
                        </div>
                        <span className="text-xs text-zinc-400 whitespace-nowrap">
                            {cve.published ? new Date(cve.published).toLocaleDateString() : ""}
                        </span>
                    </div>
                    <p className="text-sm text-zinc-600 dark:text-zinc-300 line-clamp-2">
                        {cve.summary || cve.description || "No description available."}
                    </p>
                </div>
             ))}
        </div>
        
      </div>
    </div>
  );
}
