import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import api from "../../services/api";
import { agentService } from "../../services/agent";
import CveDetailDrawer from "../CveDetailDrawer";

const IS_DEV = process.env.NODE_ENV !== "production";

function cx(...a) {
  return a.filter(Boolean).join(" ");
}

function logDev(...args) {
  if (IS_DEV) console.error(...args);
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
        m[s] || m.UNKNOWN,
      )}
    >
      {s}
    </span>
  );
}

function Pill({
  children,
  color = "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200 border border-gray-200 dark:border-gray-700",
}) {
  return (
    <span className={cx("px-2 py-1 rounded-full text-xs font-medium", color)}>
      {children}
    </span>
  );
}

function InfoRow({ label, value, code = false }) {
  const isEmpty = !value || value === "-" || String(value).trim() === "";
  return (
    <div>
      <div className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">
        {label}
      </div>
      {isEmpty ? (
        <div className="text-sm text-gray-400 italic">Not specified</div>
      ) : (
        <div
          className={cx(
            "text-sm font-medium text-gray-900 dark:text-gray-100 break-all",
            code && "font-mono",
          )}
        >
          {value}
        </div>
      )}
    </div>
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
        activeCls,
      )}
      title={`Filter by ${title}`}
    >
      <div className="relative z-10 flex flex-col items-start gap-1">
        <span
          className={cx(
            "text-[10px] uppercase tracking-wider font-bold opacity-70",
            tone === "neutral" ? "text-zinc-500" : "text-current",
          )}
        >
          {title}
        </span>
        <span className="text-2xl font-bold tracking-tight">{value}</span>
      </div>

      {/* Decorative Icon BG */}
      <div className="absolute -bottom-2 -right-2 opacity-10 group-hover:opacity-20 transition-opacity rotate-[-15deg]">
        {tone === "critical" && (
          <svg width="40" height="40" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V8h2v5z" />
          </svg>
        )}
        {tone === "high" && (
          <svg width="40" height="40" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z" />
          </svg>
        )}
      </div>
    </button>
  );
}

function formatDate(d) {
  if (!d) return "";
  try {
    const dt = typeof d === "string" ? new Date(d) : d;
    if (Number.isNaN(dt.getTime())) return "";
    return dt.toLocaleDateString();
  } catch {
    return "";
  }
}

