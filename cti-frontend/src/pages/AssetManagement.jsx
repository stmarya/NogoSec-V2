// src/pages/AssetManagement.jsx
// FINAL – SAFE ERROR HANDLING + STABLE FETCH (no error detail leak)

import React, { useEffect, useMemo, useRef, useState } from "react";

import AssetTable from "../components/assets/AssetTable.jsx";
import GlobalSoftwareTable from "../components/assets/GlobalSoftwareTable";
import GlobalNetworkTable from "../components/assets/GlobalNetworkTable";
import AssetMonitorTab from "../components/assets/AssetMonitorTab.jsx";

import AssetFiltersSettings from "../components/assets/AssetFiltersSettings.jsx";
import SavedViewsBar from "../components/assets/SavedViewsBar.jsx";
import AssetVendorDonut from "../components/assets/AssetVendorDonut.jsx";
import AssetAgentCoverageDonut from "../components/assets/AssetAgentCoverageDonut.jsx";
import AssetPatchCoverageDonut from "../components/assets/AssetPatchCoverageDonut.jsx";
import AssetHealthGauge from "../components/assets/AssetHealthGauge";
import AssetKeyMetrics from "../components/assets/AssetKeyMetrics";
import PageHeader from "../components/PageHeader";
import { ToastContainer } from "../components/assets/Toast";

import api, { isAbort } from "../services/api";
import { useAssetAnalytics } from "../hooks/useAssetAnalytics";

// 🔗 Global Time Range
import { useTimeRange, DateHelpers } from "../components/TimeRangeKit";
const { toISODate } = DateHelpers;

// Lazy load heavy modals/drawers
const AddAssetModal = React.lazy(
  () => import("../components/assets/AddAssetModal.jsx"),
);
const AssetDetailDrawer = React.lazy(
  () => import("../components/assets/AssetDetailDrawer.jsx"),
);
const ImportSbomModal = React.lazy(
  () => import("../components/assets/ImportSbomModal.jsx"),
);
const QuickActionsModal = React.lazy(
  () => import("../components/assets/QuickActionsModal.jsx"),
);

const DEFAULT_PAGE_SIZE = 10;
const MAX_SELECTED = 3;

const IS_DEV = process.env.NODE_ENV !== "production";

// ---- Helpers: normalisasi response /assets
function coerceItems(resp) {
  if (Array.isArray(resp)) return resp;
  const cands = [
    resp?.items,
    resp?.data,
    resp?.rows,
    resp?.results,
    resp?.assets,
    resp?.records,
  ];
  for (const c of cands) if (Array.isArray(c)) return c;
  return [];
}

function coerceTotal(resp, items) {
  if (Array.isArray(resp)) return items.length;
  const cands = [
    resp?.total,
    resp?.count,
    resp?.totalCount,
    resp?.total_items,
    resp?.meta?.total,
    resp?.pagination?.total,
  ];
  for (const c of cands) {
    const n = Number(c);
    if (Number.isFinite(n)) return n;
  }
  return items.length;
}

// ---- CSV injection guard (Excel/Sheets formula injection)
function sanitizeCsvCell(v) {
  const s = String(v ?? "");
  const trimmed = s.replace(/^\s+/, "");
  if (/^[=+\-@]/.test(trimmed)) return `'${s}`;
  return s;
}

// ---- SAFE ERROR helpers
function uiErrorMessage(_err, fallback) {
  return fallback || "Terjadi kesalahan. Silakan coba lagi.";
}
function logDev(...args) {
  if (IS_DEV) console.error(...args);
}

// ---- Fetchers untuk CVE (PREFIXED to /api/*)
async function fetchTopPairs({ start, end, limit = 100, scope = "inventory" }) {
  return await api.get("/api/cves/trend/top-pairs", {
    start,
    end,
    limit,
    scope,
  });
}

async function fetchTrend({
  start,
  end,
  scope = "inventory",
  vendor = "",
  product = "",
  version = "",
}) {
  const params = { start, end, scope };
  if (vendor) params.vendor = vendor;
  if (product) params.product = product;
  if (version && version !== "*") params.version = version;
  return await api.get("/api/cves/trend", params);
}

