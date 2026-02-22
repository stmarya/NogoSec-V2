import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  PieChart,
  Pie,
  Cell,
  Tooltip as ReTooltip,
  Legend as ReLegend,
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  BarChart,
  Bar,
} from "recharts";
import {
  FiRefreshCw,
  FiSave,
  FiDownload,
  FiFilter,
  FiCalendar,
  FiAlertTriangle,
} from "react-icons/fi";

/**
 * ReportV2 — single-file (non‑modular) page with v1 fallback
 * - Self-contained UI (filters, sections, charts, tables)
 * - Internal HTTP client w/ automatic fallback to legacy endpoints
 * - Ready to wire to /api/reports/v2/* endpoints; while missing, will try v1
 *
 * Route suggestion in App.js:
 *   <Route path="/reports/v2/live" element={<ReportV2 />} />
 */

// ======= Small fetch helpers =======
const DEFAULT_BASE =
  process.env.REACT_APP_API_BASE ||
  process.env.REACT_APP_API_BASE_URL ||
  process.env.REACT_APP_API_URL ||
  "/api";

const API_BASE = DEFAULT_BASE.replace(/\/+$/, "");

function joinApiUrl(base, path) {
  const b = String(base || "").replace(/\/+$/, "");
  const rawPath = String(path || "");
  const p = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;

  if (!b) return p;
  if (b.endsWith("/api") && p.startsWith("/api/")) {
    return `${b}${p.slice(4)}`;
  }
  return `${b}${p}`;
}

async function rawRequest(
  path,
  { method = "GET", headers = {}, body, signal } = {},
) {
  const url = joinApiUrl(API_BASE, path);
  const opts = {
    method,
    headers: {
      ...(body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body
      ? body instanceof FormData
        ? body
        : JSON.stringify(body)
      : undefined,
    signal,
    credentials: "include",
  };
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(String(res.status));
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

function qs(params) {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v == null) return;
    if (Array.isArray(v)) {
      if (v.length) p.set(k, v.join(","));
    } else if (typeof v === "boolean") {
      p.set(k, String(v));
    } else if (String(v).trim() !== "") {
      p.set(k, String(v));
    }
  });
  const s = p.toString();
  return s ? `?${s}` : "";
}

// Automatic fallback: try v2 → v1 → common alt paths
async function requestCompat(pathCandidates, opts) {
  const errors = [];
  for (const p of pathCandidates) {
    try {
      return await rawRequest(p, opts);
    } catch (e) {
      errors.push(`${p}: ${e?.message || e}`);
    }
  }
  throw new Error(errors.join(" | "));
}

// Predefined candidates for each logical endpoint
const Paths = {
  kpis: (q) => [
    `/api/reports/v2/kpis${q}`,
    `/reports/kpis${q}`,
    `/api/reports/kpis${q}`,
  ],
  severityDist: (q) => [
    `/api/reports/v2/severity-dist${q}`,
    `/reports/severity-dist${q}`,
    `/api/reports/severity-dist${q}`,
  ],
  trend: (q) => [
    `/api/reports/v2/trend${q}`,
    `/reports/trend${q}`,
    `/api/reports/trend${q}`,
  ],
  kpisQuery: () => ["/api/reports/kpis/query", "/reports/kpis/query"],
  severityDistQuery: () => [
    "/api/reports/severity-dist/query",
    "/reports/severity-dist/query",
  ],
  trendQuery: () => ["/api/reports/trend/query", "/reports/trend/query"],
  topPairs: (q) => [
    `/api/reports/v2/top-vendors-products${q}`,
    `/cves/trend/top-pairs${q}`,
    `/api/cves/trend/top-pairs${q}`,
  ],
  recentCVEs: (q) => [
    `/api/reports/v2/recent-cves${q}`,
    `/cves/recent${q}`,
    `/api/cves/recent${q}`,
  ],
  affectedAssets: (q) => [`/api/reports/v2/affected-assets${q}`],
  notable: (q) => [`/api/reports/v2/notable-findings${q}`],
  evidence: (q) => [`/api/reports/v2/evidence${q}`],
  snapshot: () => [`/api/reports/v2/snapshots`],
};

