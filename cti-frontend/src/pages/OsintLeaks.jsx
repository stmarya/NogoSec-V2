// src/pages/OsintLeaks.jsx — FULL FINAL VERSION (inline Filter Bar + Trend by Identity)
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import useAutoSearchFromURL from "../hooks/useAutoSearchFromURL";
import { useOutletContext, useNavigate, useLocation } from "react-router-dom";

import MetricCard from "../components/MetricCard";
import LeakTable from "../components/osint/LeakTable";
import LeakDetailDrawer from "../components/osint/LeakDetailDrawer";
import ManualUploadModal from "../components/osint/ManualUploadModal";

import {
  fetchLeakStats,
  fetchLeakBreakdown,
  fetchLeaks,
} from "../services/leaks";

// Recharts (inline charts)
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RTooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const clampPage = (v) => Math.max(1, parseInt(v || "1", 10) || 1);

// ===== Tooltip kecil yang adaptif light/dark =====
function ChartTooltip({ active, payload, label, isDark }) {
  if (!active || !payload || payload.length === 0) return null;
  const bg = isDark ? "rgba(17,24,39,.95)" : "#ffffff";
  const fg = isDark ? "#e5e7eb" : "#111827";
  const border = isDark
    ? "1px solid rgba(255,255,255,.08)"
    : "1px solid rgba(0,0,0,.06)";
  return (
    <div
      style={{
        background: bg,
        color: fg,
        border,
        borderRadius: 8,
        padding: "8px 10px",
        boxShadow: "0 6px 20px rgba(0,0,0,.15)",
      }}
    >
      {label ? (
        <div style={{ fontSize: 12, opacity: 0.8, marginBottom: 4 }}>
          {label}
        </div>
      ) : null}
      {payload.map((p, i) => (
        <div
          key={i}
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            fontSize: 13,
          }}
        >
          <span
            style={{
              width: 10,
              height: 10,
              background: p.color,
              display: "inline-block",
              borderRadius: 2,
            }}
          />
          <span style={{ opacity: 0.9 }}>{p.name || p.dataKey}</span>
          <span style={{ marginLeft: "auto", fontWeight: 600 }}>
            {typeof p.value === "number" ? p.value.toLocaleString() : p.value}
          </span>
        </div>
      ))}
    </div>
  );
}