// ---- Small stat card untuk ringkasan cepat
// ---- Small stat card untuk ringkasan cepat (Updated Style)
function StatCard({ label, value, hint }) {
  return (
    <div className="group relative w-full text-left rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-sm hover:shadow-md transition-all px-5 py-4 md:px-6 md:py-5">
      <div className="text-center">
        <div className="text-base md:text-lg font-semibold text-zinc-700 dark:text-zinc-100 tracking-tight">
          {label}
        </div>
        <div className="mt-1.5 md:mt-2 text-3xl md:text-4xl font-extrabold text-zinc-900 dark:text-zinc-50">
          {value}
        </div>
        {hint ? (
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {hint}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ===== MAIN COMPONENT =====
export default function AssetManagement() {
  // === Global Time Range (fallback 30 hari terakhir jika belum ada) ===
  const { start, end } = useTimeRange();
  // eslint-disable-next-line no-unused-vars
  const { startStr, endStr } = useMemo(() => {
    if (start && end)
      return { startStr: toISODate(start), endStr: toISODate(end) };
    const e = new Date();
    const s = new Date(e);
    s.setDate(s.getDate() - 30);
    return { startStr: toISODate(s), endStr: toISODate(e) };
  }, [start, end]);

  // === Widget: Top Pairs / Trend (REMOVED: User requested tenant-focused only) ===
  // const [topPairs, setTopPairs] = useState([]);      <-- REMOVED
  // const [selectedCombos, setSelectedCombos] = useState([]); <-- REMOVED
  // const [trendData, setTrendData] = useState([]);     <-- REMOVED

  // === Settings panel ===
  const [openSettings, setOpenSettings] = useState(false);

  // === Server query state (table) ===
  const [assetsState, setAssets] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE);
  const [sortBy, setSortBy] = useState("updated_at");
  const [sortDir, setSortDir] = useState("desc");

  // === Filters ===
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [vendor, setVendor] = useState("");
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");

  const [environment, setEnvironment] = useState("");
  const [internetFacing, setInternetFacing] = useState("");
  const [hasKev, setHasKev] = useState("");
  const [eolOnly, setEolOnly] = useState("");

  // === UI state ===
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("assets");
  const [error, setError] = useState("");

  // When other tabs mutate assets (e.g., monitor from Installed Software),
  // we mark Asset Inventory as stale and refetch when user returns.
  const [assetsDirty, setAssetsDirty] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);

  const [drawerAsset, setDrawerAsset] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [qaAsset, setQaAsset] = useState(null);

  // === Inventory summary counts (for tab badges) ===
  const [inventorySummary, setInventorySummary] = useState({
    software_count: null,
    network_count: null,
  });
  // === Asset monitor summary counts (for stat cards) ===
  const [monitorSummary, setMonitorSummary] = useState({
    monitored: 0,
    with_agent: 0,
    kev: 0,
  });

  const fetchMonitorSummary = React.useCallback(async () => {
    try {
      const r = await api.assets.getSummary();
      if (r)
        setMonitorSummary({
          monitored: r.monitored ?? 0,
          with_agent: r.with_agent ?? 0,
          kev: r.kev ?? 0,
        });
    } catch {
      /* non-critical */
    }
  }, []);

  useEffect(() => {
    api
      .get("/api/inventory/summary")
      .then((r) => setInventorySummary(r || {}))
      .catch(() => {}); // silently fail – counts are cosmetic
    fetchMonitorSummary();
  }, [fetchMonitorSummary]);

  useEffect(() => {
    if (activeTab !== "software" && activeTab !== "network") return;
    api
      .get("/api/inventory/summary")
      .then((r) => setInventorySummary(r || {}))
      .catch(() => {});
  }, [activeTab]);

  // Debounce search dari TopBar
  const [searchDraft, setSearchDraft] = useState("");

  const [toasts, setToasts] = useState([]);
  const addToast = (t) =>
    setToasts((xs) => [
      ...xs,
      { id: Date.now() + Math.random(), duration: 6500, tone: "danger", ...t },
    ]);
  const removeToast = (id) => setToasts((xs) => xs.filter((t) => t.id !== id));

  const handleAdd = () => {
    setEditItem(null);
    setAddOpen(true);
  };

  // keep latest assets + query to avoid stale closure in toast actions / events
  const assetsRef = useRef([]);
  useEffect(() => {
    assetsRef.current = assetsState;
  }, [assetsState]);

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchDraft), 450);
    return () => clearTimeout(t);
  }, [searchDraft]);

  const baseQuery = useMemo(
    () => ({
      search,
      type,
      vendor,
      status,
      severity,
      sort_by: sortBy,
      sort_dir: sortDir,
      environment,
      internet_facing: internetFacing,
      has_kev: hasKev,
      eol: eolOnly,
    }),
    [
      search,
      type,
      vendor,
      status,
      severity,
      sortBy,
      sortDir,
      environment,
      internetFacing,
      hasKev,
      eolOnly,
    ],
  );

  const tableQuery = useMemo(
    () => ({ page, size, ...baseQuery }),
    [page, size, baseQuery],
  );

  const tableQueryRef = useRef(tableQuery);
  useEffect(() => {
    tableQueryRef.current = tableQuery;
  }, [tableQuery]);

  const notifyFromRefresh = (asset, refresh) => {
    if (!refresh) return;
    const open = refresh.open ?? 0;
    const hasKevF = !!refresh.has_kev;
    const patch = !!refresh.patch_available;
    const prio = refresh.priority ?? 0;

    if (open > 0 || hasKevF || patch || prio >= 70) {
      const lines = [];
      if (open > 0) lines.push(`${open} vuln open`);
      if (hasKevF) lines.push(`KEV present`);
      if (patch) lines.push(`patch available`);
      if (prio) lines.push(`priority ${prio}`);

      addToast({
        tone: hasKevF || open > 0 ? "danger" : "warning",
        title: `Vulnerabilities detected on "${asset?.name || asset?.id}"`,
        description: lines.join(" • "),
        actions: [
          {
            label: "View",
            onClick: () => {
              const found = assetsRef.current.find(
                (a) => a.id === (asset?.id || asset?.asset_id),
              );
              if (found) setDrawerAsset(found);
              else fetchAssets(); // safe
            },
          },
        ],
      });
    } else {
      addToast({
        tone: "success",
        title: `No known vulnerabilities`,
        description: `Asset "${asset?.name || asset?.id}" looks clean for now.`,
      });
    }
  };

  const handleOpenSoftwareDrawer = async (softwareItem) => {
    try {
      const affected = Array.isArray(softwareItem?.affected_assets)
        ? softwareItem.affected_assets
        : [];
      const firstHost = String(affected?.[0]?.hostname || "").trim();
      const agentIds = new Set(
        affected.map((x) => String(x?.id || "").trim()).filter(Boolean),
      );
      const hostNames = new Set(
        affected
          .map((x) =>
            String(x?.hostname || "")
              .trim()
              .toLowerCase(),
          )
          .filter(Boolean),
      );

      const pickBest = (arr) => {
        const rows = Array.isArray(arr) ? arr : [];
        if (!rows.length) return null;

        if (agentIds.size > 0) {
          const byLinkedAgent = rows.find((a) =>
            agentIds.has(String(a?.linked_agent_id || "").trim()),
          );
          if (byLinkedAgent) return byLinkedAgent;
        }

        if (hostNames.size > 0) {
          const exactHost = rows.find((a) =>
            hostNames.has(
              String(a?.name || "")
                .trim()
                .toLowerCase(),
            ),
          );
          if (exactHost) return exactHost;
        }

        return rows[0] || null;
      };

      let chosen = null;

      chosen = pickBest(assetsRef.current);

      if (firstHost) {
        const byHost = await api.assets.list({
          page: 1,
          size: 100,
          search: firstHost,
          sort_by: "updated_at",
          sort_dir: "desc",
        });
        chosen = chosen || pickBest(coerceItems(byHost));
      }

      if (!chosen) {
        const fallbackSearch = String(softwareItem?.name || "").trim();
        if (fallbackSearch) {
          const byName = await api.assets.list({
            page: 1,
            size: 100,
            search: fallbackSearch,
            sort_by: "updated_at",
            sort_dir: "desc",
          });
          chosen = pickBest(coerceItems(byName));
        }
      }

      if (!chosen && agentIds.size > 0) {
        for (let p = 1; p <= 5; p += 1) {
          const pageResp = await api.assets.list({
            page: p,
            size: 100,
            sort_by: "updated_at",
            sort_dir: "desc",
          });
          const pageItems = coerceItems(pageResp);
          if (!pageItems.length) break;
          chosen = pickBest(pageItems);
          if (chosen) break;
        }
      }

      if (!chosen?.id) {
        addToast({
          tone: "warning",
          title: "Asset detail tidak ditemukan",
          description:
            "Software ini belum punya asset yang bisa dibuka di drawer saat ini.",
        });
        return;
      }

      const full = await api.assets.get(chosen.id);
      setDrawerAsset(full?.id ? full : chosen);
    } catch (e) {
      if (!isAbort(e)) {
        logDev("[AssetManagement] open software drawer failed", e);
      }
      addToast({
        tone: "danger",
        title: "Gagal membuka detail asset",
        description: "Silakan coba lagi.",
      });
    }
  };

  // Export CSV
  const exportCsv = () => {
    const rows = assetsState.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      vendor: a.vendor,
      product: a.product,
      version: a.version,
      os: a.os,
      owner: a.owner,
      status: a.status,
      criticality: a.criticality,
      environment: a.environment,
      exposure:
        a.internet_facing || a.exposure === "Internet"
          ? "Internet"
          : "Internal",
      patch_status: a.patch_status,
      agent_status: a.agent_status,
      eol_date: a.eol_date || "",
      cve_total: a.cve_stats?.total || 0,
      c_crit: a.cve_stats?.critical || 0,
      c_high: a.cve_stats?.high || 0,
      c_med: a.cve_stats?.medium || 0,
      c_low: a.cve_stats?.low || 0,
      updated_at: a.updated_at || a.last_seen || "",
    }));

    const header = Object.keys(rows[0] || { info: "no data" });

    const csv = [
      header.join(","),
      ...rows.map((r) =>
        header
          .map((h) => {
            const safe = sanitizeCsvCell(r[h]);
            return `"${String(safe).replace(/"/g, '""')}"`;
          })
          .join(","),
      ),
    ].join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "assets.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const applySavedView = (v = {}) => {
    setType(v.type ?? "");
    setVendor(v.vendor ?? "");
    setStatus(v.status ?? "");
    setSeverity(v.severity ?? "");
    setEnvironment(v.environment ?? "");
    setInternetFacing(v.internet_facing ?? "");
    setHasKev(v.has_kev ?? "");
    setEolOnly(v.eol ?? "");
    setSearchDraft(v.search ?? "");
  };

  const handleToggleMonitor = React.useCallback(
    async (item) => {
      try {
        await api.assets.toggleMonitor(item.id);
        // Optimistic update in the current list
        setAssets((prev) => {
          const next = prev.map((a) =>
            a.id === item.id ? { ...a, is_monitored: !a.is_monitored } : a,
          );
          return [...next].sort(
            (a, b) =>
              Number(Boolean(b?.is_monitored)) -
              Number(Boolean(a?.is_monitored)),
          );
        });
        // Refresh summary badge counts
        fetchMonitorSummary();
      } catch {
        /* non-critical */
      }
    },
    [fetchMonitorSummary],
  );

  // Helpers selection (tren CVE filter) -> REMOVED
  // const addSelection = ...
  // const removeSelection = ...
  // const clearSelection = ...
  // const addSelectionFromKey = ...

  // === Bridge dari TopBar ===
  useEffect(() => {
    const openSettingsHandler = () => setOpenSettings(true);
    window.addEventListener("assets:open-settings", openSettingsHandler);
    return () =>
      window.removeEventListener("assets:open-settings", openSettingsHandler);
  }, []);

  useEffect(() => {
    const onSearch = (e) => {
      const q = (e?.detail && (e.detail.q ?? e.detail.query)) ?? "";
      setSearchDraft(String(q));
    };
    window.addEventListener("assets:search", onSearch);
    window.addEventListener("global:search", onSearch);
    return () => {
      window.removeEventListener("assets:search", onSearch);
      window.removeEventListener("global:search", onSearch);
    };
  }, []);

  // ---- Fetchers: Assets (signal optional)
  async function fetchAssets(signal) {
    setLoading(true);
    setError("");
    try {
      const resp = await api.assets.list(tableQueryRef.current, { signal });
      const items = coerceItems(resp);
      const totalCount = coerceTotal(resp, items);
      setAssets(items);
      setTotal(totalCount);
    } catch (e) {
      if (isAbort(e)) return;
      logDev("[AssetManagement] fetchAssets error:", e);
      setError(uiErrorMessage(e, "Gagal memuat assets. Silakan coba lagi."));
    } finally {
      setLoading(false);
    }
  }

  // Listen for inventory monitor changes from other tabs/components
  useEffect(() => {
    const onMonitorChanged = () => {
      setAssetsDirty(true);

      // If user is currently on Asset Inventory, refresh immediately
      if (activeTab === "assets") {
        const ctrl = new AbortController();
        fetchAssets(ctrl.signal);
      }

      // Keep badge counts in sync
      fetchMonitorSummary();
    };

    window.addEventListener("inventory:monitor-changed", onMonitorChanged);
    return () =>
      window.removeEventListener("inventory:monitor-changed", onMonitorChanged);
  }, [activeTab, fetchMonitorSummary]);

  // When switching back to Asset Inventory, refetch once if stale
  useEffect(() => {
    if (activeTab !== "assets") return;
    if (!assetsDirty) return;
    const ctrl = new AbortController();
    fetchAssets(ctrl.signal);
    setAssetsDirty(false);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, assetsDirty]);

  // ---- Fix: avoid double-fetch when baseQuery changes and page must reset
  const skipNextFetchRef = useRef(false);
  useEffect(() => {
    setPage((p) => {
      if (p === 1) return p;
      skipNextFetchRef.current = true;
      return 1;
    });
  }, [baseQuery]);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }
    const ctrl = new AbortController();
    fetchAssets(ctrl.signal);
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tableQuery]);

  // Refetch saat tenant diganti dari TopBar (abort previous)
  const tenantCtrlRef = useRef(null);
  useEffect(() => {
    const onTenantChanged = () => {
      try {
        tenantCtrlRef.current?.abort?.();
      } catch {}
      const ctrl = new AbortController();
      tenantCtrlRef.current = ctrl;
      fetchAssets(ctrl.signal);
    };
    window.addEventListener("tenant:changed", onTenantChanged);
    return () => {
      window.removeEventListener("tenant:changed", onTenantChanged);
      try {
        tenantCtrlRef.current?.abort?.();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- TREND & TOP PAIRS EFFECTS REMOVED ----

  // === Analytics Hook (Server-Side)
  const { assetStats, topRiskAssets, assetsVendorRows } = useAssetAnalytics(
    tableQuery,
    total,
  );

  // === Data untuk Top Pairs (REMOVED logic)
  // const topPairsLimited = ...

  // === Health Score Calculation ===
  // Simple heuristic: Start at 100. Deduct for vulnerabilities, etc.
  // This is purely visual/mock for now, or derived from stats.
  const healthScore = useMemo(() => {
    const t = assetStats.total || 1;
    const v = assetStats.withVulns || 0;
    const i = assetStats.internetFacing || 0;
    // Formula: 100 - (% vuln * 0.8) - (% internet * 0.1)
    const vulnRatio = v / t;
    const internetRatio = i / t;
    let score = 100 - vulnRatio * 100 * 0.8 - internetRatio * 100 * 0.1;
    return Math.max(0, Math.min(100, score));
  }, [assetStats]);

  // === Handlers ===
  const handleDelete = async (a) => {
    if (!window.confirm(`Delete asset "${a?.name || a?.id}"?`)) return;
    try {
      await api.assets.remove(a);
      addToast({
        tone: "success",
        title: "Asset deleted",
        description: `Asset "${a?.name || a?.id}" successfully deleted.`,
      });
      fetchAssets();
    } catch (e) {
      logDev("[AssetManagement] delete error:", e);
      addToast({
        tone: "danger",
        title: "Delete failed",
        description: "Failed to delete asset. Please try again.",
      });
    }
  };

  // === RENDER ===
  return (
    <div className="min-h-screen bg-zinc-50/50 p-4 md:p-6 dark:bg-black font-sans">
      <div className="mx-auto max-w-7xl space-y-8">
        {/* HEADER */}
        <PageHeader
          title="Asset Command Center"
          subtitle="Real-time infrastructure inventory and security posture analysis."
          actions={
            <div className="flex gap-2">
              <button
                onClick={() => setOpenSettings(true)}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Filters
              </button>
              <button
                onClick={handleAdd}
                className="flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white shadow-lg shadow-zinc-500/20 hover:bg-zinc-800 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-100"
              >
                <span>+ Add Asset</span>
              </button>
            </div>
          }
        >
          <SavedViewsBar
            onApply={applySavedView}
            className="mt-4 border-t border-zinc-100 pt-3 dark:border-zinc-800"
          />
        </PageHeader>

        {/* HERO SECTION: Health & Metrics */}
        <section className="grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Health Gauge */}
          <div className="md:col-span-4 xl:col-span-3">
            <AssetHealthGauge
              score={healthScore}
              totalAssets={assetStats.total}
            />
          </div>

          {/* Key Metrics Grid */}
          <div className="md:col-span-8 xl:col-span-5">
            <AssetKeyMetrics stats={assetStats} />
          </div>

          {/* Quick Action / Notice Board (Placeholder for future) */}
          <div className="md:col-span-12 xl:col-span-4 flex flex-col gap-4">
            <div className="h-full rounded-3xl bg-gradient-to-br from-zinc-900 to-zinc-800 p-6 text-white shadow-lg relative overflow-hidden">
              <div className="absolute top-0 right-0 p-4 opacity-10">
                <svg
                  width="100"
                  height="100"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M12 2L2 7l10 5 10-5-10-5zm0 9l2.5-1.25L12 8.5l-2.5 1.25L12 11zm0 2.5l-5-2.5-5 2.5L12 22l10-8.5-5-2.5-5 2.5z" />
                </svg>
              </div>
              <h3 className="text-lg font-bold mb-2">Security Insight</h3>
              <p className="text-zinc-300 text-sm mb-4">
                {assetStats.withVulns > 0
                  ? `${assetStats.withVulns} assets require attention. Review the Top Risk table below.`
                  : "No critical vulnerabilities detected. Keep maintaining your improved posture."}
              </p>
              <div className="mt-auto">
                <div className="text-xs text-zinc-400 font-mono">
                  LAST SCAN: {new Date().toLocaleDateString()}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ANALYTICS ROW */}
        <section className="flex flex-col lg:flex-row gap-6">
          <div className="flex-[1.4] min-w-0">
            <AssetVendorDonut
              rows={assetsVendorRows}
              title="Vendor Distribution"
              className="h-[320px]"
            />
          </div>
          <div className="flex-1 min-w-0">
            <AssetAgentCoverageDonut
              assets={assetsState}
              className="h-[320px]"
            />
          </div>
          <div className="flex-1 min-w-0">
            <AssetPatchCoverageDonut
              assets={assetsState}
              className="h-[320px]"
            />
          </div>
        </section>

        {/* MAIN CONTENT: FILTER & TABLES */}
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
          {/* Main Column */}
          <div className="xl:col-span-4 space-y-6">
            {/* Filter Bar (Moved to Modal/SlideOver - handled by PageHeader actions) */}
            <AssetFiltersSettings
              open={openSettings}
              filters={{
                search,
                type,
                vendor,
                status,
                severity,
                environment,
                internet_facing: internetFacing,
                has_kev: hasKev,
                eol: eolOnly,
              }}
              onChange={(key, val) => {
                if (key === "search") setSearchDraft(val);
                if (key === "type") setType(val);
                if (key === "vendor") setVendor(val);
                if (key === "status") setStatus(val);
                if (key === "severity") setSeverity(val);
                if (key === "environment") setEnvironment(val);
                if (key === "internet_facing") setInternetFacing(val);
                if (key === "has_kev") setHasKev(val);
                if (key === "eol") setEolOnly(val);
              }}
              onClose={() => setOpenSettings(false)}
              onApply={() => {
                setOpenSettings(false);
                fetchAssets(); // Refresh on apply
              }}
              onClear={() => {
                // logic clear...
              }}
            />

            {/* Top Risk Table */}
            {topRiskAssets.length > 0 && (
              <div className="rounded-3xl border border-rose-100 bg-rose-50/30 p-6 dark:border-rose-900/30 dark:bg-rose-900/10">
                <div className="flex items-center gap-3 mb-4">
                  <div className="p-2 bg-rose-100 dark:bg-rose-900/50 rounded-lg text-rose-600 dark:text-rose-400">
                    <svg
                      width="20"
                      height="20"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-rose-950 dark:text-rose-100">
                      Priority Attention Required
                    </h3>
                    <p className="text-sm text-rose-700 dark:text-rose-300">
                      These assets have critical risk scores based on recent
                      scans.
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto bg-white dark:bg-black rounded-xl border border-rose-100 dark:border-rose-900/50 shadow-sm">
                  <table className="min-w-full text-sm">
                    <thead className="bg-rose-50/50 dark:bg-rose-900/20">
                      <tr className="text-left text-rose-900 dark:text-rose-200">
                        <th className="py-3 px-4 font-semibold">Asset Name</th>
                        <th className="py-3 px-4 font-semibold">Risk Score</th>
                        <th className="py-3 px-4 font-semibold">
                          Vulnerabilities
                        </th>
                        <th className="py-3 px-4 font-semibold">Exposure</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {topRiskAssets.map((r) => (
                        <tr
                          key={r.id}
                          className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                        >
                          <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                            {r.name}
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-800 dark:bg-rose-900 dark:text-rose-200">
                              {r.risk}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                            {r.cveStats.critical > 0 && (
                              <span className="font-bold text-rose-600 mr-2">
                                {r.cveStats.critical} Critical
                              </span>
                            )}
                            {r.cveStats.high > 0 && (
                              <span className="font-medium text-orange-600">
                                {r.cveStats.high} High
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                            {r.exposure}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* STAT CARDS — Watchlist summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-5 py-4 shadow-sm">
                <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wide mb-1">
                  Total Assets
                </div>
                <div className="text-3xl font-extrabold text-zinc-900 dark:text-zinc-50">
                  {total}
                </div>
              </div>
              <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-900/10 px-5 py-4 shadow-sm">
                <div className="text-xs font-medium text-amber-600 dark:text-amber-400 uppercase tracking-wide mb-1">
                  Monitored
                </div>
                <div className="text-3xl font-extrabold text-amber-700 dark:text-amber-300">
                  {monitorSummary.monitored}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-900/10 px-5 py-4 shadow-sm">
                <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 uppercase tracking-wide mb-1">
                  With Agent
                </div>
                <div className="text-3xl font-extrabold text-emerald-700 dark:text-emerald-300">
                  {monitorSummary.with_agent}
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-900/10 px-5 py-4 shadow-sm">
                <div className="text-xs font-medium text-rose-600 dark:text-rose-400 uppercase tracking-wide mb-1">
                  KEV Assets
                </div>
                <div className="text-3xl font-extrabold text-rose-700 dark:text-rose-300">
                  {monitorSummary.kev}
                </div>
              </div>
            </div>

            {/* TABS */}
            <div className="border-b border-zinc-200 dark:border-zinc-800 mb-6">
              <nav className="-mb-px flex space-x-8" aria-label="Tabs">
                {["inventory", "assets", "software", "network"].map((tab) => {
                  let label = "";
                  if (tab === "inventory") label = "Asset Inventory";
                  if (tab === "assets") {
                    const cnt = monitorSummary.monitored;
                    label =
                      cnt > 0 ? `Assets Monitor (${cnt})` : "Assets Monitor";
                  }
                  if (tab === "software") {
                    const cnt = inventorySummary.software_count;
                    label =
                      cnt !== null && cnt !== undefined
                        ? `Installed Software (${cnt})`
                        : "Installed Software";
                  }
                  if (tab === "network") {
                    const cnt = inventorySummary.network_count;
                    label =
                      cnt !== null && cnt !== undefined
                        ? `Network Interfaces (${cnt})`
                        : "Network Interfaces";
                  }
                  return (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`
                                    whitespace-nowrap py-4 px-1 border-b-2 font-medium text-sm transition-colors
                                    ${
                                      activeTab === tab
                                        ? "border-indigo-500 text-indigo-600 dark:text-indigo-400"
                                        : "border-transparent text-zinc-500 hover:text-zinc-700 hover:border-zinc-300 dark:text-zinc-400 dark:hover:text-zinc-300"
                                    }
                                `}
                    >
                      {label}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* TAB CONTENT */}
            {activeTab === "inventory" && (
              <div className="w-full">
                <AssetTable
                  items={assetsState}
                  loading={assetsState.length === 0 && loading}
                  page={page}
                  size={size}
                  total={total}
                  onPageChange={(p) => setPage(p)}
                  onSizeChange={(s) => {
                    setSize(s);
                    setPage(1);
                  }}
                  onView={(item) => setDrawerAsset(item)}
                  onQuickAction={(item) => setQaAsset(item)}
                  onEdit={(u) => {
                    setEditItem(u);
                    setAddOpen(true);
                  }}
                  onDelete={handleDelete}
                  onSort={(col) => {
                    if (sortBy === col)
                      setSortDir(sortDir === "asc" ? "desc" : "asc");
                    else {
                      setSortBy(col);
                      setSortDir("asc");
                    }
                  }}
                  sortBy={sortBy}
                  sortDir={sortDir}
                  onRowClick={(item) => setDrawerAsset(item)}
                  onToggleMonitor={handleToggleMonitor}
                />
              </div>
            )}

            {activeTab === "assets" && (
              <AssetMonitorTab
                onView={(item) => setDrawerAsset(item)}
                onToggleMonitor={fetchMonitorSummary}
              />
            )}

            {activeTab === "software" && (
              <GlobalSoftwareTable onViewAsset={handleOpenSoftwareDrawer} />
            )}

            {activeTab === "network" && <GlobalNetworkTable />}
          </div>
        </div>
        {/* Modals */}
        <React.Suspense fallback={null}>
          {addOpen && (
            <AddAssetModal
              open={addOpen}
              onClose={() => {
                setAddOpen(false);
                setEditItem(null);
              }}
              initialValues={editItem || null}
              onSaved={(asset, refresh) => {
                notifyFromRefresh(asset, refresh);
                fetchAssets();
              }}
            />
          )}

          {drawerAsset && (
            <AssetDetailDrawer
              asset={drawerAsset}
              onClose={() => setDrawerAsset(null)}
            />
          )}

          {showImport && (
            <ImportSbomModal
              onClose={() => setShowImport(false)}
              onImported={() => {
                setShowImport(false);
                fetchAssets();
              }}
            />
          )}

          {qaAsset && (
            <QuickActionsModal
              asset={qaAsset}
              onClose={() => setQaAsset(null)}
            />
          )}
        </React.Suspense>

        <ToastContainer toasts={toasts} onDismiss={removeToast} />
      </div>
    </div>
  );
}
