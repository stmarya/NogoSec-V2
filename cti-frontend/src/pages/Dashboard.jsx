// =====================================
// src/pages/Dashboard.jsx (FULL FINAL, Global Time Range)
// =====================================
import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { useOutletContext, useNavigate } from "react-router-dom";

import MetricCard from "../components/MetricCard";
import DonutChart from "../components/DonutChart";
import AssetVendorDonut from "../components/assets/AssetVendorDonut";
import AssetEolDonut from "../components/assets/AssetEolDonut";

import LineChartBySeverity from "../components/LineChartBySeverity";
import CveCard from "../components/CveCard";
import AssetTable from "../components/AssetTableDashboard";
import SummaryCard from "../components/SummaryCard";
import FilterDropdown from "../components/FilterDropdown";
import AddAssetModal from "../components/assets/AddAssetModal";
import CveDetailDrawer from "../components/CveDetailDrawer";

import http from "../lib/http";
import {
  fetchCVEs,
  fetchAssets,
  fetchCveCount,
  fetchSeverityStats,
  fetchCveTrend,
  fetchCveCountAllTime,
  fetchAssetsSummaryDetail,
} from "../services/api";

// 🔗 Global Time Range
import { useTimeRange, DateHelpers } from "../components/TimeRangeKit";
const { toISODate } = DateHelpers;

import {
  FaDatabase,
  FaShieldHalved,
  FaServer,
  FaChartLine,
} from "react-icons/fa6";

const CVE_RE = /^CVE-\d{4}-\d{4,7}$/i;