// ======= Date utilities (Asia/Jakarta) =======
const TZ = "Asia/Jakarta";
function toYMD(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
function addDays(dateStr, delta) {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + delta);
  return toYMD(d);
}
function todayStr() {
  const now = new Date();
  const locale = new Date(now.toLocaleString("en-US", { timeZone: TZ }));
  return toYMD(locale);
}
function defaultRangeLast(days = 7) {
  const end = todayStr();
  const start = addDays(end, -days + 1);
  return { start, end };
}

// ======= UI helpers =======
const PIE_COLORS = ["#0ea5e9", "#f97316", "#22c55e", "#eab308", "#9ca3af"]; // blue, orange, green, yellow, gray
const SEVERITY_ORDER = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
const CATEGORY_LIST = [
  "web attack",
  "malware",
  "malicious url",
  "remoting",
  "other",
];
const ACTIONS = ["alert", "block", "drop", "allow", "quarantine", "erase"];
const REP_STATUSES = ["queued", "running", "done", "error"];

function ucFirst(s) {
  return (
    String(s || "")
      .charAt(0)
      .toUpperCase() + String(s || "").slice(1)
  );
}
function titleCase(s) {
  return String(s || "")
    .split(" ")
    .map((t) => (t ? t[0].toUpperCase() + t.slice(1) : t))
    .join(" ");
}