// Palet warna + hashing agar warna stabil per identity
const PALETTE = [
  "#fb7185",
  "#a78bfa",
  "#60a5fa",
  "#34d399",
  "#fbbf24",
  "#22d3ee",
  "#f97316",
  "#84cc16",
  "#f472b6",
  "#06b6d4",
  "#c084fc",
  "#10b981",
];
function hashColorKey(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

// dataKey pada <Line> tidak boleh pakai path “a.b” (risk ditafsir nested)
// jadi buat key aman + map ke label display
function makeSafeKey(label) {
  const raw = String(label || "");
  // ambil 8 char hash biar ringkas
  let h = 0;
  for (let i = 0; i < raw.length; i++) h = (h * 33 + raw.charCodeAt(i)) >>> 0;
  const short = (h >>> 0).toString(36).slice(0, 8);
  return `id_${short}`;
}

export default function OsintLeaks() {
  const { registerTopBar } = useOutletContext();
  const navigate = useNavigate();
  const location = useLocation();

  // ---- filters & paging + auto search dari URL
  const [query, setQuery] = useState("");
  const handleSearch = useCallback((q) => {
    setQuery(q);
    setPage(1);
  }, []);
  const { q: incomingQ } = useAutoSearchFromURL(handleSearch);

  useEffect(() => {
    if (incomingQ && incomingQ !== query) setQuery(incomingQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingQ]);

  const [severity, setSeverity] = useState("all"); // all|low|medium|high|critical
  const [status, setStatus] = useState("all"); // all|new|investigating|resolved|closed

  // simpan sebagai string 'YYYY-MM-DD' (aman timezone untuk API)
  const [dateRange, setDateRange] = useState({ start: "", end: "" });

  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);

  // ---- data
  const [stats, setStats] = useState(null);
  const [breakdown, setBreakdown] = useState({
    byType: [],
    bySource: [],
    bySeverity: [],
  });
  const [rows, setRows] = useState([]);
  const [displayRows, setDisplayRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const hasLoadedOnce = useRef(false);

  // Data untuk linechart by identity
  const [trendByIdentityWide, setTrendByIdentityWide] = useState([]); // [{date, k1, k2, ...}]
  const [identityKeysAll, setIdentityKeysAll] = useState([]); // semua safeKey utk <Line>
  const [identityLegendKeys, setIdentityLegendKeys] = useState([]); // top-10 safeKey utk Legend
  const [displayNameMap, setDisplayNameMap] = useState({}); // safeKey -> label asli
  const [colorMap, setColorMap] = useState({}); // safeKey -> color
  const [hidden, setHidden] = useState({}); // toggle utk legend items

  // loader tipis jika >300ms
  const [showBusy, setShowBusy] = useState(false);
  useEffect(() => {
    let t;
    if (loading) t = setTimeout(() => setShowBusy(true), 300);
    else setShowBusy(false);
    return () => clearTimeout(t);
  }, [loading]);

  // UI
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeLeak, setActiveLeak] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);

  // --- INIT from URL (semua filter KECUALI q karena sudah ditangani hook)
  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    const sev = sp.get("severity") || "all";
    const stat = sp.get("status") || "all";
    const s = sp.get("start") || "";
    const e = sp.get("end") || "";
    const p = clampPage(sp.get("page"));
    setSeverity(sev);
    setStatus(stat);
    setDateRange({ start: s, end: e });
    setPage(p);
  }, [location.search]);

  // debounce search
  const [debouncedQuery, setDebouncedQuery] = useState(query);
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 400);
    return () => clearTimeout(t);
  }, [query]);

  // params
  const baseParams = useMemo(() => {
    const p = {
      query: debouncedQuery || undefined,
      severity: severity !== "all" ? severity : undefined,
      status: status !== "all" ? status : undefined,
    };
    if (dateRange.start && dateRange.end) {
      p.start = dateRange.start;
      p.end = dateRange.end;
    }
    return p;
  }, [debouncedQuery, severity, status, dateRange.start, dateRange.end]);

  const listParams = useMemo(
    () => ({ ...baseParams, page, size }),
    [baseParams, page, size]
  );

  // reset ke page 1 kalau filter berubah
  useEffect(
    () => setPage(1),
    [debouncedQuery, severity, status, dateRange.start, dateRange.end]
  );

  // fetch stats & breakdown (pie)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [s, b] = await Promise.all([
          fetchLeakStats(baseParams),
          fetchLeakBreakdown(baseParams),
        ]);
        if (!cancelled) {
          setStats(s || null);
          setBreakdown({
            byType: b?.byType || [],
            bySource: b?.bySource || [],
            bySeverity: b?.bySeverity || [],
          });
        }
      } catch (e) {
        console.error("Stats/breakdown error", e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseParams]);

  useEffect(() => {
    hasLoadedOnce.current = false;
  }, [baseParams]);

  // fetch table (no flicker saat paging)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const data = await fetchLeaks(listParams);
        if (!cancelled) {
          const items = data?.items || [];
          setRows(items);
          setDisplayRows(items);
          setTotal(data?.total || 0);
          hasLoadedOnce.current = true;
        }
      } catch (e) {
        console.error("Leaks fetch error", e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [listParams]);
  // ===== Aggregasi untuk "Findings Over Time" by Identity (Top-10 legend, densified) =====
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const MAX = 5000;
        const PAGE_SIZE = 1000;
        let pageNo = 1;
        let collected = [];
        while (true) {
          const res = await fetchLeaks({
            ...baseParams,
            page: pageNo,
            size: PAGE_SIZE,
          });
          const batch = res?.items || [];
          collected = collected.concat(batch);
          const totalItems = res?.total || batch.length;
          if (collected.length >= totalItems || collected.length >= MAX) break;
          pageNo += 1;
        }
        if (cancelled) return;

        // 1) Ambil label identity dan tanggal dari created_at (fallback found_at)
        const totals = {}; // safeKey -> total count
        const nameMap = {}; // safeKey -> display label
        const color = {}; // safeKey -> color
        const byDate = {}; // "YYYY-MM-DD" -> { [safeKey]: count }

        // bantu: kembalikan label identity yang diprioritaskan ke identity_plain
        const pickIdentity = (it) =>
          it.identity_plain ||
          (it.identities && it.identities[0] && it.identities[0].masked) ||
          "(unknown)";

        let minD = null,
          maxD = null;
        for (const it of collected) {
          const dstr = (it.created_at || it.found_at || "").slice(0, 10);
          if (!dstr) continue;

          // track min/max tanggal di data
          if (!minD || dstr < minD) minD = dstr;
          if (!maxD || dstr > maxD) maxD = dstr;

          const label = pickIdentity(it);
          const key = makeSafeKey(label);

          if (!nameMap[key]) {
            nameMap[key] = label;
            color[key] = hashColorKey(label.toLowerCase());
          }
          totals[key] = (totals[key] || 0) + 1;

          if (!byDate[dstr]) byDate[dstr] = {};
          byDate[dstr][key] = (byDate[dstr][key] || 0) + 1;
        }

        // 2) Tentukan rentang densify: pakai filter start/end jika ada; kalau tidak, pakai min/max dari data
        const startDate =
          dateRange.start && dateRange.end ? dateRange.start : minD || "";
        const endDate =
          dateRange.start && dateRange.end ? dateRange.end : maxD || "";
        if (!startDate || !endDate) {
          // tidak ada data sama sekali pada rentang -> kosongkan grafik
          setTrendByIdentityWide([]);
          setIdentityKeysAll([]);
          setIdentityLegendKeys([]);
          setDisplayNameMap({});
          setColorMap({});
          setHidden({});
          return;
        }

        // 3) Densify hari demi hari (generate semua tanggal dan isi 0 bila kosong)
        const allKeys = Object.keys(totals).sort(
          (a, b) => (totals[b] || 0) - (totals[a] || 0)
        );
        const legendKeys = allKeys.slice(0, 10);

        const days = [];
        for (
          let d = new Date(startDate);
          d <= new Date(endDate);
          d.setDate(d.getDate() + 1)
        ) {
          days.push(new Date(d));
        }

        const dataWide = days.map((d) => {
          const yyyy = d.getFullYear();
          const mm = String(d.getMonth() + 1).padStart(2, "0");
          const dd = String(d.getDate()).padStart(2, "0");
          const keyDate = `${yyyy}-${mm}-${dd}`;
          const row = { date: keyDate };
          // isi 0 untuk setiap identity (agar semua titik muncul)
          for (const k of allKeys) row[k] = 0;
          // timpa dengan count yang ada
          const x = byDate[keyDate];
          if (x) for (const k of Object.keys(x)) row[k] = x[k];
          return row;
        });

        setTrendByIdentityWide(dataWide);
        setIdentityKeysAll(allKeys);
        setIdentityLegendKeys(legendKeys);
        setDisplayNameMap(nameMap);
        setColorMap(color);
        setHidden({}); // reset legend tiap filter berubah
      } catch (e) {
        console.error("Build trend by identity error", e);
        setTrendByIdentityWide([]);
        setIdentityKeysAll([]);
        setIdentityLegendKeys([]);
        setDisplayNameMap({});
        setColorMap({});
      }
    })();
    return () => {
      cancelled = true;
    };
    // depend pada baseParams & dateRange supaya ikut ganti saat filter/kalender berubah
  }, [baseParams, dateRange.start, dateRange.end]);

  // dipanggil setelah upload sukses dari modal
  const onUploaded = async () => {
    try {
      const data = await fetchLeaks({ ...listParams, page: 1 });
      setPage(1);
      const items = data?.items || [];
      setRows(items);
      setDisplayRows(items);
      setTotal(data?.total || 0);
      hasLoadedOnce.current = true;
    } catch (e) {
      console.error(e);
    }
  };

  // Apply & Reset (sinkronkan URL supaya deep-linkable)
  const applyFiltersToURL = useCallback(
    (override = {}) => {
      const sp = new URLSearchParams(location.search);
      const put = (k, v) => {
        if (v === undefined || v === null || v === "") sp.delete(k);
        else sp.set(k, String(v));
      };
      put("q", override.q ?? query);
      put("severity", override.severity ?? severity);
      put("status", override.status ?? status);
      put("start", override.start ?? dateRange.start);
      put("end", override.end ?? dateRange.end);
      put("page", override.page ?? 1); // setiap apply -> page 1
      navigate(`${location.pathname}?${sp.toString()}`, { replace: true });
    },
    [
      navigate,
      location.pathname,
      location.search,
      query,
      severity,
      status,
      dateRange,
    ]
  );

  const onResetFilters = useCallback(() => {
    setQuery("");
    setSeverity("all");
    setStatus("all");
    setDateRange({ start: "", end: "" });
    setPage(1);
    navigate(location.pathname, { replace: true });
  }, [navigate, location.pathname]);

  // TopBar: search + (opsional) dropdown filter
  useEffect(() => {
    registerTopBar({
      title: "OSINT Leak",
      searchValue: query,
      onSearchChange: (v) => {
        setQuery(v);
        const sp = new URLSearchParams(location.search);
        if (v) sp.set("q", v);
        else sp.delete("q");
        window.history.replaceState(
          {},
          "",
          `${location.pathname}?${sp.toString()}`
        );
      },
      onSearchSubmit: (v) => {
        const val = v ?? "";
        setQuery(val);
        applyFiltersToURL({ q: val, page: 1 });
      },
      filtersConfig: [
        {
          id: "severity",
          type: "select",
          value: severity,
          onChange: setSeverity,
          options: [
            { label: "ALL", value: "all" },
            { label: "LOW", value: "low" },
            { label: "MEDIUM", value: "medium" },
            { label: "HIGH", value: "high" },
            { label: "CRITICAL", value: "critical" },
          ],
        },
        {
          id: "status",
          type: "select",
          value: status,
          onChange: setStatus,
          options: [
            { label: "ALL", value: "all" },
            { label: "NEW", value: "new" },
            { label: "INVESTIGATING", value: "investigating" },
            { label: "RESOLVED", value: "resolved" },
            { label: "CLOSED", value: "closed" },
          ],
        },
      ],
      onAdd: () => setUploadOpen(true),
    });
  }, [
    registerTopBar,
    query,
    severity,
    status,
    dateRange,
    location.pathname,
    location.search,
    applyFiltersToURL,
  ]);

  // ===== THEME =====
  const kpiTileClass =
    "rounded-lg bg-white dark:bg-gray-800 p-6 flex flex-col items-center justify-center h-32 shadow-sm hover:shadow-md border border-gray-200 dark:border-gray-700/40";
  const panelClass =
    "rounded-lg bg-white dark:bg-gray-800 p-5 shadow-sm border border-gray-200 dark:border-gray-700/40";
  const tableShowsSkeleton = loading && !hasLoadedOnce.current;

  // ===== Helpers untuk Pie Charts =====
  const gridStroke = "rgba(148,163,184,0.25)";
  const pieBySeverity = useMemo(() => {
    const raw = breakdown?.bySeverity || [];
    const norm = raw.map((d) => ({
      name: (d.name || d.severity || "").toUpperCase(),
      value: Number(d.value ?? d.count ?? 0),
    }));
    const order = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
    return order.map(
      (k) => norm.find((x) => x.name === k) || { name: k, value: 0 }
    );
  }, [breakdown]);

  const pieByType = useMemo(
    () =>
      (breakdown?.byType || []).map((d) => ({
        name: d.name || d.type || "-",
        value: Number(d.value ?? d.count ?? 0),
      })),
    [breakdown]
  );

  const pieBySource = useMemo(
    () =>
      (breakdown?.bySource || []).map((d) => ({
        name: d.name || d.source || d.src || "-",
        value: Number(d.value ?? d.count ?? 0),
      })),
    [breakdown]
  );

  const sevColors = {
    CRITICAL: "#06b6d4",
    HIGH: "#facc15",
    MEDIUM: "#f97316",
    LOW: "#fb7185",
    UNKNOWN: "#a3a3a3",
  };
  const typeColors = [
    "#3b82f6",
    "#06b6d4",
    "#10b981",
    "#a78bfa",
    "#f97316",
    "#f43f5e",
    "#84cc16",
  ];

  return (
    <div className="w-full py-3 space-y-5 md:space-y-6">
      {showBusy && (
        <div className="fixed top-16 left-0 right-0 z-40 h-[2px] bg-gradient-to-r from-blue-500 via-cyan-400 to-blue-500 animate-pulse" />
      )}

      {/* === Inline Filter Bar === */}
      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-4">
          <label className="block text-sm mb-1">Search</label>
          <input
            className="w-full rounded-lg border px-3 py-2 bg-white dark:bg-gray-800"
            placeholder="domain, url, identity, status…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && applyFiltersToURL({})}
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm mb-1">Severity</label>
          <select
            className="w-full rounded-lg border px-3 py-2 bg-white dark:bg-gray-800"
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
          >
            {["all", "low", "medium", "high", "critical"].map((v) => (
              <option key={v} value={v}>
                {v.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm mb-1">Status</label>
          <select
            className="w-full rounded-lg border px-3 py-2 bg-white dark:bg-gray-800"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            {["all", "new", "investigating", "resolved", "closed"].map((v) => (
              <option key={v} value={v}>
                {v.toUpperCase()}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm mb-1">Start date</label>
          <input
            type="date"
            className="w-full rounded-lg border px-3 py-2 bg-white dark:bg-gray-800"
            value={dateRange.start}
            max={dateRange.end || undefined}
            onChange={(e) =>
              setDateRange((d) => ({ ...d, start: e.target.value }))
            }
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-sm mb-1">End date</label>
          <input
            type="date"
            className="w-full rounded-lg border px-3 py-2 bg-white dark:bg-gray-800"
            value={dateRange.end}
            min={dateRange.start || undefined}
            onChange={(e) =>
              setDateRange((d) => ({ ...d, end: e.target.value }))
            }
          />
        </div>

        <div className="lg:col-span-12 flex items-center justify-end gap-2">
          <button
            className="px-4 py-2 rounded-lg border bg-gray-50 hover:bg-gray-100"
            onClick={onResetFilters}
          >
            Reset
          </button>
          <button
            className="px-4 py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-700"
            onClick={() => applyFiltersToURL({})}
          >
            Apply
          </button>
        </div>
      </section>

      {/* KPI */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { title: "Total Leaks", value: stats?.total ?? "-" },
          { title: "New This Week", value: stats?.newThisWeek ?? "-" },
          { title: "Exposed Accounts", value: stats?.exposedAccounts ?? "-" },
          { title: "Sources Coverage", value: stats?.sources ?? "-" },
        ].map((card) => (
          <div key={card.title} className={kpiTileClass}>
            <MetricCard
              title={card.title}
              value={card.value}
              change={null}
              tooltip={null}
              className="w-full text-center [&_h3]:text-[clamp(1rem,2vw,1.5rem)] [&_.value]:text-[clamp(1.5rem,4vw,2.5rem)]"
            />
          </div>
        ))}
      </section>

      {/* ===== Findings Over Time (by Identity) — uses created_at (fallback found_at) ===== */}
      <section className={panelClass}>
        <h3 className="text-lg font-semibold mb-4">
          Findings Over Time (by Identity)
        </h3>
        <div className="w-full" style={{ height: 260 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={trendByIdentityWide}
              margin={{ top: 5, right: 8, left: 0, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={36} />
              <RTooltip content={<ChartTooltip isDark={false} />} />
              <Legend
                verticalAlign="bottom"
                align="center"
                wrapperStyle={{ paddingTop: 6 }}
                // Legend hanya top-10 items
                payload={identityLegendKeys.map((k) => ({
                  value: displayNameMap[k] || k,
                  color: colorMap[k] || "#999",
                  type: "line",
                  id: k,
                }))}
                content={(props) => {
                  const payload = props.payload || [];
                  return (
                    <ul className="flex flex-wrap gap-4 text-xs md:text-sm mt-2">
                      {payload.map((entry) => {
                        const key = entry.id || entry.value;
                        const off = !!hidden[key];
                        return (
                          <li
                            key={key}
                            onClick={() =>
                              setHidden((h) => ({ ...h, [key]: !h[key] }))
                            }
                            className={`flex items-center gap-2 cursor-pointer select-none ${
                              off ? "opacity-45 line-through" : "opacity-90"
                            } hover:opacity-100`}
                            title={off ? "Show" : "Hide"}
                          >
                            <span
                              className="inline-block w-3 h-3 rounded-full"
                              style={{ backgroundColor: entry.color }}
                            />
                            <span>{entry.value}</span>
                          </li>
                        );
                      })}
                    </ul>
                  );
                }}
              />
              {/* Render semua identity agar semuanya muncul di tooltip */}
              {identityKeysAll.map((k) =>
                hidden[k] ? null : (
                  <Line
                    key={k}
                    type="monotone"
                    dataKey={k}
                    name={displayNameMap[k] || k}
                    stroke={colorMap[k] || "#999"}
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 5 }}
                    isAnimationActive={trendByIdentityWide.length > 1}
                    animationDuration={700}
                    animationEasing="ease-out"
                    connectNulls
                  />
                )
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* ===== Breakdown Pies ===== */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <section className={panelClass}>
          <h3 className="text-lg font-semibold mb-4">By Severity</h3>
          <div className="w-full" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieBySeverity}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {pieBySeverity.map((entry, i) => (
                    <Cell
                      key={`sev-${i}`}
                      fill={
                        {
                          CRITICAL: "#06b6d4",
                          HIGH: "#facc15",
                          MEDIUM: "#f97316",
                          LOW: "#fb7185",
                          UNKNOWN: "#a3a3a3",
                        }[entry.name] || "#9ca3af"
                      }
                    />
                  ))}
                </Pie>
                <RTooltip content={<ChartTooltip isDark={false} />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className={panelClass}>
          <h3 className="text-lg font-semibold mb-4">By Data Type</h3>
          <div className="w-full" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieByType}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {pieByType.map((_, i) => (
                    <Cell
                      key={`type-${i}`}
                      fill={
                        [
                          "#3b82f6",
                          "#06b6d4",
                          "#10b981",
                          "#a78bfa",
                          "#f97316",
                          "#f43f5e",
                          "#84cc16",
                        ][i % 7]
                      }
                    />
                  ))}
                </Pie>
                <RTooltip content={<ChartTooltip isDark={false} />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className={panelClass}>
          <h3 className="text-lg font-semibold mb-4">By Source</h3>
          <div className="w-full" style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieBySource}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={60}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {pieBySource.map((d, i) => (
                    <Cell
                      key={`src-${i}`}
                      fill={hashColorKey((d.name || "").toLowerCase())}
                    />
                  ))}
                </Pie>
                <RTooltip content={<ChartTooltip isDark={false} />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Table – tanpa flicker saat paging */}
      <LeakTable
        rows={displayRows}
        loading={tableShowsSkeleton}
        page={page}
        size={size}
        total={total}
        onPageChange={setPage}
        onSizeChange={(n) => {
          setSize(n);
          setPage(1);
        }}
        onRowView={(row) => {
          setActiveLeak(row);
          setDrawerOpen(true);
        }}
        aria-live="polite"
      />

      {/* Floating Add (Upload) */}
      <button
        type="button"
        onClick={() => setUploadOpen(true)}
        className="fixed bottom-6 right-6 z-50 h-14 w-14 rounded-full bg-blue-600 text-white shadow-lg hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-400"
        aria-label="Add leak upload"
        title="Add / Upload leaks"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="currentColor"
          className="h-7 w-7"
        >
          <path d="M12 5c.552 0 1 .448 1 1v5h5c.552 0 1 .448 1 1s-.448 1-1 1h-5v5c0 .552-.448 1-1 1s-1-.448-1-1v-5H6c-.552 0-1-.448-1-1s.448-1 1-1h5V6c0-.552.448-1 1-1z" />
        </svg>
      </button>

      {/* Drawer & Upload */}
      <LeakDetailDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        leak={activeLeak}
      />
      <ManualUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={onUploaded}
      />
    </div>
  );
}