export default function Dashboard() {
  const navigate = useNavigate();
  const { registerTopBar, isDarkMode } = useOutletContext();

  // ===== Global time range =====
  const { start, end } = useTimeRange();
  const startStr = start ? toISODate(start) : null;
  const endStr = end ? toISODate(end) : null;
  const isDateBound = !!(startStr && endStr);

  // ---------- Search global (mempengaruhi semua panel) ----------
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 400);
    return () => clearTimeout(t);
  }, [query]);

  // ---------- Data ----------
  const [cves, setCVEs] = useState([]);
  const [assets, setAssets] = useState([]);
  const [cveCount, setCveCount] = useState(0);
  const [cveCountAllTime, setCveCountAllTime] = useState(0);
  const [severityStats, setSeverityStats] = useState([]);
  const [cveTrendBySeverity, setCveTrendBySeverity] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // progress tipis
  const [showBusy, setShowBusy] = useState(false);
  useEffect(() => {
    let t;
    if (isLoading) t = setTimeout(() => setShowBusy(true), 300);
    else setShowBusy(false);
    return () => clearTimeout(t);
  }, [isLoading]);

  // Drawer (detail & browse)
  const [selectedCve, setSelectedCve] = useState(null);
  const [browseList, setBrowseList] = useState(null);
  const [browseTitle, setBrowseTitle] = useState("");
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // auto refresh
  const [isAutoRefresh, setIsAutoRefresh] = useState(false);
  const [autoRefreshInterval, setAutoRefreshInterval] = useState(30000);
  const [refreshCountdown, setRefreshCountdown] = useState(
    autoRefreshInterval / 1000,
  );

  // filter kecil
  const [selSeverities, setSelSeverities] = useState([]);
  const [selVendor, setSelVendor] = useState("");
  const severityOptions = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
  const vendorOptions = useMemo(
    () => Array.from(new Set(cves.map((c) => c.source))),
    [cves],
  );

  // client summary
  const [clientDetails, setClientDetails] = useState([]);
  const assetsSectionRef = useRef(null);

  // ---------- Helpers ----------
  const buildClientDetailsFromAssets = useCallback((assetsList = []) => {
    const byClient = {};
    (assetsList || []).forEach((a) => {
      const client = a.client || "Unknown";
      if (!byClient[client]) byClient[client] = { client, assets: [] };
      byClient[client].assets.push({
        name: a.name || "-",
        version: a.version || "-",
        cves: Array.isArray(a.cves) ? a.cves : [],
      });
    });
    return Object.values(byClient)
      .sort((a, b) => (b.assets?.length || 0) - (a.assets?.length || 0))
      .slice(0, 3);
  }, []);

  // ---------- Fetch ----------
  const fetchAllData = useCallback(() => {
    setIsLoading(true);
    // Prepare params
    const params = {};
    if (debouncedQuery) params.q = debouncedQuery;

    (async () => {
      const [r1, r2, r3, r4, r5] = await Promise.allSettled([
        isDateBound
          ? fetchCVEs(startStr, endStr, params)
          : fetchCVEs(undefined, undefined, params),
        isDateBound
          ? fetchSeverityStats(startStr, endStr)
          : fetchSeverityStats(),
        fetchAssets(params),
        isDateBound ? fetchCveCount(startStr, endStr) : fetchCveCount(),
        isDateBound ? fetchCveTrend(startStr, endStr) : fetchCveTrend(),
      ]);
      if (r1.status === "fulfilled") setCVEs(r1.value || []);
      if (r2.status === "fulfilled") setSeverityStats(r2.value || []);
      if (r3.status === "fulfilled") setAssets(r3.value || []);
      if (r4.status === "fulfilled") setCveCount(r4.value || 0);
      if (r5.status === "fulfilled") setCveTrendBySeverity(r5.value || []);
      if ([r1, r2, r3, r4, r5].every((x) => x.status === "rejected"))
        setErrorMsg("Gagal memuat data.");
      setIsLoading(false);
    })();
  }, [isDateBound, startStr, endStr]);

  // total CVE all-time (sekali saat mount)
  useEffect(() => {
    (async () => {
      try {
        const total = await fetchCveCountAllTime();
        setCveCountAllTime(total || 0);
      } catch {
        setErrorMsg("Gagal memuat data total CVE.");
      }
    })();
  }, []);

  // refresh saat range atau dependency lain berubah
  useEffect(() => {
    fetchAllData();
  }, [fetchAllData, startStr, endStr]);

  // auto refresh
  useEffect(() => {
    if (!isAutoRefresh) return;
    const id = setInterval(fetchAllData, autoRefreshInterval);
    return () => clearInterval(id);
  }, [isAutoRefresh, autoRefreshInterval, fetchAllData]);
  useEffect(() => {
    if (!isAutoRefresh) return;
    setRefreshCountdown(autoRefreshInterval / 1000);
    const id = setInterval(
      () =>
        setRefreshCountdown((c) =>
          c > 1 ? c - 1 : autoRefreshInterval / 1000,
        ),
      1000,
    );
    return () => clearInterval(id);
  }, [isAutoRefresh, autoRefreshInterval]);

  // client summary
  useEffect(() => {
    (async () => {
      try {
        const res = await fetchAssetsSummaryDetail(startStr, endStr);
        const arr = Array.isArray(res)
          ? res
          : res?.clientDetails || res?.items || [];
        if (!arr || arr.length === 0)
          setClientDetails(buildClientDetailsFromAssets(assets));
        else setClientDetails(arr);
      } catch {
        setClientDetails(buildClientDetailsFromAssets(assets));
      }
    })();
  }, [assets, startStr, endStr, buildClientDetailsFromAssets]);

  // add asset
  const [openAdd, setOpenAdd] = useState(false);
  const handleSaveAsset = async (payload) => {
    const body = {
      category: payload.category,
      name: payload.name,
      version: payload.latestVersion || payload.version || "",
      vendor: payload.vendor,
      description: payload.description,
    };
    await http.post("/assets", body);
    setOpenAdd(false);
    fetchAllData();
  };

  // ---------- Derived (search) ----------
  const ql = debouncedQuery.toLowerCase();
  const matchStr = (v) => (v || "").toString().toLowerCase().includes(ql);

  const filteredCVEs = useMemo(() => {
    // Client-side text filtering removed (handled by server)
    // Only apply Dropdown filters (Severity / Vendor)
    return cves
      .filter(
        (c) =>
          selSeverities.length === 0 ||
          selSeverities.includes((c.severity || "").toUpperCase()),
      )
      .filter((c) => !selVendor || c.source === selVendor);
  }, [cves, selSeverities, selVendor]);

  const filteredAssets = assets; // Server-side filtered

  // angka KPI mengikuti search
  const kpiTotalCve = ql ? filteredCVEs.length : cveCount;
  const kpiTotalAssets = ql ? filteredAssets.length : assets.length;

  // Pie severity -> derived saat search (agar sinkron)
  const severityStatsDerived = useMemo(() => {
    if (!ql) return severityStats;
    const count = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };
    filteredCVEs.forEach((c) => {
      const s = (c.severity || "UNKNOWN").toUpperCase();
      if (count[s] == null) count.UNKNOWN += 1;
      else count[s] += 1;
    });
    return ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"].map((s) => ({
      name: s.toLowerCase(),
      label: s,
      severity: s,
      value: count[s] || 0,
      count: count[s] || 0,
    }));
  }, [ql, filteredCVEs, severityStats]);

  // ---- Ambil tanggal CVE secara toleran ----
  const tryParseDate = (v) => {
    if (!v) return null;
    const t = typeof v === "string" ? v : typeof v === "number" ? v : null;
    const d = new Date(t || v);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    if (typeof v === "string") {
      const m = v.match(/(\d{4})-(\d{2})-(\d{2})/);
      if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    }
    return null;
  };
  const pickDate = (c) => {
    const candidates = [
      c.published_date,
      c.published,
      c.published_at,
      c.publishedDate,
      c.publish_date,
      c.public_date,
      c.nvd_published,
      c.first_seen,
      c.firstSeen,
      c.created,
      c.createdAt,
      c.updated,
      c.updatedAt,
      c.lastModified,
      c.last_modified,
      c.date,
    ];
    for (const v of candidates) {
      const iso = tryParseDate(v);
      if (iso) return iso;
    }
    for (const [k, v] of Object.entries(c)) {
      if (
        /publish|public|disclos|date|created|updated|modified/i.test(k) &&
        typeof v !== "object"
      ) {
        const iso = tryParseDate(v);
        if (iso) return iso;
      }
    }
    return null;
  };

  // Tren severity -> derived saat search
  const trendDerived = useMemo(() => {
    if (!ql) return cveTrendBySeverity;

    const byDay = new Map();
    for (const c of filteredCVEs) {
      const d = pickDate(c);
      if (!d) continue;
      if (!byDay.has(d)) {
        byDay.set(d, {
          date: d,
          CRITICAL: 0,
          HIGH: 0,
          MEDIUM: 0,
          LOW: 0,
          UNKNOWN: 0,
        });
      }
      const sevU = (c.severity || "UNKNOWN").toUpperCase();
      const row = byDay.get(d);
      if (row[sevU] == null) row.UNKNOWN += 1;
      else row[sevU] += 1;
    }
    const arr = Array.from(byDay.values()).sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
    );
    if (!arr.length && filteredCVEs.length) {
      const sevU = (filteredCVEs[0].severity || "UNKNOWN").toUpperCase();
      arr.push({
        date: new Date().toISOString().slice(0, 10),
        CRITICAL: 0,
        HIGH: 0,
        MEDIUM: 0,
        LOW: 0,
        UNKNOWN: 0,
        [sevU]: 1,
      });
    }
    return arr;
  }, [ql, filteredCVEs, cveTrendBySeverity]);

  // ---------- TopBar ----------
  useEffect(() => {
    async function getSearchSuggestions(q) {
      const txt = (q || "").trim();
      if (!txt) return [];

      // Server-side suggestions
      const [cveRes, assetRes] = await Promise.all([
        fetchCVEs(undefined, undefined, { q: txt, limit: 5 }),
        fetchAssets({ q: txt, limit: 5 }),
      ]);

      const cveHits = cveRes.slice(0, 5).map((c, i) => ({
        id: `cve-${c.id || i}`,
        title: c.id,
        subtitle: (c.description || "").slice(0, 80),
        section: "CVEs",
        path: "/dashboard",
        cveId: c.id,
      }));

      const assetHits = assetRes.slice(0, 5).map((a, i) => ({
        id: `asset-${i}`,
        title: a.name || "Asset",
        subtitle: a.vendor || "",
        section: "Assets",
        path: "/dashboard",
        anchor: "assets",
        query: txt,
      }));

      const quick = CVE_RE.test(txt)
        ? []
        : [
            {
              id: "jump-leaks",
              title: `Search "${txt}" in OSINT Leaks`,
              subtitle: "Go to Leaks page",
              section: "Quick Actions",
              path: "/osint/leaks",
              query: txt,
            },
          ];

      return [...cveHits, ...assetHits, ...quick];
    }

    const onSuggestionSelect = (s) => {
      if (!s) return;
      if (s.cveId) {
        const found = cves.find((x) => x.id === s.cveId);
        if (found) {
          setBrowseList(null);
          setSelectedCve(found);
          setIsDrawerOpen(true);
        } else {
          setQuery(s.cveId);
        }
        return;
      }
      if (s.anchor === "assets") {
        if (s.query) setQuery(s.query);
        setTimeout(() => {
          assetsSectionRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 0);
        return;
      }
      if (s.path === "/osint/leaks") {
        const q = s.query ? `?q=${encodeURIComponent(s.query)}` : "";
        navigate(`/osint/leaks${q}`);
        return;
      }
    };

    // Tidak perlu kirim handler time range—TopBar punya TimeRangeButton global
    registerTopBar({
      title: "Dashboard",
      searchValue: query,
      onSearchChange: setQuery,
      onSearchSubmit: (v) => setQuery((v || "").trim()),
      getSearchSuggestions,
      onSuggestionSelect,
      onAdd: () => setOpenAdd(true),
    });
  }, [registerTopBar, query, cves, assets, navigate]);

  // event dari drawer (buka detail dari list)
  useEffect(() => {
    const handler = (e) => {
      const it = e.detail;
      setSelectedCve(it);
      setBrowseList(null);
    };
    window.addEventListener("open-cve-detail", handler);
    return () => window.removeEventListener("open-cve-detail", handler);
  }, []);

  // ===== STYLE (Premium Flat - No Glass) =====
  // Solid borders, distinct shadows, pure backgrounds
  const metricCardCls =
    "rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 shadow-sm hover:shadow-md transition-shadow duration-200";
  const panelCls =
    "rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-800 shadow-sm";

  const metricCards = useMemo(
    () => [
      {
        title: "Total CVE Collected",
        value: cveCountAllTime,
        change: "+2.6%",
        icon: <FaDatabase className="w-5 h-5 text-blue-600" />,
        tooltip: "Jumlah seluruh CVE yang pernah tercatat",
      },
      {
        title: "Total CVE (Context)",
        value: kpiTotalCve,
        change: "+2.6%",
        icon: <FaShieldHalved className="w-5 h-5 text-amber-500" />,
        tooltip: "Jumlah CVE pada konteks saat ini",
      },
      {
        title: "Total Assets",
        value: kpiTotalAssets,
        change: "-3.5%",
        icon: <FaServer className="w-5 h-5 text-indigo-500" />,
        tooltip: "Jumlah aset (terfilter jika ada pencarian)",
      },
      {
        title: "Avg Risk Score",
        value: (debouncedQuery ? filteredAssets : assets).length
          ? (
              (debouncedQuery ? filteredAssets : assets).reduce(
                (s, a) => s + (a.riskScore || 0),
                0,
              ) / (debouncedQuery ? filteredAssets : assets).length
            ).toFixed(1)
          : 0,
        change: "-1.2%",
        icon: <FaChartLine className="w-5 h-5 text-rose-500" />,
        tooltip: "Rata-rata skor risiko aset pada konteks saat ini",
      },
    ],
    [
      cveCountAllTime,
      kpiTotalCve,
      kpiTotalAssets,
      assets,
      filteredAssets,
      debouncedQuery,
    ],
  );

  const cveCardsToShow = useMemo(
    () => filteredCVEs.slice(0, 15),
    [filteredCVEs],
  );

  return (
    <div className="w-full py-3 space-y-5 md:space-y-6">
      {showBusy && (
        <div className="fixed top-16 left-0 right-0 z-40 h-[2px] bg-gradient-to-r from-blue-500 via-cyan-400 to-blue-500 animate-pulse" />
      )}

      {errorMsg && (
        <div className="fixed top-4 right-4 z-50 bg-red-600 text-white px-4 py-2 rounded shadow-lg">
          {errorMsg}
          <button className="ml-2" onClick={() => setErrorMsg("")}>
            ✕
          </button>
        </div>
      )}

      {/* KPI */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {metricCards.map((card) => (
          <div
            key={card.title}
            className={`${metricCardCls} p-5 flex flex-col items-center justify-center h-32`}
          >
            <MetricCard
              title={card.title}
              value={card.value}
              change={card.change}
              tooltip={card.tooltip}
              className="w-full text-center [&_h3]:text-[clamp(1rem,2vw,1.5rem)] [&_.value]:text-[clamp(1.5rem,4vw,2.5rem)]"
            />
          </div>
        ))}
      </section>

      {/* Tren per severity */}
      <section className={`${panelCls} p-5`}>
        <h3 className="section-title mb-4">Tren CVE per Severity</h3>
        <div className="w-full" style={{ height: "180px" }}>
          <LineChartBySeverity data={trendDerived} isDark={isDarkMode} />
        </div>
      </section>

      {/* Donut + Client summary */}
      <section className="w-full flex flex-col md:flex-row gap-3 items-stretch">
        <div className="w-full md:w-[60%] grid grid-cols-1 md:grid-cols-2 gap-3">
          <div
            className={`${panelCls} p-5 md:p-6 flex items-center min-h-[220px]`}
          >
            <DonutChart
              severityStats={severityStatsDerived}
              isDark={isDarkMode}
              title="Severity Distribution"
            />
          </div>
          <div className={`${panelCls} flex flex-col min-h-[220px]`}>
            <AssetVendorDonut
              rows={debouncedQuery ? filteredAssets : assets}
              title="Top Vendors"
              className="border-none shadow-none !bg-transparent h-full w-full"
            />
          </div>
        </div>
        <div className="w-full md:w-[40%] flex flex-col">
          <div className={`${panelCls} flex flex-col min-h-[220px] h-full`}>
            <AssetEolDonut
              rows={debouncedQuery ? filteredAssets : assets}
              title="Asset EOL Status"
              className="border-none shadow-none !bg-transparent h-full w-full"
            />
          </div>
        </div>
      </section>

      {/* Asset Table */}
      <section ref={assetsSectionRef} className={`${panelCls} p-5`}>
        {(debouncedQuery ? filteredAssets : assets).length > 0 ? (
          <AssetTable
            items={debouncedQuery ? filteredAssets : assets}
            setItems={() => {}}
            onRefresh={fetchAllData}
          />
        ) : (
          <p className="text-center body-text-secondary">
            No asset data available.
          </p>
        )}
      </section>

      {/* Filter CVE kecil */}
      <section className="flex justify-end gap-2">
        <FilterDropdown
          label="Severity"
          options={severityOptions}
          multi
          selected={selSeverities}
          onChange={setSelSeverities}
          buttonClass="bg-cyan-500 text-white"
          panelClass="w-40"
        />
        <FilterDropdown
          label="Vendor"
          options={vendorOptions}
          multi={false}
          selected={selVendor}
          onChange={setSelVendor}
          buttonClass="bg-pink-500 text-white"
          panelClass="w-40"
        />
      </section>

      {/* CVE Grid (sample preview 15 item) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {isLoading && !showBusy ? (
          <p className="text-center body-text-secondary">Loading CVEs...</p>
        ) : (
          cveCardsToShow.map((cve) => (
            <CveCard
              key={cve.id}
              cve={cve}
              onClick={() => {
                setBrowseList(null);
                setSelectedCve(cve);
                setIsDrawerOpen(true);
              }}
            />
          ))
        )}
      </section>

      {/* Drawer */}
      <CveDetailDrawer
        isOpen={isDrawerOpen}
        onClose={() => {
          setIsDrawerOpen(false);
          setSelectedCve(null);
          setBrowseList(null);
        }}
        cve={selectedCve}
        list={browseList}
        listTitle={browseTitle}
      />

      {/* Add Asset */}
      {openAdd && (
        <AddAssetModal
          onClose={() => setOpenAdd(false)}
          onSave={handleSaveAsset}
        />
      )}

      {isAutoRefresh && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-40 bg-blue-600 text-white px-3 py-1 rounded shadow-lg caption-text">
          Auto-refresh dalam {refreshCountdown} detik
        </div>
      )}
    </div>
  );
}