// ======= Presentational mini‑components =======
function SectionHeader({ title, children }) {
  return (
    <div className="flex items-center justify-between mb-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="flex items-center gap-2 text-sm">{children}</div>
    </div>
  );
}
function Badge({ children, onClick, tone = "zinc" }) {
  const base =
    "px-2 py-1 rounded-full text-xs border cursor-pointer select-none";
  const map = {
    zinc: "border-gray-300 text-gray-700 dark:border-gray-700 dark:text-gray-300",
    green: "border-emerald-500 text-emerald-600 dark:text-emerald-400",
    orange: "border-orange-500 text-orange-600 dark:text-orange-400",
  };
  return (
    <span className={`${base} ${map[tone]}`} onClick={onClick}>
      {children}
    </span>
  );
}
function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="flex items-center gap-2 p-2 rounded border border-red-300 bg-red-50 text-red-700">
      <FiAlertTriangle />
      <span className="text-sm overflow-auto">{String(error)}</span>
      {onRetry ? (
        <button className="ml-auto text-sm underline" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}
function LoadingLine() {
  return (
    <div className="h-1 w-full animate-pulse bg-gray-200 dark:bg-gray-700 rounded" />
  );
}
function KpiCard({ label, value }) {
  return (
    <div className="p-3 rounded-lg border border-gray-200 dark:border-gray-800">
      <div className="text-xs opacity-70">{label}</div>
      <div className="text-2xl font-semibold">{value ?? "-"}</div>
    </div>
  );
}

// ======= Main Component =======
export default function ReportV2() {
  // Filters & range
  const [range, setRange] = useState(defaultRangeLast(7));
  const [filters, setFilters] = useState({
    q: "",
    categories: [],
    severities: [], // UPPERCASE
    actions: [],
    statuses: [], // optional: report status
    reputationStatuses: [], // queued/running/done/error
    client: "",
    provider: "",
    country: "",
    vendor: "",
    product: "",
    local_assets_only: true,
  });

  // Per-section state
  const [kpis, setKpis] = useState({ loading: true, data: null, error: null });
  const [sevDist, setSevDist] = useState({
    loading: true,
    data: null,
    error: null,
  });
  const [trend, setTrend] = useState({
    loading: true,
    data: null,
    error: null,
  });
  const [topPairs, setTopPairs] = useState({
    loading: true,
    data: null,
    error: null,
    mode: "local",
  });
  const [recentCVEs, setRecentCVEs] = useState({
    loading: true,
    data: null,
    error: null,
  });
  const [affected, setAffected] = useState({
    loading: true,
    data: null,
    error: null,
  });
  const [notable, setNotable] = useState({
    loading: true,
    data: null,
    error: null,
  });
  const [evidence, setEvidence] = useState({
    loading: true,
    data: null,
    error: null,
  });

  // Abort controller
  const abortRef = useRef(null);

  const queryBase = useMemo(
    () => ({
      start: range.start,
      end: range.end,
      q: filters.q,
      category: filters.categories,
      severity: filters.severities,
      action: filters.actions,
      status: filters.statuses,
      rep_status: filters.reputationStatuses,
      provider: filters.provider,
      country: filters.country,
      vendor: filters.vendor,
      product: filters.product,
      local_assets_only: filters.local_assets_only,
    }),
    [range, filters],
  );

  // Fetch all sections (with v1 fallback)
  async function fetchAll() {
    abortRef.current?.abort?.();
    const controller = new AbortController();
    abortRef.current = controller;
    const sig = controller.signal;

    setKpis((s) => ({ ...s, loading: true, error: null }));
    setSevDist((s) => ({ ...s, loading: true, error: null }));
    setTrend((s) => ({ ...s, loading: true, error: null }));
    setTopPairs((s) => ({ ...s, loading: true, error: null }));
    setRecentCVEs((s) => ({ ...s, loading: true, error: null }));
    setAffected((s) => ({ ...s, loading: true, error: null }));
    setNotable((s) => ({ ...s, loading: true, error: null }));
    setEvidence((s) => ({ ...s, loading: true, error: null }));

    try {
      const q = qs(queryBase);
      const basePayload = { ...queryBase };
      const [kpiRes, sevRes, trRes, topRes, cveRes] = await Promise.all([
        requestCompat(Paths.kpisQuery(), {
          method: "POST",
          body: basePayload,
          signal: sig,
        }),
        requestCompat(Paths.severityDistQuery(), {
          method: "POST",
          body: basePayload,
          signal: sig,
        }),
        requestCompat(Paths.trendQuery(), {
          method: "POST",
          body: { ...basePayload, group_by: "category" },
          signal: sig,
        }),
        requestCompat(
          Paths.topPairs(
            qs({ ...queryBase, limit: 10, mode: topPairs.mode || "local" }),
          ),
          { signal: sig },
        ),
        requestCompat(Paths.recentCVEs(qs({ ...queryBase, limit: 10 })), {
          signal: sig,
        }),
      ]);

      setKpis({ loading: false, data: kpiRes, error: null });
      setSevDist({ loading: false, data: sevRes, error: null });
      setTrend({ loading: false, data: trRes, error: null });
      setTopPairs((s) => ({
        ...s,
        loading: false,
        data: normalizeTopPairs(topRes),
        error: null,
      }));
      setRecentCVEs({
        loading: false,
        data: normalizeRecentCVEs(cveRes),
        error: null,
      });

      // Optional sections: try, but don't fail the whole page if 404
      try {
        const affRes = await requestCompat(
          Paths.affectedAssets(
            qs({ ...queryBase, page: 1, size: 10, sort: "-risk" }),
          ),
          { signal: sig },
        );
        setAffected({ loading: false, data: affRes, error: null });
      } catch (e) {
        setAffected({
          loading: false,
          data: null,
          error: "(optional) endpoint missing",
        });
      }

      try {
        // Prefer server narrative; else build minimal from topPairs
        const notRes = await requestCompat(
          Paths.notable(qs({ ...queryBase, topN: 3 })),
          { signal: sig },
        );
        setNotable({ loading: false, data: notRes, error: null });
      } catch (e) {
        const fallback = buildNotableFromTopPairs(normalizeTopPairs(topRes));
        setNotable({ loading: false, data: fallback, error: null });
      }

      try {
        const evRes = await requestCompat(Paths.evidence(q), { signal: sig });
        setEvidence({ loading: false, data: evRes, error: null });
      } catch (e) {
        setEvidence({
          loading: false,
          data: [],
          error: "(optional) endpoint missing",
        });
      }
    } catch (e) {
      const err = e?.message || String(e);
      setKpis((s) => ({ ...s, loading: false, error: err }));
      setSevDist((s) => ({ ...s, loading: false, error: err }));
      setTrend((s) => ({ ...s, loading: false, error: err }));
      setTopPairs((s) => ({ ...s, loading: false, error: err }));
      setRecentCVEs((s) => ({ ...s, loading: false, error: err }));
      setAffected((s) => ({ ...s, loading: false, error: err }));
      setNotable((s) => ({ ...s, loading: false, error: err }));
      setEvidence((s) => ({ ...s, loading: false, error: err }));
    }
  }

  // Auto fetch (debounced)
  useEffect(() => {
    const t = setTimeout(fetchAll, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, filters, topPairs.mode]);

  // Derived
  const sevPieData = useMemo(() => {
    const d = sevDist.data || {};
    return SEVERITY_ORDER.map((k) => ({ name: k, value: Number(d[k] || 0) }));
  }, [sevDist.data]);

  // Narrative helpers
  function renderNotableParagraphs(json) {
    if (!json || !json.top3_by_category) return null;
    const blocks = [];
    const entries = Object.entries(json.top3_by_category);
    entries.forEach(([cat, arr]) => {
      if (!Array.isArray(arr) || !arr.length) return;
      const head = titleCase(cat);
      if (cat === "cve") {
        const parts = arr
          .slice(0, 3)
          .map(
            (x) =>
              `**${x.id}** (${(
                x.severity || ""
              ).toUpperCase()}) pada ${titleCase(x.vendor || "-")} ${
                x.product || ""
              }${x.assets_impacted ? ` — ${x.assets_impacted} aset` : ""}`,
          );
        blocks.push(
          <p key={cat} className="text-sm leading-relaxed">
            Pada kategori <strong>{head}</strong>, tiga CVE paling menonjol
            adalah {parts.join(", ")}. Implikasi perlu ditinjau terhadap
            prioritas patching & eksposur aset.
          </p>,
        );
      } else {
        const parts = arr
          .slice(0, 3)
          .map((x) => `${x.name || x.id} (${x.count || 0})`);
        blocks.push(
          <p key={cat} className="text-sm leading-relaxed">
            Pada kategori <strong>{head}</strong>, pola utama adalah{" "}
            {parts.join(", ")}. Perlu monitoring rule & mitigasi pada kontrol
            terkait.
          </p>,
        );
      }
    });
    return blocks.length ? <div className="space-y-2">{blocks}</div> : null;
  }

  const activeFiltersCount = useMemo(() => {
    let n = 0;
    const v = filters;
    n += v.categories?.length || 0;
    n += v.severities?.length || 0;
    n += v.actions?.length || 0;
    n += v.statuses?.length || 0;
    n += v.reputationStatuses?.length || 0;
    n += v.q ? 1 : 0;
    n += v.client ? 1 : 0;
    n += v.provider ? 1 : 0;
    n += v.country ? 1 : 0;
    n += v.vendor ? 1 : 0;
    n += v.product ? 1 : 0;
    if (v.local_assets_only === false) n += 1;
    return n;
  }, [filters]);

  function clearAllFilters() {
    setFilters({
      q: "",
      categories: [],
      severities: [],
      actions: [],
      statuses: [],
      reputationStatuses: [],
      client: "",
      provider: "",
      country: "",
      vendor: "",
      product: "",
      local_assets_only: true,
    });
  }

  // Snapshot & Export (basic)
  async function handleGenerateSnapshot() {
    try {
      const payload = {
        title: `Report Snapshot ${range.start}..${range.end}`,
        time_range: range,
        filters,
        sections: {
          executive_summary: true,
          kpis: true,
          severity_distribution: true,
          trend: true,
          top_vendor_product: { enabled: true, mode: topPairs.mode },
          recent_cves: { enabled: true, limit: 10 },
          affected_assets: { enabled: true, limit: 10 },
          notable_findings: { enabled: true, topN: 3 },
          evidence: true,
        },
      };
      await requestCompat(Paths.snapshot(), { method: "POST", body: payload });
      alert(`Snapshot created.`);
    } catch (e) {
      alert(`Failed to create snapshot: ${e?.message || e}`);
    }
  }

  function handleExportPrint() {
    window.print();
  }

  return (
    <div className="p-4 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div>
          <h1 className="text-2xl font-bold">Reports — v2 (Live)</h1>
          <p className="text-sm text-gray-500">
            Range: {range.start} → {range.end} (TZ: Asia/Jakarta)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn btn-sm flex items-center gap-2"
            onClick={fetchAll}
          >
            <FiRefreshCw /> Refresh
          </button>
          <button
            className="btn btn-sm flex items-center gap-2"
            onClick={handleGenerateSnapshot}
          >
            <FiSave /> Generate Snapshot
          </button>
          <button
            className="btn btn-sm flex items-center gap-2"
            onClick={handleExportPrint}
          >
            <FiDownload /> Export / Print
          </button>
        </div>
      </div>

      {/* Time range controls */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <FiCalendar className="opacity-70" />
          <label className="text-sm opacity-70">Start</label>
          <input
            type="date"
            className="input input-bordered"
            value={range.start}
            onChange={(e) => setRange((r) => ({ ...r, start: e.target.value }))}
          />
          <label className="text-sm opacity-70">End</label>
          <input
            type="date"
            className="input input-bordered"
            value={range.end}
            onChange={(e) => setRange((r) => ({ ...r, end: e.target.value }))}
          />
          <div className="flex items-center gap-2 ml-2">
            <button
              className="btn btn-xs"
              onClick={() => setRange(defaultRangeLast(7))}
            >
              Last 7d
            </button>
            <button
              className="btn btn-xs"
              onClick={() => setRange(defaultRangeLast(30))}
            >
              Last 30d
            </button>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <label className="text-xs opacity-70">
            <input
              type="checkbox"
              className="mr-2 align-middle"
              checked={filters.local_assets_only !== false}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  local_assets_only: e.target.checked,
                }))
              }
            />
            Local assets only
          </label>
        </div>
      </div>

      {/* FilterBar (inline) */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4 space-y-3">
        {/* Row 1: search & severity/action chips */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center border rounded px-2 py-1 w-80">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              className="mr-2 opacity-60"
            >
              <path
                fill="currentColor"
                d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14"
              />
            </svg>
            <input
              type="text"
              placeholder="Search (IP, URL, hash, comment, ...)"
              className="w-full border-none outline-none bg-transparent"
              value={filters.q}
              onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            />
          </div>

          {/* Severity chips */}
          <div className="flex items-center gap-1">
            <span className="text-xs opacity-60 flex items-center gap-1">
              <FiFilter /> Severity:
            </span>
            {SEVERITY_ORDER.map((s) => {
              const active = (filters.severities || []).includes(s);
              return (
                <Badge
                  key={s}
                  tone={active ? "green" : "zinc"}
                  onClick={() => {
                    setFilters((f) => {
                      const set = new Set(f.severities || []);
                      set.has(s) ? set.delete(s) : set.add(s);
                      return { ...f, severities: Array.from(set) };
                    });
                  }}
                >
                  {s}
                </Badge>
              );
            })}
          </div>

          {/* Actions chips */}
          <div className="flex items-center gap-1">
            <span className="text-xs opacity-60 flex items-center gap-1">
              <FiFilter /> Action:
            </span>
            {ACTIONS.map((a) => {
              const active = (filters.actions || []).includes(a);
              return (
                <Badge
                  key={a}
                  tone={active ? "green" : "zinc"}
                  onClick={() => {
                    setFilters((f) => {
                      const set = new Set(f.actions || []);
                      set.has(a) ? set.delete(a) : set.add(a);
                      return { ...f, actions: Array.from(set) };
                    });
                  }}
                >
                  {ucFirst(a)}
                </Badge>
              );
            })}
          </div>
        </div>

        {/* Row 2: categories */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs opacity-60 flex items-center gap-1">
            <FiFilter /> Category:
          </span>
          {CATEGORY_LIST.map((c) => {
            const active = (filters.categories || []).includes(c);
            return (
              <Badge
                key={c}
                tone={active ? "green" : "zinc"}
                onClick={() => {
                  setFilters((f) => {
                    const set = new Set(f.categories || []);
                    set.has(c) ? set.delete(c) : set.add(c);
                    return { ...f, categories: Array.from(set) };
                  });
                }}
              >
                {titleCase(c)}
              </Badge>
            );
          })}
        </div>

        {/* Row 3: text inputs */}
        <div className="grid md:grid-cols-3 gap-2">
          <input
            className="input input-bordered w-full"
            placeholder="Client"
            value={filters.client}
            onChange={(e) =>
              setFilters((f) => ({ ...f, client: e.target.value }))
            }
          />
          <input
            className="input input-bordered w-full"
            placeholder="Provider"
            value={filters.provider}
            onChange={(e) =>
              setFilters((f) => ({ ...f, provider: e.target.value }))
            }
          />
          <input
            className="input input-bordered w-full"
            placeholder="Country"
            value={filters.country}
            onChange={(e) =>
              setFilters((f) => ({ ...f, country: e.target.value }))
            }
          />
        </div>
        <div className="grid md:grid-cols-2 gap-2">
          <input
            className="input input-bordered w-full"
            placeholder="Vendor (for CVE slice)"
            value={filters.vendor}
            onChange={(e) =>
              setFilters((f) => ({ ...f, vendor: e.target.value }))
            }
          />
          <input
            className="input input-bordered w-full"
            placeholder="Product (for CVE slice)"
            value={filters.product}
            onChange={(e) =>
              setFilters((f) => ({ ...f, product: e.target.value }))
            }
          />
        </div>

        {/* Row 4: reputation (optional) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-xs opacity-60 flex items-center gap-1">
              <FiFilter /> Reputation:
            </span>
            {REP_STATUSES.map((s) => {
              const active = (filters.reputationStatuses || []).includes(s);
              return (
                <Badge
                  key={s}
                  tone={active ? "green" : "zinc"}
                  onClick={() => {
                    setFilters((f) => {
                      const set = new Set(f.reputationStatuses || []);
                      set.has(s) ? set.delete(s) : set.add(s);
                      return { ...f, reputationStatuses: Array.from(set) };
                    });
                  }}
                >
                  {ucFirst(s)}
                </Badge>
              );
            })}
          </div>
        </div>

        {/* Active count + clear */}
        {activeFiltersCount > 0 ? (
          <div className="flex items-center gap-2">
            <Badge tone="orange">{activeFiltersCount} active filter(s)</Badge>
            <button className="text-xs underline" onClick={clearAllFilters}>
              Clear all
            </button>
          </div>
        ) : null}
      </div>

      {/* KPI */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
        <SectionHeader title="KPIs">
          {kpis.loading ? <LoadingLine /> : null}
        </SectionHeader>
        <ErrorBanner error={kpis.error} onRetry={fetchAll} />
        {!kpis.error && kpis.data ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard label="Total Alerts" value={kpis.data.total_alerts} />
            <KpiCard
              label="Affected Assets"
              value={kpis.data.affected_assets}
            />
            <KpiCard label="New CVEs" value={kpis.data.new_cves} />
            <KpiCard label="Incidents" value={kpis.data.incidents} />
          </div>
        ) : null}
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
          <SectionHeader title="Severity Distribution">
            {sevDist.loading ? <LoadingLine /> : null}
          </SectionHeader>
          <ErrorBanner error={sevDist.error} onRetry={fetchAll} />
          {!sevDist.error && sevPieData ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={sevPieData}
                    dataKey="value"
                    nameKey="name"
                    outerRadius={100}
                  >
                    {sevPieData.map((entry, i) => (
                      <Cell
                        key={`cell-${i}`}
                        fill={PIE_COLORS[i % PIE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <ReTooltip />
                  <ReLegend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
          <SectionHeader title="Trend (by day)">
            {trend.loading ? <LoadingLine /> : null}
          </SectionHeader>
          <ErrorBanner error={trend.error} onRetry={fetchAll} />
          {!trend.error && Array.isArray(trend.data) ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.data} margin={{ left: 8, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="date" />
                  <YAxis allowDecimals={false} />
                  {SEVERITY_ORDER.map((s, idx) => (
                    <Line
                      key={s}
                      type="monotone"
                      dataKey={s}
                      stroke={PIE_COLORS[idx % PIE_COLORS.length]}
                      dot={false}
                    />
                  ))}
                  <ReTooltip />
                  <ReLegend />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </div>
      </div>

      {/* Top Vendor/Product */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
        <SectionHeader title="Top Vendor & Product">
          <div className="flex items-center gap-2">
            <button
              className={`btn btn-xs ${
                topPairs.mode === "local" ? "btn-primary" : ""
              }`}
              onClick={() => setTopPairs((s) => ({ ...s, mode: "local" }))}
            >
              Local
            </button>
            <button
              className={`btn btn-xs ${
                topPairs.mode === "global" ? "btn-primary" : ""
              }`}
              onClick={() => setTopPairs((s) => ({ ...s, mode: "global" }))}
            >
              Global
            </button>
          </div>
        </SectionHeader>
        <ErrorBanner error={topPairs.error} onRetry={fetchAll} />
        {topPairs.loading ? <LoadingLine /> : null}
        {!topPairs.error && Array.isArray(topPairs.data) ? (
          <div className="overflow-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left border-b border-gray-200 dark:border-gray-800">
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">CRITICAL</th>
                  <th className="py-2 pr-3">HIGH</th>
                  <th className="py-2 pr-3">MEDIUM</th>
                  <th className="py-2 pr-3">LOW</th>
                </tr>
              </thead>
              <tbody>
                {topPairs.data.map((row, i) => (
                  <tr
                    key={i}
                    className="border-b border-gray-100 dark:border-gray-800"
                  >
                    <td className="py-2 pr-3">
                      {titleCase(row.vendor || "-")}
                    </td>
                    <td className="py-2 pr-3">{row.product || "-"}</td>
                    <td className="py-2 pr-3 font-medium">
                      {row.total ?? "-"}
                    </td>
                    <td className="py-2 pr-3">{row.severity?.CRITICAL ?? 0}</td>
                    <td className="py-2 pr-3">{row.severity?.HIGH ?? 0}</td>
                    <td className="py-2 pr-3">{row.severity?.MEDIUM ?? 0}</td>
                    <td className="py-2 pr-3">{row.severity?.LOW ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {/* Recent CVEs & Affected Assets */}
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
          <SectionHeader title="Recent CVEs">
            {recentCVEs.loading ? <LoadingLine /> : null}
          </SectionHeader>
          <ErrorBanner error={recentCVEs.error} onRetry={fetchAll} />
          {!recentCVEs.error && Array.isArray(recentCVEs.data) ? (
            <div className="overflow-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-gray-200 dark:border-gray-800">
                    <th className="py-2 pr-3">ID</th>
                    <th className="py-2 pr-3">Severity</th>
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Published</th>
                    <th className="py-2 pr-3">Assets</th>
                  </tr>
                </thead>
                <tbody>
                  {recentCVEs.data.map((x, i) => (
                    <tr
                      key={i}
                      className="border-b border-gray-100 dark:border-gray-800"
                    >
                      <td className="py-2 pr-3 font-medium">{x.id}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs border ${
                            x.severity === "CRITICAL"
                              ? "border-red-500 text-red-600"
                              : x.severity === "HIGH"
                                ? "border-orange-500 text-orange-600"
                                : x.severity === "MEDIUM"
                                  ? "border-yellow-500 text-yellow-600"
                                  : x.severity === "LOW"
                                    ? "border-green-500 text-green-600"
                                    : "border-gray-400 text-gray-600"
                          }`}
                        >
                          {x.severity || "-"}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {titleCase(x.vendor || "-")}
                      </td>
                      <td className="py-2 pr-3">{x.product || "-"}</td>
                      <td className="py-2 pr-3">{x.published || "-"}</td>
                      <td className="py-2 pr-3">{x.assets_impacted ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
          <SectionHeader title="Affected Assets">
            {affected.loading ? <LoadingLine /> : null}
          </SectionHeader>
          <ErrorBanner error={affected.error} onRetry={fetchAll} />
          {!affected.error && affected.data?.items ? (
            <div className="overflow-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left border-b border-gray-200 dark:border-gray-800">
                    <th className="py-2 pr-3">Asset ID</th>
                    <th className="py-2 pr-3">Hostname</th>
                    <th className="py-2 pr-3">Risk</th>
                    <th className="py-2 pr-3">Issues</th>
                  </tr>
                </thead>
                <tbody>
                  {affected.data.items.map((a, i) => (
                    <tr
                      key={i}
                      className="border-b border-gray-100 dark:border-gray-800"
                    >
                      <td className="py-2 pr-3 font-medium">
                        {a.asset_id || "-"}
                      </td>
                      <td className="py-2 pr-3">{a.hostname || "-"}</td>
                      <td className="py-2 pr-3">{a.risk || "-"}</td>
                      <td className="py-2 pr-3">{a.issues ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="text-xs opacity-60 mt-2">
                Total: {affected.data.total ?? affected.data.items.length}
              </div>
            </div>
          ) : (
            <div className="text-xs opacity-60">
              (optional) Endpoint belum tersedia.
            </div>
          )}
        </div>
      </div>

      {/* Notable Findings */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
        <SectionHeader title="Notable Findings (Top 3 per Category)">
          {notable.loading ? <LoadingLine /> : null}
        </SectionHeader>
        <ErrorBanner error={notable.error} onRetry={fetchAll} />
        {!notable.error && notable.data ? (
          <div className="prose prose-sm dark:prose-invert max-w-none">
            {renderNotableParagraphs(notable.data)}
          </div>
        ) : null}
      </div>

      {/* Evidence */}
      <div className="bg-white dark:bg-gray-900 rounded-lg shadow p-4">
        <SectionHeader title="Evidence">
          {evidence.loading ? <LoadingLine /> : null}
        </SectionHeader>
        <ErrorBanner error={evidence.error} onRetry={fetchAll} />
        {!evidence.error && Array.isArray(evidence.data) ? (
          <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
            {evidence.data.map((ev) => (
              <div key={ev.id} className="border rounded-lg overflow-hidden">
                {ev.type === "image" ? (
                  <img
                    src={ev.url}
                    alt={ev.title || ev.id}
                    className="w-full h-36 object-cover"
                  />
                ) : (
                  <div className="p-3 text-sm">
                    <div className="font-medium">{ev.title || ev.id}</div>
                    <a
                      href={ev.url}
                      className="underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open
                    </a>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs opacity-60">
            (optional) Endpoint belum tersedia.
          </div>
        )}
      </div>

      {/* Footer note */}
      <div className="text-xs opacity-60 text-center pb-6">
        Built as a single-file preview for Report v2. Fallbacks: v1 endpoints
        are auto‑used when v2 is missing.
      </div>
    </div>
  );
}

// ======= Normalizers & fallbacks =======
function normalizeTopPairs(input) {
  if (!Array.isArray(input)) return [];
  return input.map((x) => ({
    vendor: x.vendor || x.VENDOR || x.name || "",
    product: x.product || x.PRODUCT || x.title || "",
    total: x.total ?? x.count ?? 0,
    severity: x.severity || x.SEVERITY || {},
  }));
}
function normalizeRecentCVEs(input) {
  if (!Array.isArray(input)) return [];
  return input.map((x) => ({
    id: x.id || x.cve_id || x.CVE || "",
    severity: (x.severity || x.cvss_severity || "").toUpperCase(),
    vendor: x.vendor || x.VENDOR || "",
    product: x.product || x.PRODUCT || "",
    published: x.published || x.published_date || x.date || "",
    assets_impacted: x.assets_impacted ?? x.assets ?? 0,
  }));
}
function buildNotableFromTopPairs(topPairs) {
  const top3 = Array.isArray(topPairs) ? topPairs.slice(0, 3) : [];
  return {
    top3_by_category: {
      cve: top3.map((x) => ({
        id: x.product ? `${x.vendor}:${x.product}` : x.vendor || "Vendor",
        severity: "HIGH",
        vendor: x.vendor,
        product: x.product,
        assets_impacted: x.total || 0,
      })),
    },
  };
}