function detectKev(cve) {
  return Boolean(
    cve?.known_exploited ||
    cve?.kev ||
    cve?.is_kev ||
    cve?.isKEV ||
    cve?.intel?.kev ||
    cve?.intel?.known_exploited,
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

function calcRisk(asset) {
  const s = asset?.cve_stats || {};
  const sevScore =
    3 * (s.critical || 0) + 2 * (s.high || 0) + 1 * (s.medium || 0);
  const kev = asset?.has_kev || s.kev || s.known_exploited ? 1 : 0;
  const exposure =
    asset?.internet_facing || asset?.exposure === "Internet" ? 1 : 0;

  const crit = String(asset?.criticality || "").toLowerCase();
  const business = crit === "high" ? 1 : crit === "medium" ? 0.5 : 0.2;

  const ageNorm = Math.min(1, (asset?.oldest_cve_days || 0) / 90);
  const patchMitigation =
    String(asset?.patch_status || "").toLowerCase() === "up-to-date" ? 0.5 : 0;

  const raw =
    0.4 * Math.min(1, sevScore / 6) +
    0.2 * kev +
    0.15 * exposure +
    0.1 * ageNorm +
    0.15 * business -
    0.1 * patchMitigation;

  return Math.max(0, Math.min(100, Math.round(raw * 100)));
}

function riskLabel(r) {
  if (r >= 80)
    return {
      text: "High",
      cls: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200 border border-red-200 dark:border-red-800",
    };
  if (r >= 50)
    return {
      text: "Medium",
      cls: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200 border border-yellow-200 dark:border-yellow-800",
    };
  return {
    text: "Low",
    cls: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200 border border-green-200 dark:border-green-800",
  };
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}

export default function AssetDetailDrawer({ asset, onClose }) {
  const [searchParams] = useSearchParams();

  // Ambil global time range dari URL Assets page
  const globalStart = (searchParams.get("start") || "").trim();
  const globalEnd = (searchParams.get("end") || "").trim();

  const [tab, setTab] = useState("vulns");

  const [cves, setCves] = useState([]);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);

  // Severity filter hanya dari cards (single select)
  const [activeSeverity, setActiveSeverity] = useState("");
  const [selectedCve, setSelectedCve] = useState(null);
  const [toast, setToast] = useState("");

  // === Agent data (software, network, agent info) ===
  const [agentData, setAgentData] = useState(null); // null = not loaded, {} = no agent
  const [agentLoading, setAgentLoading] = useState(false);
  const [swSearch, setSwSearch] = useState("");

  // === Manual Agent Linking ===
  const [agentsList, setAgentsList] = useState([]);
  const [showLinkSelect, setShowLinkSelect] = useState(false);
  const [linkingAgentId, setLinkingAgentId] = useState("");
  const [isLinking, setIsLinking] = useState(false);

  const fetchAgentsList = useCallback(async () => {
    try {
      const data = await agentService.getAll();
      setAgentsList(data || []);
    } catch (e) {
      console.error("Failed to fetch agents for linking", e);
    }
  }, []);

  const handleLinkAgent = async () => {
    if (!linkingAgentId) return;
    setIsLinking(true);
    try {
      await api.assets.linkAgent(asset.id, linkingAgentId);
      setToast("Agent linked successfully");
      setShowLinkSelect(false);
      setLinkingAgentId("");
      fetchAgentData(); // refresh agent data
    } catch (e) {
      setErr(e?.message || "Failed to link agent");
    } finally {
      setIsLinking(false);
    }
  };

  const handleUnlinkAgent = async () => {
    if (!window.confirm("Are you sure you want to unlink this agent?")) return;
    setIsLinking(true);
    try {
      await api.assets.linkAgent(asset.id, null);
      setToast("Agent unlinked");
      fetchAgentData();
    } catch (e) {
      setErr(e?.message || "Failed to unlink agent");
    } finally {
      setIsLinking(false);
    }
  };

  const fetchAgentData = useCallback(async () => {
    if (!asset?.id) return;
    setAgentLoading(true);
    try {
      const res = await api.get(`/api/assets/${asset.id}/agent-data`);
      setAgentData(res || {});
    } catch {
      setAgentData({}); // silently fail — no agent linked
    } finally {
      setAgentLoading(false);
    }
  }, [asset?.id]);

  useEffect(() => {
    fetchAgentData();
  }, [fetchAgentData]);

  // Filtered software list for search
  const filteredSoftware = useMemo(() => {
    const items = agentData?.software || [];
    if (!swSearch.trim()) return items;
    const q = swSearch.toLowerCase();
    return items.filter(
      (s) =>
        (s.name || "").toLowerCase().includes(q) ||
        (s.vendor || "").toLowerCase().includes(q) ||
        (s.version || "").toLowerCase().includes(q),
    );
  }, [agentData, swSearch]);

  const abortRef = useRef(null);
  const toastTimerRef = useRef(null);

  const skipNextFetchRef = useRef(false);

  const risk = useMemo(() => calcRisk(asset), [asset]);
  const riskMeta = useMemo(() => riskLabel(risk), [risk]);

  const exposure =
    asset?.internet_facing || asset?.exposure === "Internet"
      ? "Internet"
      : "Internal";

  const eolText = asset?.eol_date
    ? new Date(asset.eol_date).toLocaleDateString()
    : asset?.eol || asset?.eos
      ? "EOL"
      : "-";

  const headerLine = useMemo(() => {
    const v = asset?.vendor || "-";
    const p = asset?.product || "-";
    const ver = asset?.version || "-";
    return `${v} • ${p} • ${ver}`;
  }, [asset]);

  const doToast = useCallback((t) => {
    setToast(t);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(""), 1600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const buildSummaryText = useCallback(() => {
    const name = asset?.name || "Asset";
    const vendor = asset?.vendor || "-";
    const product = asset?.product || "-";
    const version = asset?.version || "-";
    const env = asset?.environment || "-";
    const crit = asset?.criticality || "-";
    const own = asset?.owner || "-";
    const exp = exposure;

    const stats = asset?.cve_stats || {};
    const totalC = stats.total ?? asset?.cve_count ?? total ?? 0;
    const cCrit = stats.critical ?? 0;
    const cHigh = stats.high ?? 0;
    const cMed = stats.medium ?? 0;
    const cLow = stats.low ?? 0;
    const kev = stats.kev ?? (asset?.has_kev ? 1 : 0);

    return [
      `Asset: ${name}`,
      `Vendor/Product/Version: ${vendor} / ${product} / ${version}`,
      `Environment: ${env}`,
      `Criticality: ${crit}`,
      `Exposure: ${exp}`,
      `Owner: ${own}`,
      `Risk: ${risk} (${riskMeta.text})`,
      `CVE Summary: total=${totalC}, critical=${cCrit}, high=${cHigh}, medium=${cMed}, low=${cLow}, kev=${kev}`,
      globalStart || globalEnd
        ? `Range: ${globalStart || "-"} → ${globalEnd || "-"}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  }, [asset, exposure, risk, riskMeta, total, globalStart, globalEnd]);

  const fetchCves = useCallback(
    async (signal) => {
      if (!asset?.id) return;

      setLoading(true);
      setErr("");

      try {
        const res = await api.assets.cves(
          asset.id,
          {
            page,
            size,
            severity: activeSeverity,
          },
          { signal },
        );

        const items = Array.isArray(res) ? res : (res?.items ?? []);
        const totalCount = Array.isArray(res)
          ? items.length
          : Number(res?.total ?? items.length);

        const sorted = [...items].sort((a, b) => {
          const aSev = severityRank(a?.severity);
          const bSev = severityRank(b?.severity);
          if (bSev !== aSev) return bSev - aSev;

          const aDt =
            new Date(a?.published_date || a?.published || 0).getTime() || 0;
          const bDt =
            new Date(b?.published_date || b?.published || 0).getTime() || 0;
          return bDt - aDt;
        });

        setCves(sorted);
        setTotal(totalCount);
      } catch (e) {
        if (isAbortError(e)) return;
        logDev("[AssetDetailDrawer] fetchCves error:", e);
        setErr(uiErrorMessage(e, "Gagal memuat CVE untuk asset ini."));
        setCves([]);
        setTotal(0);
      } finally {
        setLoading(false);
      }
    },
    [asset?.id, page, size, activeSeverity],
  );

  const startFetch = useCallback(() => {
    if (!asset?.id) return;
    try {
      abortRef.current?.abort?.();
    } catch {}
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    fetchCves(ctrl.signal);
  }, [asset?.id, fetchCves]);

  const retryFetch = useCallback(() => {
    startFetch();
  }, [startFetch]);

  // initial load / asset change (reset state)
  useEffect(() => {
    if (!asset?.id) return;

    setTab("vulns");
    setPage(1);
    setSize(10);
    setActiveSeverity("");
    setErr("");
    setCves([]);
    setTotal(0);

    // prevent the second effect from firing immediately due to state resets
    skipNextFetchRef.current = true;

    startFetch();

    return () => {
      try {
        abortRef.current?.abort?.();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset?.id]);

  // refetch on paging / filters / range change
  useEffect(() => {
    if (!asset?.id) return;
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    startFetch();
  }, [asset?.id, page, size, activeSeverity, startFetch]);

  // ESC close
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const summary = useMemo(() => {
    const stats = asset?.cve_stats || null;
    if (stats && (stats.total != null || stats.critical != null)) {
      return {
        total: Number(stats.total ?? asset?.cve_count ?? 0),
        critical: Number(stats.critical ?? 0),
        high: Number(stats.high ?? 0),
        medium: Number(stats.medium ?? 0),
        low: Number(stats.low ?? 0),
        kev: Number(stats.kev ?? (asset?.has_kev ? 1 : 0)),
      };
    }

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
  }, [asset, cves]);

  const pageItems = useMemo(() => cves, [cves]);

  const canPrev = page > 1;
  const canNext = page * size < total;

  const handleCopySummary = useCallback(async () => {
    const ok = await copyToClipboard(buildSummaryText());
    doToast(ok ? "Summary disalin." : "Gagal menyalin.");
  }, [buildSummaryText, doToast]);

  const handleRefresh = useCallback(async () => {
    if (!asset?.id) return;

    setLoading(true);
    setErr("");

    try {
      if (typeof api?.assets?.refreshVulns === "function") {
        await api.assets.refreshVulns(asset, {
          notify: false,
          timeoutMs: 60000,
        });
      } else if (typeof api?.post === "function") {
        await api.post(
          `/api/assets/${encodeURIComponent(asset.id)}/refresh-vulns?notify=false`,
          null,
          { timeoutMs: 60000 },
        );
      } else {
        doToast("Refresh endpoint belum tersambung.");
        return;
      }

      doToast("Refresh berhasil. Memuat ulang CVE…");
      retryFetch();
    } catch (e) {
      if (isAbortError(e)) return;
      logDev("[AssetDetailDrawer] refresh error:", e);
      setErr(uiErrorMessage(e, "Gagal refresh CVE untuk asset ini."));
    } finally {
      setLoading(false);
    }
  }, [asset, retryFetch, doToast]);

  const clickSeverity = useCallback((sev) => {
    const up = (sev || "").toUpperCase();
    setPage(1);
    setActiveSeverity((prev) => (prev === up ? "" : up));
  }, []);

  const isActive = useCallback(
    (sev) => activeSeverity === (sev || "").toUpperCase(),
    [activeSeverity],
  );

  const isTotalActive = useMemo(() => !activeSeverity, [activeSeverity]);

  const activeFilterText = useMemo(() => {
    if (!activeSeverity) return "Filter: (none)";
    return `Filter: ${activeSeverity}`;
  }, [activeSeverity]);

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
        {/* Sticky Header with Glass Effect */}
        <div className="sticky top-0 z-10 border-b border-zinc-200/50 dark:border-zinc-800/50 bg-white/50 dark:bg-zinc-950/50 backdrop-blur-md">
          {/* Top Bar: Title & Actions */}
          <div className="px-6 py-5 flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1 space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20 shrink-0">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <rect
                      x="2"
                      y="3"
                      width="20"
                      height="14"
                      rx="2"
                      ry="2"
                    ></rect>
                    <line x1="8" y1="21" x2="16" y2="21"></line>
                    <line x1="12" y1="17" x2="12" y2="21"></line>
                  </svg>
                </div>
                <div>
                  <h3 className="text-xl font-bold text-zinc-900 dark:text-white tracking-tight leading-tight truncate">
                    {asset?.name || "Asset Details"}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                    <span>{headerLine}</span>
                  </div>
                </div>
              </div>

              {/* Badges / Metadata Row */}
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold ring-1 ring-inset ${
                    riskMeta.text === "High"
                      ? "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-900/20 dark:text-red-400 dark:ring-red-900/40"
                      : riskMeta.text === "Medium"
                        ? "bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-900/20 dark:text-orange-400 dark:ring-orange-900/40"
                        : "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-900/20 dark:text-emerald-400 dark:ring-emerald-900/40"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${riskMeta.text === "High" ? "bg-red-500" : riskMeta.text === "Medium" ? "bg-orange-500" : "bg-emerald-500"}`}
                  ></span>
                  Risk {risk}
                </span>

                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium ring-1 ring-inset ${
                    exposure === "Internet"
                      ? "bg-indigo-50 text-indigo-700 ring-indigo-700/10 dark:bg-indigo-900/20 dark:text-indigo-400 dark:ring-indigo-700/30"
                      : "bg-zinc-100 text-zinc-700 ring-zinc-500/10 dark:bg-zinc-800/50 dark:text-zinc-400 dark:ring-zinc-700/30"
                  }`}
                >
                  {exposure === "Internet" ? "Internet-Facing" : "Internal"}
                </span>

                {asset?.has_kev && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20 dark:bg-rose-900/20 dark:text-rose-400 dark:ring-rose-900/40 animate-pulse">
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="currentColor"
                    >
                      <path d="M12 2L1 21h22L12 2zm0 3.99L19.53 19H4.47L12 5.99zM11 16h2v2h-2zm0-6h2v4h-2z" />
                    </svg>
                    KEV
                  </span>
                )}

                {/* Agent status badge */}
                {agentLoading ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-100 text-zinc-500 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700">
                    <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse"></span>
                    Agent…
                  </span>
                ) : showLinkSelect ? (
                  <div className="flex items-center gap-2">
                    <select
                      value={linkingAgentId}
                      onChange={(e) => setLinkingAgentId(e.target.value)}
                      className="text-xs bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 rounded-md px-2 py-1 flex-1 min-w-[150px]"
                      disabled={isLinking}
                    >
                      <option value="">Select Agent...</option>
                      {agentsList.map((a) => (
                        <option
                          key={a.id || a.agent_id}
                          value={a.id || a.agent_id}
                        >
                          {a.hostname} {a.ip_address ? `(${a.ip_address})` : ""}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={handleLinkAgent}
                      disabled={!linkingAgentId || isLinking}
                      className="px-2 py-1 text-xs font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isLinking ? "..." : "Link"}
                    </button>
                    <button
                      onClick={() => setShowLinkSelect(false)}
                      disabled={isLinking}
                      className="px-2 py-1 text-xs font-medium bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 rounded-md hover:bg-zinc-300 dark:hover:bg-zinc-700"
                    >
                      Cancel
                    </button>
                  </div>
                ) : agentData?.agent ? (
                  <div className="flex items-center gap-1">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium ring-1 ring-inset cursor-pointer ${
                        agentData.agent.status === "active"
                          ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-900/20 dark:text-emerald-400 dark:ring-emerald-900/40"
                          : "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-900/20 dark:text-red-400 dark:ring-red-900/40"
                      }`}
                      onClick={() => setTab("software")}
                      title={`Agent ${agentData.agent.hostname} — click to view software`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          agentData.agent.status === "active"
                            ? "bg-emerald-500"
                            : "bg-red-500"
                        }`}
                      ></span>
                      Agent{" "}
                      {agentData.agent.status === "active"
                        ? "Online"
                        : "Offline"}
                      {agentData.auto_matched && (
                        <span className="opacity-60 ml-1">(auto)</span>
                      )}
                    </span>

                    {/* Unlink button if manually linked or even if auto-matched (to force override) */}
                    <button
                      onClick={handleUnlinkAgent}
                      disabled={isLinking}
                      className="p-1 text-zinc-400 hover:text-red-500 dark:hover:text-red-400 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                      title="Unlink Agent"
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                      </svg>
                    </button>
                  </div>
                ) : agentData !== null ? (
                  <span
                    onClick={() => {
                      fetchAgentsList();
                      setShowLinkSelect(true);
                    }}
                    className="cursor-pointer hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-900/20 dark:hover:text-blue-400 inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-zinc-100 text-zinc-500 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:ring-zinc-700 transition-colors"
                    title="Click to manually link an agent"
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                    </svg>
                    Link Agent
                  </span>
                ) : null}

                {(globalStart || globalEnd) && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800/50 ring-1 ring-inset ring-zinc-200 dark:ring-zinc-800">
                    <svg
                      width="10"
                      height="10"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect
                        x="3"
                        y="4"
                        width="18"
                        height="18"
                        rx="2"
                        ry="2"
                      ></rect>
                      <line x1="16" y1="2" x2="16" y2="6"></line>
                      <line x1="8" y1="2" x2="8" y2="6"></line>
                      <line x1="3" y1="10" x2="21" y2="10"></line>
                    </svg>
                    {globalStart || "Start"} → {globalEnd || "End"}
                  </span>
                )}
              </div>
            </div>

            {/* Actions: Clean Icon Buttons */}
            <div className="flex items-center gap-1">
              <button
                onClick={handleCopySummary}
                className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-all"
                title="Copy Summary"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
              </button>
              <button
                onClick={handleRefresh}
                disabled={loading}
                className={`p-2 rounded-lg text-zinc-500 hover:text-blue-600 hover:bg-blue-50 dark:text-zinc-400 dark:hover:text-blue-400 dark:hover:bg-blue-900/30 transition-all ${loading ? "animate-spin" : ""}`}
                title="Refresh Vulnerabilities"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M23 4v6h-6"></path>
                  <path d="M1 20v-6h6"></path>
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                </svg>
              </button>
              <div className="w-px h-6 bg-zinc-200 dark:bg-zinc-800 mx-1"></div>
              <button
                onClick={onClose}
                className="p-2 rounded-lg text-zinc-500 hover:text-red-600 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-400 dark:hover:bg-red-900/30 transition-all"
                title="Close Drawer"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>
          </div>

          {/* Modern Segmented Tabs */}
          <div className="px-6 pb-4">
            <div className="flex flex-wrap p-1 gap-1 bg-zinc-100/80 dark:bg-zinc-900/80 rounded-xl backdrop-blur-sm">
              {[
                {
                  id: "vulns",
                  label: "Vulnerabilities",
                  icon: (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    </svg>
                  ),
                },
                {
                  id: "info",
                  label: "Asset Info",
                  icon: (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <circle cx="12" cy="12" r="10"></circle>
                      <line x1="12" y1="16" x2="12" y2="12"></line>
                      <line x1="12" y1="8" x2="12.01" y2="8"></line>
                    </svg>
                  ),
                },
                {
                  id: "software",
                  label:
                    agentData?.software?.length != null
                      ? `Software (${agentData.software.length})`
                      : "Software",
                  icon: (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect x="2" y="3" width="20" height="14" rx="2"></rect>
                      <line x1="8" y1="21" x2="16" y2="21"></line>
                      <line x1="12" y1="17" x2="12" y2="21"></line>
                    </svg>
                  ),
                },
                {
                  id: "network",
                  label:
                    agentData?.network?.length != null
                      ? `Network (${agentData.network.length})`
                      : "Network",
                  icon: (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <circle cx="12" cy="5" r="3"></circle>
                      <circle cx="5" cy="19" r="3"></circle>
                      <circle cx="19" cy="19" r="3"></circle>
                      <line x1="12" y1="8" x2="5" y2="16"></line>
                      <line x1="12" y1="8" x2="19" y2="16"></line>
                    </svg>
                  ),
                },
                {
                  id: "actions",
                  label: "Actions",
                  icon: (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <circle cx="12" cy="12" r="10"></circle>
                      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"></polygon>
                    </svg>
                  ),
                },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`
                         flex-1 flex items-center justify-center gap-2 py-2 text-sm font-medium rounded-lg transition-all duration-200
                         ${
                           tab === item.id
                             ? "bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/5"
                             : "text-zinc-500 dark:text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-black/5 dark:hover:bg-white/5"
                         }
                      `}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Toast */}
        {toast ? (
          <div className="px-4 pt-3">
            <div className="p-3 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 shadow-sm text-sm">
              {toast}
            </div>
          </div>
        ) : null}

        {/* Body */}
        <div className="flex-1 overflow-auto">
          {err && (
            <div className="m-4 p-3 rounded-xl bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200 border border-red-200 dark:border-red-800">
              <div className="font-medium">Gagal memuat data</div>
              <div className="text-sm mt-1 break-words">{err}</div>
              <div className="mt-3 flex items-center gap-2">
                <button
                  onClick={retryFetch}
                  className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-800 hover:bg-red-100/60 dark:hover:bg-red-900/30 text-sm"
                >
                  Coba Lagi
                </button>
                <button
                  onClick={() => setErr("")}
                  className="px-3 py-2 rounded-xl border border-red-200 dark:border-red-800 hover:bg-red-100/60 dark:hover:bg-red-900/30 text-sm"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* TAB: VULNS */}
          {tab === "vulns" ? (
            <div>
              {/* Summary strip (severity filter) */}
              <div className="p-4 border-b border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <SummaryCard
                    title="All Vulns"
                    value={summary.total}
                    tone="neutral"
                    active={isTotalActive}
                    onClick={() => {
                      setPage(1);
                      setActiveSeverity("");
                    }}
                  />
                  <SummaryCard
                    title="Critical"
                    value={summary.critical}
                    tone="critical"
                    active={isActive("CRITICAL")}
                    onClick={() => clickSeverity("CRITICAL")}
                  />
                  <SummaryCard
                    title="High"
                    value={summary.high}
                    tone="high"
                    active={isActive("HIGH")}
                    onClick={() => clickSeverity("HIGH")}
                  />
                  <SummaryCard
                    title="Medium"
                    value={summary.medium}
                    tone="medium"
                    active={isActive("MEDIUM")}
                    onClick={() => clickSeverity("MEDIUM")}
                  />
                  <SummaryCard
                    title="Low"
                    value={summary.low}
                    tone="low"
                    active={isActive("LOW")}
                    onClick={() => clickSeverity("LOW")}
                  />
                  <SummaryCard
                    title="KEV"
                    value={summary.kev}
                    tone="critical"
                    active={false}
                    onClick={() =>
                      doToast("Filter KEV (only_kev) coming soon.")
                    }
                  />
                </div>

                <div className="mt-3 flex items-center justify-between">
                  <div className="text-xs text-zinc-500">
                    Showing {cves.length} of {total} vulnerabilities
                  </div>
                  {activeFilterText !== "Filter: (none)" && (
                    <button
                      onClick={() => setActiveSeverity("")}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Clear Filter
                    </button>
                  )}
                </div>
              </div>

              {/* List */}
              <div className="min-h-[260px]">
                {loading ? (
                  <div className="p-6">
                    <div className="animate-pulse space-y-3">
                      {[...Array(6)].map((_, i) => (
                        <div
                          key={i}
                          className="h-16 rounded-2xl bg-gray-100 dark:bg-gray-900 border border-gray-200 dark:border-gray-800"
                        />
                      ))}
                    </div>
                  </div>
                ) : err ? (
                  <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                    Tidak bisa menampilkan CVE karena request gagal.
                  </div>
                ) : pageItems?.length === 0 ? (
                  <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                    Tidak ada CVE cocok.
                  </div>
                ) : (
                  <ul className="divide-y dark:divide-gray-800">
                    {pageItems.map((cve) => {
                      const id = cve?.id || cve?.cve_id || "-";
                      const sev = (cve?.severity || "UNKNOWN").toUpperCase();
                      const kev = detectKev(cve);
                      const cvss =
                        typeof cve?.cvss_score === "number"
                          ? cve.cvss_score
                          : typeof cve?.cvssScore === "number"
                            ? cve.cvssScore
                            : null;
                      const pub = cve?.published_date || cve?.published || null;

                      const isCrit = sev === "CRITICAL";
                      const isHigh = sev === "HIGH";
                      const isKev = kev;
                      const isPriority = isCrit || isHigh || isKev;

                      return (
                        <li
                          key={id}
                          onClick={() => setSelectedCve(cve)}
                          className={cx(
                            "relative p-4 transition-colors border-b last:border-0 dark:border-zinc-800 cursor-pointer group",
                            isPriority
                              ? "bg-red-50/40 hover:bg-red-50 dark:bg-red-900/10 dark:hover:bg-red-900/20"
                              : "hover:bg-zinc-50 dark:hover:bg-zinc-900",
                          )}
                        >
                          {isPriority && (
                            <div className="absolute left-0 top-0 bottom-0 w-[3px] bg-red-500 rounded-l-md" />
                          )}
                          <div className="flex items-start justify-between gap-3 pl-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={cx(
                                    "font-mono font-semibold truncate group-hover:underline",
                                    isPriority
                                      ? "text-red-700 dark:text-red-400"
                                      : "text-zinc-900 dark:text-zinc-100",
                                  )}
                                >
                                  {id}
                                </span>
                                <SevBadge sev={sev} />
                                {kev ? (
                                  <Pill color="bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-200 border border-red-200 dark:border-red-800">
                                    KEV
                                  </Pill>
                                ) : null}
                                {cvss != null ? (
                                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded">
                                    CVSS {cvss}
                                  </span>
                                ) : null}
                                {pub ? (
                                  <span className="text-xs text-zinc-400 dark:text-zinc-500">
                                    {formatDate(pub)}
                                  </span>
                                ) : null}
                              </div>

                              <p className="text-sm text-zinc-600 dark:text-zinc-300 mt-2 line-clamp-2 leading-relaxed">
                                {cve?.description || cve?.summary || "-"}
                              </p>

                              {/* Quick solution suggestion if available */}
                              {cve?.solution && (
                                <div className="mt-2 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                                  <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                  >
                                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                  </svg>
                                  <span>Solution available</span>
                                </div>
                              )}
                            </div>
                            <div className="shrink-0 self-center">
                              <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                className="text-zinc-300 dark:text-zinc-600 group-hover:text-zinc-500"
                              >
                                <path
                                  d="M9 18l6-6-6-6"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          ) : null}

          {/* TAB: INFO */}
          {tab === "info" ? (
            <div className="p-6 space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Identity Card */}
                <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 backdrop-blur-sm">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 mb-4 uppercase tracking-wider">
                    <svg
                      width="16"
                      height="16"
                      className="text-blue-500"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                      <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                    Identity
                  </h4>
                  <div className="space-y-4">
                    <InfoRow label="Asset Name" value={asset?.name} />
                    <InfoRow label="Asset ID" value={asset?.id} code />
                    <InfoRow label="Vendor" value={asset?.vendor} />
                    <InfoRow label="Product" value={asset?.product} />
                    <InfoRow label="Version" value={asset?.version} />
                  </div>
                </div>

                {/* Context Card */}
                <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 backdrop-blur-sm">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 mb-4 uppercase tracking-wider">
                    <svg
                      width="16"
                      height="16"
                      className="text-purple-500"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect
                        x="2"
                        y="3"
                        width="20"
                        height="14"
                        rx="2"
                        ry="2"
                      ></rect>
                      <line x1="8" y1="21" x2="16" y2="21"></line>
                      <line x1="12" y1="17" x2="12" y2="21"></line>
                    </svg>
                    Context & Location
                  </h4>
                  <div className="space-y-4">
                    <InfoRow label="Environment" value={asset?.environment} />
                    <InfoRow label="Category" value={asset?.category} />
                    <InfoRow label="Operating System" value={asset?.os} />
                    <InfoRow label="Owner" value={asset?.owner} />
                    <InfoRow label="Department" value={asset?.department} />
                  </div>
                </div>

                {/* Security Card */}
                <div className="p-5 rounded-2xl bg-zinc-50/50 dark:bg-zinc-900/30 border border-zinc-200 dark:border-zinc-800 backdrop-blur-sm md:col-span-2">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 mb-4 uppercase tracking-wider">
                    <svg
                      width="16"
                      height="16"
                      className="text-red-500"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
                    </svg>
                    Security Profile
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <InfoRow label="Criticality" value={asset?.criticality} />
                    <InfoRow label="Exposure" value={exposure} />
                    <InfoRow
                      label="Internet Facing"
                      value={asset?.internet_facing ? "Yes" : "No"}
                    />
                    <InfoRow label="EOL Status" value={eolText} />
                    <InfoRow label="Patch Status" value={asset?.patch_status} />
                    <InfoRow label="Agent Status" value={asset?.agent_status} />
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* TAB: SOFTWARE */}
          {tab === "software" ? (
            <div className="p-4 space-y-3">
              {/* Agent info banner */}
              {agentData?.agent && (
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
                  <span
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${agentData.agent.status === "active" ? "bg-emerald-500" : "bg-red-500"}`}
                  ></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {agentData.agent.hostname}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {agentData.agent.os_type}
                      {agentData.agent.os_version
                        ? ` ${agentData.agent.os_version}`
                        : ""}
                      {agentData.agent.ip_address
                        ? ` · ${agentData.agent.ip_address}`
                        : ""}
                      {agentData.agent.last_seen
                        ? ` · Last seen ${new Date(agentData.agent.last_seen).toLocaleString()}`
                        : ""}
                    </div>
                  </div>
                  {agentData.auto_matched && (
                    <span className="text-xs text-zinc-400 dark:text-zinc-500 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 rounded-md flex-shrink-0">
                      Auto-matched
                    </span>
                  )}
                </div>
              )}

              {/* No agent state */}
              {agentLoading ? (
                <div className="py-12 text-center">
                  <div className="animate-pulse space-y-2 px-6">
                    {[...Array(5)].map((_, i) => (
                      <div
                        key={i}
                        className="h-10 rounded-lg bg-zinc-100 dark:bg-zinc-900"
                      />
                    ))}
                  </div>
                </div>
              ) : !agentData?.agent ? (
                <div className="py-14 text-center space-y-2">
                  <svg
                    className="mx-auto text-zinc-300 dark:text-zinc-700"
                    width="40"
                    height="40"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <rect x="2" y="3" width="20" height="14" rx="2"></rect>
                    <line x1="8" y1="21" x2="16" y2="21"></line>
                    <line x1="12" y1="17" x2="12" y2="21"></line>
                  </svg>
                  <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    No agent linked to this asset
                  </p>
                  <p className="text-xs text-zinc-400 dark:text-zinc-500 mb-4">
                    Deploy an agent with hostname matching{" "}
                    <span className="font-mono font-semibold">
                      {asset?.name}
                    </span>{" "}
                    to see installed software
                  </p>
                  <button
                    onClick={() => {
                      fetchAgentsList();
                      setShowLinkSelect(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 rounded-lg transition-colors"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                    </svg>
                    Link Agent Manually
                  </button>
                </div>
              ) : agentData.software.length === 0 ? (
                <div className="py-14 text-center space-y-2">
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    No software inventory available yet.
                  </p>
                  <p className="text-xs text-zinc-400 dark:text-zinc-500">
                    The agent may not have completed a full scan.
                  </p>
                </div>
              ) : (
                <>
                  {/* Search */}
                  <div className="relative">
                    <svg
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <circle cx="11" cy="11" r="8"></circle>
                      <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                    </svg>
                    <input
                      type="text"
                      placeholder="Search software…"
                      value={swSearch}
                      onChange={(e) => setSwSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                    {swSearch && (
                      <button
                        onClick={() => setSwSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <line x1="18" y1="6" x2="6" y2="18"></line>
                          <line x1="6" y1="6" x2="18" y2="18"></line>
                        </svg>
                      </button>
                    )}
                  </div>

                  <div className="text-xs text-zinc-400 dark:text-zinc-500 px-1">
                    Showing {filteredSoftware.length} of{" "}
                    {agentData.software.length} packages
                  </div>

                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                    <div className="grid grid-cols-12 gap-2 px-3 py-2 bg-zinc-50 dark:bg-zinc-900/70 border-b border-zinc-200 dark:border-zinc-800">
                      <div className="col-span-5 text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                        Name
                      </div>
                      <div className="col-span-3 text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                        Vendor
                      </div>
                      <div className="col-span-4 text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                        Version
                      </div>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60 max-h-[420px] overflow-y-auto">
                      {filteredSoftware.length === 0 ? (
                        <div className="px-3 py-6 text-center text-sm text-zinc-400">
                          No results for &ldquo;{swSearch}&rdquo;
                        </div>
                      ) : (
                        filteredSoftware.map((sw, idx) => (
                          <div
                            key={idx}
                            className="grid grid-cols-12 gap-2 px-3 py-2.5 hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40 transition-colors"
                          >
                            <div className="col-span-5 min-w-0">
                              <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate block">
                                {sw.name}
                              </span>
                            </div>
                            <div className="col-span-3 min-w-0 flex items-center">
                              <span className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                {sw.vendor || "—"}
                              </span>
                            </div>
                            <div className="col-span-4 flex items-center">
                              <span className="text-xs font-mono text-zinc-600 dark:text-zinc-300 truncate">
                                {sw.version || "—"}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {/* TAB: NETWORK */}
          {tab === "network" ? (
            <div className="p-4 space-y-3">
              {/* Agent info banner */}
              {agentData?.agent && (
                <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
                  <span
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${agentData.agent.status === "active" ? "bg-emerald-500" : "bg-red-500"}`}
                  ></span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {agentData.agent.hostname}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Agent v{agentData.agent.agent_version || "?"} ·{" "}
                      {agentData.agent.platform ||
                        agentData.agent.os_type ||
                        "Unknown OS"}
                    </div>
                  </div>
                </div>
              )}

              {agentLoading ? (
                <div className="py-12 text-center">
                  <div className="animate-pulse space-y-3 px-6">
                    {[...Array(3)].map((_, i) => (
                      <div
                        key={i}
                        className="h-20 rounded-xl bg-zinc-100 dark:bg-zinc-900"
                      />
                    ))}
                  </div>
                </div>
              ) : !agentData?.agent ? (
                <div className="py-14 text-center space-y-2">
                  <svg
                    className="mx-auto text-zinc-300 dark:text-zinc-700"
                    width="40"
                    height="40"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <circle cx="12" cy="5" r="3"></circle>
                    <circle cx="5" cy="19" r="3"></circle>
                    <circle cx="19" cy="19" r="3"></circle>
                    <line x1="12" y1="8" x2="5" y2="16"></line>
                    <line x1="12" y1="8" x2="19" y2="16"></line>
                  </svg>
                  <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    No agent linked to this asset
                  </p>
                  <p className="text-xs text-zinc-400 dark:text-zinc-500 mb-4">
                    Deploy an agent with hostname{" "}
                    <span className="font-mono font-semibold">
                      {asset?.name}
                    </span>{" "}
                    to see network interfaces
                  </p>
                  <button
                    onClick={() => {
                      fetchAgentsList();
                      setShowLinkSelect(true);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    }}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 rounded-lg transition-colors"
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                    </svg>
                    Link Agent Manually
                  </button>
                </div>
              ) : agentData.network.length === 0 ? (
                <div className="py-14 text-center space-y-2">
                  <p className="text-sm text-zinc-500 dark:text-zinc-400">
                    No network interface data available.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {agentData.network.map((iface, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden"
                    >
                      <div className="flex items-center gap-2 px-4 py-2.5 bg-zinc-50/80 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
                        <svg
                          width="14"
                          height="14"
                          className="text-blue-500"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <rect x="2" y="2" width="20" height="8" rx="2"></rect>
                          <rect
                            x="2"
                            y="14"
                            width="20"
                            height="8"
                            rx="2"
                          ></rect>
                          <line x1="6" y1="6" x2="6.01" y2="6"></line>
                          <line x1="6" y1="18" x2="6.01" y2="18"></line>
                        </svg>
                        <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 font-mono">
                          {iface.name}
                        </span>
                      </div>
                      <div className="px-4 py-3 space-y-2">
                        {iface.ip_addresses?.length > 0 && (
                          <div>
                            <div className="text-xs text-zinc-400 dark:text-zinc-500 mb-1 uppercase tracking-wider font-medium">
                              IP Addresses
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {iface.ip_addresses.map((ip, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                                >
                                  {ip}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {iface.mac_addresses?.length > 0 && (
                          <div>
                            <div className="text-xs text-zinc-400 dark:text-zinc-500 mb-1 uppercase tracking-wider font-medium">
                              MAC Addresses
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {iface.mac_addresses.map((mac, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-mono bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800"
                                >
                                  {mac}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {!iface.ip_addresses?.length &&
                          !iface.mac_addresses?.length && (
                            <p className="text-xs text-zinc-400 italic">
                              No address data
                            </p>
                          )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* TAB: ACTIONS */}
          {tab === "actions" ? (
            <div className="p-6 space-y-6">
              <div className="p-6 rounded-2xl bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800">
                <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-4 flex items-center gap-2">
                  <svg
                    width="16"
                    height="16"
                    className="text-blue-500"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="8" x2="12" y2="12"></line>
                    <line x1="12" y1="16" x2="12.01" y2="16"></line>
                  </svg>
                  Quick Actions
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    onClick={handleCopySummary}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-sm font-medium transition-colors shadow-sm"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect
                        x="9"
                        y="9"
                        width="13"
                        height="13"
                        rx="2"
                        ry="2"
                      ></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    Copy Summary
                  </button>
                  <button
                    onClick={handleRefresh}
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-sm font-medium transition-colors shadow-sm"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className={loading ? "animate-spin" : ""}
                    >
                      <path d="M23 4v6h-6"></path>
                      <path d="M1 20v-6h6"></path>
                      <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
                    </svg>
                    Refresh Vulnerabilities
                  </button>
                  <button
                    onClick={retryFetch}
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-sm font-medium transition-colors shadow-sm"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M21 2v6h-6"></path>
                      <path d="M3 12a9 9 0 0 1 15-6.7L21 8"></path>
                      <path d="M3 22v-6h6"></path>
                      <path d="M21 12a9 9 0 0 1-15 6.7L3 16"></path>
                    </svg>
                    Reload List
                  </button>
                </div>
                <div className="text-xs text-zinc-400 mt-3 flex items-center gap-1">
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" y1="16" x2="12" y2="12"></line>
                    <line x1="12" y1="8" x2="12.01" y2="8"></line>
                  </svg>
                  <span>
                    Actions are audited. Creating tickets will be available
                    soon.
                  </span>
                </div>
              </div>

              <div className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                <div className="text-sm font-bold text-zinc-900 dark:text-zinc-100 mb-3 flex items-center gap-2">
                  <svg
                    width="16"
                    height="16"
                    className="text-amber-500"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                    <polyline points="14 2 14 8 20 8"></polyline>
                    <line x1="16" y1="13" x2="8" y2="13"></line>
                    <line x1="16" y1="17" x2="8" y2="17"></line>
                    <polyline points="10 9 9 9 8 9"></polyline>
                  </svg>
                  Analyst Notes
                </div>
                <textarea
                  className="w-full min-h-[120px] px-4 py-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-sm resize-none"
                  placeholder="Enter analysis notes like risk context, required actions, PIC, or due dates..."
                />
                <div className="text-xs text-zinc-400 mt-2 flex justify-end">
                  <button className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold hover:opacity-90 transition-opacity">
                    Save Note
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Pager (tab vulns saja) */}
        {tab === "vulns" ? (
          <div className="p-3 border-t dark:border-gray-800 flex items-center justify-between">
            <div className="text-sm text-gray-500 dark:text-gray-400">
              {pageItems.length} dari {total}
            </div>

            <div className="flex items-center gap-2">
              <select
                className="px-2 py-1 rounded-lg border dark:border-gray-700 bg-white dark:bg-gray-950"
                value={size}
                onChange={(e) => {
                  const n = Number(e.target.value) || 10;
                  setSize(n);
                  setPage(1);
                }}
              >
                {[10, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>

              <button
                className="px-3 py-1 rounded-lg border dark:border-gray-700 disabled:opacity-50"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!canPrev}
              >
                Prev
              </button>

              <div className="text-sm">Page {page}</div>

              <button
                className="px-3 py-1 rounded-lg border dark:border-gray-700 disabled:opacity-50"
                onClick={() => setPage((p) => p + 1)}
                disabled={!canNext}
              >
                Next
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* CVE DETAIL MODAL (Reused from Dashboard) */}
      <CveDetailDrawer
        isOpen={!!selectedCve}
        onClose={() => setSelectedCve(null)}
        cve={
          selectedCve
            ? { ...selectedCve, id: selectedCve.id || selectedCve.cve_id }
            : null
        }
      />
    </div>
  );
}
