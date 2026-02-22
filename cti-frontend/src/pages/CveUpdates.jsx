// src/pages/CveUpdates.jsx (FULL FINAL VERSION)
// — Sinkron dengan Global TimeRangeKit (TopBar)
// — Responsive UI/UX: sticky action bar, mobile cards (table fallback), responsive drawer (full-screen on mobile),
//   better spacing/typography, scroll containment lebih rapi
// — Panels: KPI, Severity donut, Trend, Data Freshness/Coverage, Watchlist (local)
// — Fallback endpoints berlapis agar selalu tampil data
// — Pagination server → fallback client-side
// — FIX: anti race-condition (loading/items), pagination unknown-total, unique keys

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";

import useAutoSearchFromURL from "../hooks/useAutoSearchFromURL";
import api, { isAbort, notifications } from "../services/api";
import { useTimeRangeParams, DateHelpers } from "../components/TimeRangeKit";

// Recharts
import {
  ResponsiveContainer,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RTooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";

const DEFAULT_PAGE_SIZE = 20;
const AGG_SAMPLE_SIZE = 1000; // best-effort sample untuk panel Coverage/Watchlist

function classNames(...xs) {
  return xs.filter(Boolean).join(" ");
}

function normalizeList(data) {
  const raw = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data)
    ? data
    : Array.isArray(data?.results)
    ? data.results
    : [];

  return raw.map((r) => ({
    cve_id: r.cve_id || r.id || r.CVE_ID || "",
    vendor: r.vendor || r.vendor_name || "",
    product: r.product || r.product_name || "",
    summary:
      r.summary ||
      r.description ||
      (Array.isArray(r.descriptions)
        ? r.descriptions.find((d) => d.lang === "en")?.value
        : "") ||
      "",
    severity: String(r.severity || r.baseSeverity || "UNKNOWN").toUpperCase(),
    published:
      r.published ||
      r.published_date ||
      (r.date && String(r.date).slice(0, 10)) ||
      "",
    modified: r.modified || r.last_modified || r.lastModified || "",
    change_type:
      r.change_type ||
      r.changeType ||
      (r.is_new ? "NEW" : r.is_updated ? "UPDATED" : "UPDATED"),
  }));
}

function normalizeTrend(data) {
  const raw = Array.isArray(data?.items)
    ? data.items
    : Array.isArray(data)
    ? data
    : Array.isArray(data?.results)
    ? data.results
    : [];

  return raw
    .map((r) => {
      const date = r.date || r.day || r.ts || r.time || r.d || "";
      const count =
        typeof r.count === "number"
          ? r.count
          : typeof r.total === "number"
          ? r.total
          : typeof r.value === "number"
          ? r.value
          : null;

      const extra = {};
      for (const [k, v] of Object.entries(r || {})) {
        if (
          typeof v === "number" &&
          k !== "count" &&
          k !== "total" &&
          k !== "value"
        ) {
          extra[k] = v;
        }
      }

      return { date, count, ...extra };
    })
    .filter((x) => x.date);
}

function getHttpStatus(err) {
  return (
    err?.status ??
    err?.response?.status ??
    err?.data?.status ??
    err?.response?.data?.status ??
    null
  );
}

function getHasMoreFromResponse(data) {
  const v =
    data?.has_more ?? data?.hasMore ?? data?.has_next ?? data?.hasNext ?? null;
  if (typeof v === "boolean") return v;
  return Boolean(
    data?.next ||
      data?.next_page ||
      data?.nextPage ||
      data?.next_cursor ||
      data?.nextCursor
  );
}

function safeUpper(s, fallback = "") {
  return String(s || fallback)
    .trim()
    .toUpperCase();
}

function fmtNum(n) {
  if (typeof n !== "number" || Number.isNaN(n)) return "—";
  try {
    return new Intl.NumberFormat(undefined, { notation: "compact" }).format(n);
  } catch {
    return String(n);
  }
}

function toCSV(rows) {
  const headers = [
    "CVE",
    "Vendor",
    "Product",
    "Severity",
    "Published",
    "Modified",
    "ChangeType",
    "Summary",
  ];

  const escape = (v) => {
    const s = String(v ?? "");
    if (s.includes('"') || s.includes(",") || s.includes("\n")) {
      return `"${s.replaceAll('"', '""')}"`;
    }
    return s;
  };

  const lines = [headers.join(",")];
  for (const r of rows || []) {
    lines.push(
      [
        r.cve_id,
        r.vendor,
        r.product,
        r.severity,
        r.published,
        r.modified,
        r.change_type,
        r.summary,
      ]
        .map(escape)
        .join(",")
    );
  }
  return lines.join("\n");
}

const PALETTE = {
  CRITICAL: "#ef4444",
  HIGH: "#f97316",
  MEDIUM: "#eab308",
  LOW: "#22c55e",
  UNKNOWN: "#64748b",
  NEW: "#3b82f6",
  UPDATED: "#a855f7",
  REANALYZED: "#6366f1",
  OTHER: "#94a3b8",
};

const CARD =
  "rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-950/40";
const CARD_PAD = "p-4 sm:p-5";
const CARD_TITLE = "text-sm font-semibold text-gray-900 dark:text-gray-100";
const MUTED = "text-gray-600 dark:text-gray-300";
const MUTED2 = "text-gray-500 dark:text-gray-400";

function Pill({ children }) {
  return (
    <span className="rounded-full border border-gray-200 bg-gray-50 px-2.5 py-1 text-[11px] font-semibold text-gray-600 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-300">
      {children}
    </span>
  );
}

function Button({ children, onClick, disabled, title, variant = "ghost" }) {
  const base =
    "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium transition border focus:outline-none focus:ring-2 focus:ring-blue-200 disabled:opacity-50 disabled:pointer-events-none dark:focus:ring-blue-500/30";
  const variants = {
    ghost:
      "border-gray-200 hover:bg-gray-50 text-gray-800 dark:border-gray-700 dark:hover:bg-gray-900/60 dark:text-gray-200",
    primary:
      "border-blue-600 bg-blue-600 text-white hover:bg-blue-700 dark:border-blue-500 dark:bg-blue-500 dark:hover:bg-blue-600",
    danger:
      "border-red-600 bg-red-600 text-white hover:bg-red-700 dark:border-red-500 dark:bg-red-500 dark:hover:bg-red-600",
  };

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={classNames(base, variants[variant] || variants.ghost)}
      type="button"
    >
      {children}
    </button>
  );
}

const SeverityBadge = ({ level }) => {
  const base =
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold border";
  const map = {
    CRITICAL:
      "bg-red-100 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-900/50",
    HIGH: "bg-orange-100 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-200 dark:border-orange-900/50",
    MEDIUM:
      "bg-yellow-100 text-yellow-700 border-yellow-200 dark:bg-yellow-950/40 dark:text-yellow-200 dark:border-yellow-900/50",
    LOW: "bg-green-100 text-green-700 border-green-200 dark:bg-green-950/40 dark:text-green-200 dark:border-green-900/50",
    UNKNOWN:
      "bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700",
  };
  return (
    <span className={classNames(base, map[level] || map.UNKNOWN)}>
      {level || "UNKNOWN"}
    </span>
  );
};

const ChangeTypeTag = ({ type }) => {
  const base =
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase border";
  const map = {
    NEW: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-900/50",
    UPDATED:
      "bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-200 dark:border-purple-900/50",
    REANALYZED:
      "bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-900/50",
  };
  return (
    <span
      className={classNames(
        base,
        map[type] ||
          "bg-gray-100 text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
      )}
    >
      {type || "UPDATED"}
    </span>
  );
};

function StatCard({ title, value, sub, hint }) {
  return (
    <div className={classNames(CARD, "p-4 sm:p-5")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {title}
          </div>
          <div className="mt-1 text-2xl font-semibold text-gray-900 dark:text-gray-100">
            {value}
          </div>
          {sub ? (
            <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {sub}
            </div>
          ) : null}
        </div>
        {hint ? <Pill>{hint}</Pill> : null}
      </div>
    </div>
  );
}

function MobileRowCard({ row, onPreview }) {
  return (
    <div className={classNames(CARD, "p-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {row.cve_id ? (
              <Link
                to={`/cve/${encodeURIComponent(row.cve_id)}`}
                className="truncate text-sm font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300"
              >
                {row.cve_id}
              </Link>
            ) : (
              <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                —
              </span>
            )}
            <SeverityBadge level={row.severity} />
          </div>

          <div className="mt-2 space-y-1">
            <div className="text-sm font-medium text-gray-900 dark:text-gray-100">
              {row.vendor || "—"}
            </div>
            <div className="text-sm text-gray-500 dark:text-gray-400">
              {row.product || "—"}
            </div>
            {row.summary ? (
              <div className="line-clamp-2 text-xs text-gray-500 dark:text-gray-400">
                {row.summary}
              </div>
            ) : null}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-xl border border-gray-100 p-2 dark:border-gray-800">
              <div className={MUTED2}>Published</div>
              <div className="mt-0.5 font-semibold text-gray-900 dark:text-gray-100">
                {row.published || "—"}
              </div>
            </div>
            <div className="rounded-xl border border-gray-100 p-2 dark:border-gray-800">
              <div className={MUTED2}>Modified</div>
              <div className="mt-0.5 font-semibold text-gray-900 dark:text-gray-100">
                {row.modified || "—"}
              </div>
            </div>
          </div>

          <div className="mt-2">
            <ChangeTypeTag type={row.change_type} />
          </div>
        </div>

        <div className="shrink-0">
          <div className="flex flex-col gap-2">
            <Button
              onClick={() => onPreview?.(row.cve_id)}
              disabled={!row.cve_id}
              title="Preview detail"
            >
              Preview
            </Button>
            <Link
              to={`/cve/${encodeURIComponent(row.cve_id || "")}`}
              className={classNames(
                "inline-flex items-center justify-center rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium transition hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-900/60 dark:text-gray-200",
                !row.cve_id && "pointer-events-none opacity-50"
              )}
              title="Open detail page"
            >
              Open
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CveUpdates() {
  // Abort controllers
  const listAbortRef = useRef(null);
  const detailAbortRef = useRef(null);
  const insightsAbortRef = useRef(null);

  // Request guards (anti race condition)
  const listReqIdRef = useRef(0);
  const detailReqIdRef = useRef(0);
  const insightsReqIdRef = useRef(0);

  // ====== Query dari TopBar global (search term) + auto search dari URL ======
  const [q, setQ] = useState("");
  const triggerSearch = useCallback((nextQ) => {
    const v = String(nextQ || "");
    setQ(v);
    setPage(1);
    try {
      window.dispatchEvent(
        new CustomEvent("global:search", { detail: { q: v } })
      );
    } catch {}
  }, []);

  const handleSearch = useCallback(
    (query) => {
      triggerSearch(query);
    },
    [triggerSearch]
  );

  const { q: incomingQ } = useAutoSearchFromURL(handleSearch);
  useEffect(() => {
    if (incomingQ && incomingQ !== q) triggerSearch(incomingQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingQ]);

  // ====== Rentang tanggal dari Global TimeRangeKit ======
  const { toISODate, today, addDays } = DateHelpers;
  const { startStr, endStr } = useTimeRangeParams();
  const hasGlobalRange = Boolean(startStr || endStr);

  const fallbackStart = useMemo(
    () => toISODate(addDays(today(), -90)),
    [toISODate, addDays, today]
  );
  const fallbackEnd = useMemo(() => toISODate(today()), [toISODate, today]);

  // Manual all-time toggle
  const [forceAllTime, setForceAllTime] = useState(false);

  const rangeStart = hasGlobalRange ? startStr || fallbackStart : fallbackStart;
  const rangeEnd = hasGlobalRange ? endStr || fallbackEnd : fallbackEnd;

  // Pagination
  const [page, setPage] = useState(1);
  const pageSize = DEFAULT_PAGE_SIZE;

  // Data table
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(null); // number | null
  const [pagingMode, setPagingMode] = useState("server"); // "server" | "server_unknown" | "client"
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Detail drawer
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState(null);

  // Insights panels
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState("");

  const [kpiTotal, setKpiTotal] = useState(null);
  const [severityStats, setSeverityStats] = useState({
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    UNKNOWN: 0,
  });
  const [trend, setTrend] = useState([]);
  const [trendKeys, setTrendKeys] = useState([]);

  const [aggSample, setAggSample] = useState([]);
  const [aggMeta, setAggMeta] = useState({
    sampleSize: 0,
    total: null,
    isSample: false,
    note: "",
  });

  const [coverage, setCoverage] = useState({
    lastModifiedMax: "",
    lastPublishedMax: "",
    missingVendor: 0,
    missingProduct: 0,
    unknownSeverity: 0,
    uniqueVendors: 0,
    uniqueProducts: 0,
  });

  // Watchlist (local)
  const WATCH_KEY = "ctiapp:cve_updates_watch_terms";
  const [watchTerm, setWatchTerm] = useState("");
  const [watchTerms, setWatchTerms] = useState(() => {
    try {
      const raw = localStorage.getItem(WATCH_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(watchTerms));
    } catch {}
  }, [watchTerms]);

  // Sync pencarian dari TopBar (event global)
  useEffect(() => {
    const onSearch = (e) => {
      const val = (e?.detail && (e.detail.q ?? e.detail.query)) ?? "";
      setQ(String(val));
      setPage(1);
    };
    window.addEventListener("global:search", onSearch);
    window.addEventListener("cves:search", onSearch);
    return () => {
      window.removeEventListener("global:search", onSearch);
      window.removeEventListener("cves:search", onSearch);
    };
  }, []);

  // Reset page saat rentang berubah
  useEffect(() => {
    setPage(1);
  }, [rangeStart, rangeEnd]);

  // Cleanup abort on unmount
  useEffect(() => {
    return () => {
      try {
        listAbortRef.current?.abort?.();
      } catch {}
      try {
        detailAbortRef.current?.abort?.();
      } catch {}
      try {
        insightsAbortRef.current?.abort?.();
      } catch {}
    };
  }, []);

  // Close drawer on ESC
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setDetailOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- detail preview ----
  const openDetail = useCallback(async (cveId) => {
    if (!cveId) return;

    if (detailAbortRef.current) detailAbortRef.current.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    const reqId = ++detailReqIdRef.current;

    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);

    try {
      const data = await api.get(
        `/api/cve/enrich/${encodeURIComponent(cveId)}`,
        undefined,
        { signal: controller.signal }
      );

      if (detailReqIdRef.current !== reqId) return;
      setDetail(data);
    } catch (e) {
      if (isAbort(e)) return;
      if (detailReqIdRef.current !== reqId) return;
      setDetail({ error: "Failed to load CVE details." });
    } finally {
      if (detailReqIdRef.current !== reqId) return;
      setDetailLoading(false);
    }
  }, []);

  // ---- helper: coba banyak endpoint sampai dapat data ----
  async function tryEndpoints(paths, params, { signal } = {}) {
    let lastErr;
    for (const p of paths) {
      try {
        const data = await api.get(p, params, { signal });
        return { ok: true, data, from: p };
      } catch (e) {
        if (isAbort(e)) throw e;

        const st = getHttpStatus(e);
        if (st === 404 || st === 405) {
          lastErr = e;
          continue;
        }
        lastErr = e;
        break;
      }
    }
    return { ok: false, error: lastErr };
  }

  // ---- fetch list (recent → search → legacy) ----
  const fetchList = useCallback(
    async ({ useAllTime = false } = {}) => {
      if (listAbortRef.current) listAbortRef.current.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;

      const reqId = ++listReqIdRef.current;

      setLoading(true);
      setError("");

      const baseParams = {
        page,
        size: pageSize,
        limit: pageSize,
        ...(q ? { q } : {}),
      };

      const params = useAllTime
        ? baseParams
        : { ...baseParams, start: rangeStart, end: rangeEnd };

      try {
        // 1) recent (pakai rentang)
        if (!useAllTime) {
          const r1 = await tryEndpoints(["/api/cves/recent"], params, {
            signal: controller.signal,
          });

          if (r1.ok) {
            const list = normalizeList(r1.data);
            const serverTotal =
              typeof r1.data?.total === "number"
                ? r1.data.total
                : typeof r1.data?.count === "number"
                ? r1.data.count
                : null;

            const more = getHasMoreFromResponse(r1.data);

            if (listReqIdRef.current !== reqId) return;

            if (list.length > 0) {
              setItems(list);

              if (typeof serverTotal === "number") {
                setTotal(serverTotal);
                setPagingMode("server");
                setHasMore(page * pageSize < serverTotal);
              } else {
                const isWrapped =
                  !Array.isArray(r1.data) &&
                  (Array.isArray(r1.data?.items) ||
                    Array.isArray(r1.data?.results));

                const looksLikeFullList =
                  (!isWrapped && list.length > pageSize) ||
                  (isWrapped &&
                    !more &&
                    !r1.data?.page &&
                    !r1.data?.offset &&
                    list.length > pageSize);

                setTotal(null);
                if (looksLikeFullList) {
                  setPagingMode("client");
                  setHasMore(false);
                } else {
                  setPagingMode("server_unknown");
                  setHasMore(Boolean(more) || list.length === pageSize);
                }
              }
              return;
            }
          }
        }

        // 2) modern search/list
        const r2 = await tryEndpoints(
          ["/api/cves/search", "/api/cves"],
          params,
          { signal: controller.signal }
        );

        if (r2.ok) {
          const list = normalizeList(r2.data);
          const serverTotal =
            typeof r2.data?.total === "number"
              ? r2.data.total
              : typeof r2.data?.count === "number"
              ? r2.data.count
              : null;

          const more = getHasMoreFromResponse(r2.data);

          if (listReqIdRef.current !== reqId) return;

          if (list.length > 0) {
            setItems(list);

            if (typeof serverTotal === "number") {
              setTotal(serverTotal);
              setPagingMode("server");
              setHasMore(page * pageSize < serverTotal);
            } else {
              const isWrapped =
                !Array.isArray(r2.data) &&
                (Array.isArray(r2.data?.items) ||
                  Array.isArray(r2.data?.results));

              const looksLikeFullList =
                (!isWrapped && list.length > pageSize) ||
                (isWrapped &&
                  !more &&
                  !r2.data?.page &&
                  !r2.data?.offset &&
                  list.length > pageSize);

              setTotal(null);
              if (looksLikeFullList) {
                setPagingMode("client");
                setHasMore(false);
              } else {
                setPagingMode("server_unknown");
                setHasMore(Boolean(more) || list.length === pageSize);
              }
            }
            return;
          }
        }

        // 3) legacy
        const r3 = await tryEndpoints(["/cves/search", "/cves"], params, {
          signal: controller.signal,
        });

        if (r3.ok) {
          const list = normalizeList(r3.data);
          const serverTotal =
            typeof r3.data?.total === "number"
              ? r3.data.total
              : typeof r3.data?.count === "number"
              ? r3.data.count
              : null;

          const more = getHasMoreFromResponse(r3.data);

          if (listReqIdRef.current !== reqId) return;

          if (list.length > 0) {
            setItems(list);

            if (typeof serverTotal === "number") {
              setTotal(serverTotal);
              setPagingMode("server");
              setHasMore(page * pageSize < serverTotal);
            } else {
              const isWrapped =
                !Array.isArray(r3.data) &&
                (Array.isArray(r3.data?.items) ||
                  Array.isArray(r3.data?.results));

              const looksLikeFullList =
                (!isWrapped && list.length > pageSize) ||
                (isWrapped &&
                  !more &&
                  !r3.data?.page &&
                  !r3.data?.offset &&
                  list.length > pageSize);

              setTotal(null);
              if (looksLikeFullList) {
                setPagingMode("client");
                setHasMore(false);
              } else {
                setPagingMode("server_unknown");
                setHasMore(Boolean(more) || list.length === pageSize);
              }
            }
            return;
          }
        }

        if (listReqIdRef.current !== reqId) return;
        setItems([]);
        setTotal(0);
        setPagingMode("server");
        setHasMore(false);
      } catch (e) {
        if (isAbort(e)) return;
        if (listReqIdRef.current !== reqId) return;

        const message =
          e?.data?.detail || e?.message || "Unexpected error fetching CVEs.";
        setError(message);
        try {
          notifications?.error?.(message);
        } catch {}
      } finally {
        if (listReqIdRef.current !== reqId) return;
        setLoading(false);
      }
    },
    [page, pageSize, q, rangeStart, rangeEnd]
  );

  useEffect(() => {
    fetchList({ useAllTime: forceAllTime });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchList, forceAllTime]);

  // ---- client-side pagination (only when pagingMode === "client") ----
  const paged = useMemo(() => {
    if (pagingMode !== "client") return items;
    const begin = (page - 1) * pageSize;
    return items.slice(begin, begin + pageSize);
  }, [items, page, pageSize, pagingMode]);

  const rows = useMemo(() => {
    if (loading) return [];
    return pagingMode === "client" ? paged : items;
  }, [loading, pagingMode, paged, items]);

  const effectiveTotal = useMemo(() => {
    if (pagingMode === "server" && typeof total === "number") return total;
    if (pagingMode === "client") return items.length;
    return null; // server_unknown
  }, [pagingMode, total, items.length]);

  const totalPages = useMemo(() => {
    if (pagingMode === "server" && typeof total === "number") {
      return Math.max(1, Math.ceil(total / pageSize));
    }
    if (pagingMode === "client") {
      return Math.max(1, Math.ceil(items.length / pageSize));
    }
    return null;
  }, [pagingMode, total, pageSize, items.length]);

  const showingRange = useMemo(() => {
    const countInPage = rows.length;
    const begin = countInPage === 0 ? 0 : (page - 1) * pageSize + 1;
    const end = countInPage === 0 ? 0 : begin - 1 + countInPage;

    if (pagingMode === "server" && typeof effectiveTotal === "number") {
      return `${begin}-${Math.min(end, effectiveTotal)} of ${effectiveTotal}`;
    }
    if (pagingMode === "client") {
      const t = items.length;
      return `${begin}-${Math.min(end, t)} of ${t}`;
    }
    if (countInPage === 0) return "0-0";
    return `${begin}-${end}`;
  }, [rows.length, page, pageSize, pagingMode, effectiveTotal, items.length]);

  const nextDisabled = useMemo(() => {
    if (pagingMode === "server" && typeof totalPages === "number") {
      return page >= totalPages;
    }
    if (pagingMode === "client" && typeof totalPages === "number") {
      return page >= totalPages;
    }
    return !hasMore; // server_unknown
  }, [pagingMode, totalPages, page, hasMore]);

  // ---- insights fetch ----
  const insightsKey = useMemo(() => {
    return `${forceAllTime ? "ALL" : "RANGE"}|${rangeStart}|${rangeEnd}|${
      q || ""
    }`;
  }, [forceAllTime, rangeStart, rangeEnd, q]);

  const fetchInsights = useCallback(async () => {
    if (insightsAbortRef.current) insightsAbortRef.current.abort();
    const controller = new AbortController();
    insightsAbortRef.current = controller;

    const reqId = ++insightsReqIdRef.current;

    setInsightsLoading(true);
    setInsightsError("");

    const baseParams = { ...(q ? { q } : {}) };
    const rangedParams = forceAllTime
      ? baseParams
      : { ...baseParams, start: rangeStart, end: rangeEnd };

    try {
      // 1) Total count
      let totalCount = null;
      try {
        const c = await api.get("/api/cves/count", rangedParams, {
          signal: controller.signal,
        });
        totalCount =
          typeof c === "number"
            ? c
            : typeof c?.count === "number"
            ? c.count
            : typeof c?.total === "number"
            ? c.total
            : null;
      } catch (e) {
        if (isAbort(e)) throw e;
        totalCount = null;
      }

      // 2) Severity stats
      let sev = null;
      try {
        const s = await api.get("/api/cves/severity-stats", rangedParams, {
          signal: controller.signal,
        });

        const map = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };

        if (
          s &&
          typeof s === "object" &&
          !Array.isArray(s) &&
          !Array.isArray(s?.items)
        ) {
          for (const k of Object.keys(map)) {
            if (typeof s[k] === "number") map[k] = s[k];
            if (typeof s[k.toLowerCase()] === "number")
              map[k] = s[k.toLowerCase()];
          }
          if (s.stats && typeof s.stats === "object") {
            for (const k of Object.keys(map)) {
              if (typeof s.stats[k] === "number") map[k] = s.stats[k];
              if (typeof s.stats[k.toLowerCase()] === "number")
                map[k] = s.stats[k.toLowerCase()];
            }
          }
          sev = map;
        } else {
          const arr = Array.isArray(s?.items)
            ? s.items
            : Array.isArray(s)
            ? s
            : [];
          for (const r of arr) {
            const key = safeUpper(r.severity || r.level || r.name || "");
            const val =
              typeof r.count === "number"
                ? r.count
                : typeof r.value === "number"
                ? r.value
                : 0;
            if (map[key] !== undefined) map[key] += val;
            else map.UNKNOWN += val;
          }
          sev = map;
        }
      } catch (e) {
        if (isAbort(e)) throw e;
        sev = null;
      }

      // 3) Trend
      let trendData = [];
      try {
        const t = await api.get("/api/cves/trend", rangedParams, {
          signal: controller.signal,
        });
        trendData = normalizeTrend(t);
      } catch (e) {
        if (isAbort(e)) throw e;
        trendData = [];
      }

      // 4) Aggregate sample for Coverage/Watchlist
      let sample = [];
      let sampleTotal = null;
      let sampleIsSample = false;
      let sampleNote = "";

      try {
        const r = await tryEndpoints(
          [
            "/api/cves/search",
            "/api/cves",
            "/api/cves/recent",
            "/cves/search",
            "/cves",
          ],
          {
            page: 1,
            size: AGG_SAMPLE_SIZE,
            limit: AGG_SAMPLE_SIZE,
            ...(forceAllTime
              ? baseParams
              : { ...baseParams, start: rangeStart, end: rangeEnd }),
          },
          { signal: controller.signal }
        );

        if (r.ok) {
          sample = normalizeList(r.data);

          const t =
            typeof r.data?.total === "number"
              ? r.data.total
              : typeof r.data?.count === "number"
              ? r.data.count
              : null;

          sampleTotal = t;

          if (typeof t === "number") {
            sampleIsSample = t > sample.length && sample.length >= 1;
            sampleNote = sampleIsSample
              ? `Derived from sample (${fmtNum(sample.length)} of ${fmtNum(t)})`
              : `Derived from full set (${fmtNum(t)})`;
          } else {
            sampleIsSample = sample.length >= AGG_SAMPLE_SIZE;
            sampleNote = sampleIsSample
              ? `Derived from sample (first ${fmtNum(sample.length)})`
              : `Derived from loaded set (${fmtNum(sample.length)})`;
          }
        }
      } catch (e) {
        if (isAbort(e)) throw e;
        sample = [];
        sampleTotal = null;
        sampleIsSample = false;
        sampleNote = "";
      }

      let missingVendor = 0;
      let missingProduct = 0;
      let unknownSeverity = 0;

      let lastModifiedMax = "";
      let lastPublishedMax = "";

      const vendorSet = new Set();
      const productSet = new Set();

      for (const it of sample) {
        const v = (it.vendor || "").trim();
        const p = (it.product || "").trim();

        if (!v) missingVendor += 1;
        else vendorSet.add(v);

        if (!p) missingProduct += 1;
        else productSet.add(p);

        const sevKey = safeUpper(it.severity, "UNKNOWN");
        if (sevKey === "UNKNOWN") unknownSeverity += 1;

        if (it.modified && String(it.modified) > lastModifiedMax)
          lastModifiedMax = String(it.modified);
        if (it.published && String(it.published) > lastPublishedMax)
          lastPublishedMax = String(it.published);
      }

      const possibleSeriesKeys = [
        "CRITICAL",
        "HIGH",
        "MEDIUM",
        "LOW",
        "UNKNOWN",
      ];
      const series = new Set();
      for (const r of trendData) {
        for (const k of Object.keys(r || {})) {
          const up = safeUpper(k);
          if (possibleSeriesKeys.includes(up)) series.add(up);
        }
      }
      const keys = series.size ? [...series] : ["count"];

      if (insightsReqIdRef.current !== reqId) return;

      const fallbackCount =
        typeof totalCount === "number"
          ? totalCount
          : typeof sampleTotal === "number"
          ? sampleTotal
          : null;

      setKpiTotal(fallbackCount);

      if (sev) setSeverityStats(sev);
      else {
        const map = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0, UNKNOWN: 0 };
        for (const it of sample) {
          const s = safeUpper(it.severity, "UNKNOWN");
          if (map[s] !== undefined) map[s] += 1;
          else map.UNKNOWN += 1;
        }
        setSeverityStats(map);
      }

      setTrend(trendData);
      setTrendKeys(keys);

      setAggSample(sample);
      setAggMeta({
        sampleSize: sample.length,
        total: sampleTotal,
        isSample: sampleIsSample,
        note: sampleNote,
      });

      setCoverage({
        lastModifiedMax,
        lastPublishedMax,
        missingVendor,
        missingProduct,
        unknownSeverity,
        uniqueVendors: vendorSet.size,
        uniqueProducts: productSet.size,
      });
    } catch (e) {
      if (isAbort(e)) return;
      if (insightsReqIdRef.current !== reqId) return;

      const msg =
        e?.data?.detail || e?.message || "Failed to load CVE insights.";
      setInsightsError(msg);
    } finally {
      if (insightsReqIdRef.current !== reqId) return;
      setInsightsLoading(false);
    }
  }, [forceAllTime, rangeStart, rangeEnd, q]);

  useEffect(() => {
    fetchInsights();
  }, [fetchInsights, insightsKey]);

  // ---- quick actions ----
  const onShowAllTime = useCallback(() => {
    setForceAllTime(true);
    setPage(1);
  }, []);

  const onBackToRange = useCallback(() => {
    setForceAllTime(false);
    setPage(1);
  }, []);

  const rangeLabel = useMemo(() => {
    if (forceAllTime) return "All-time";
    return `${rangeStart} → ${rangeEnd}`;
  }, [forceAllTime, rangeStart, rangeEnd]);

  const exportCurrentPage = useCallback(() => {
    const csv = toCSV(rows || []);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `cve_updates_${
      forceAllTime ? "all_time" : `${rangeStart}_${rangeEnd}`
    }_p${page}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    try {
      notifications?.success?.("Exported CSV.");
    } catch {}
  }, [rows, forceAllTime, rangeStart, rangeEnd, page]);

  const copyCveIds = useCallback(async () => {
    const ids = (rows || []).map((r) => r.cve_id).filter(Boolean);
    try {
      await navigator.clipboard.writeText(ids.join("\n"));
      notifications?.success?.(`Copied ${ids.length} CVE IDs.`);
    } catch {
      notifications?.error?.("Failed to copy.");
    }
  }, [rows]);

  // Watchlist matches
  const watchMatches = useMemo(() => {
    const terms = (watchTerms || [])
      .map((t) => String(t || "").trim())
      .filter(Boolean);
    if (!terms.length) return [];
    const data = aggSample.length ? aggSample : rows;

    const matches = [];
    for (const it of data || []) {
      const hay =
        `${it.cve_id} ${it.vendor} ${it.product} ${it.summary}`.toLowerCase();
      if (terms.some((t) => hay.includes(t.toLowerCase()))) matches.push(it);
      if (matches.length >= 10) break;
    }
    return matches;
  }, [watchTerms, aggSample, rows]);

  const addWatch = useCallback(() => {
    const t = String(watchTerm || "").trim();
    if (!t) return;
    setWatchTerms((prev) => {
      const next = Array.isArray(prev) ? [...prev] : [];
      if (!next.some((x) => String(x).toLowerCase() === t.toLowerCase()))
        next.unshift(t);
      return next.slice(0, 20);
    });
    setWatchTerm("");
  }, [watchTerm]);

  const removeWatch = useCallback((t) => {
    setWatchTerms((prev) => (prev || []).filter((x) => x !== t));
  }, []);

  // Donut data
  const severityDonut = useMemo(() => {
    const s = severityStats || {};
    return [
      { name: "CRITICAL", value: s.CRITICAL || 0, color: PALETTE.CRITICAL },
      { name: "HIGH", value: s.HIGH || 0, color: PALETTE.HIGH },
      { name: "MEDIUM", value: s.MEDIUM || 0, color: PALETTE.MEDIUM },
      { name: "LOW", value: s.LOW || 0, color: PALETTE.LOW },
      { name: "UNKNOWN", value: s.UNKNOWN || 0, color: PALETTE.UNKNOWN },
    ].filter((x) => x.value > 0 || x.name === "UNKNOWN");
  }, [severityStats]);

  const severityBarTop = useMemo(() => {
    const s = severityStats || {};
    return [
      { name: "CRITICAL", value: s.CRITICAL || 0, fill: PALETTE.CRITICAL },
      { name: "HIGH", value: s.HIGH || 0, fill: PALETTE.HIGH },
      { name: "MEDIUM", value: s.MEDIUM || 0, fill: PALETTE.MEDIUM },
      { name: "LOW", value: s.LOW || 0, fill: PALETTE.LOW },
      { name: "UNKNOWN", value: s.UNKNOWN || 0, fill: PALETTE.UNKNOWN },
    ];
  }, [severityStats]);

  const isDerivedFromSample = aggMeta?.isSample;
  const derivedHint = aggMeta?.note
    ? aggMeta.note
    : isDerivedFromSample
    ? "Derived from sample"
    : "";

  const totalCriticalHigh =
    (severityStats?.CRITICAL || 0) + (severityStats?.HIGH || 0);

  return (
    <div className="h-full w-full">
      <div className="mx-auto h-full w-full max-w-screen-2xl px-4 sm:px-6 lg:px-8">
        <div className="h-full py-4">
          {/* Sticky summary/action bar */}
          <div className="sticky top-0 z-10 -mx-4 mb-4 border-b border-gray-200 bg-white/85 px-4 py-3 backdrop-blur dark:border-gray-800 dark:bg-gray-950/70 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className={classNames(MUTED, "text-sm")}>
                  Showing <span className="font-medium">{showingRange}</span>
                  {pagingMode === "server_unknown" ? (
                    <span className="ml-2 text-xs text-gray-500 dark:text-gray-400">
                      (total unknown)
                    </span>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Pill>Range: {rangeLabel}</Pill>
                  {q ? (
                    <Pill>
                      Query: <span className="font-semibold">{q}</span>
                    </Pill>
                  ) : null}
                  {derivedHint ? <Pill>{derivedHint}</Pill> : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!forceAllTime && !q ? (
                  <Button
                    onClick={onShowAllTime}
                    title="Fetch without date filter"
                  >
                    Show all-time
                  </Button>
                ) : null}

                {forceAllTime ? (
                  <Button
                    onClick={onBackToRange}
                    title="Back to date range filter"
                  >
                    Back to range
                  </Button>
                ) : null}

                <Button
                  onClick={exportCurrentPage}
                  title="Export current page to CSV"
                >
                  Export CSV
                </Button>

                <Button
                  onClick={copyCveIds}
                  title="Copy CVE IDs (current page)"
                >
                  Copy IDs
                </Button>
              </div>
            </div>
          </div>

          {/* Alerts */}
          {insightsError ? (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              {insightsError}
            </div>
          ) : null}

          {error ? (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
              {error}
            </div>
          ) : null}

          {/* Panels */}
          <div className="space-y-4">
            {/* KPI */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                title="Total CVEs"
                value={
                  kpiTotal === null
                    ? insightsLoading
                      ? "…"
                      : "—"
                    : fmtNum(kpiTotal)
                }
                sub={
                  forceAllTime
                    ? "All-time"
                    : `Range: ${rangeStart} → ${rangeEnd}`
                }
                hint={
                  isDerivedFromSample && kpiTotal === null ? "sample" : null
                }
              />
              <StatCard
                title="Critical + High"
                value={insightsLoading ? "…" : fmtNum(totalCriticalHigh)}
                sub="Highest priority bucket"
              />
              <StatCard
                title="Unique Vendors"
                value={
                  insightsLoading ? "…" : fmtNum(coverage.uniqueVendors || 0)
                }
                sub="Based on current dataset"
                hint={isDerivedFromSample ? "sample" : null}
              />
              <StatCard
                title="Unique Products"
                value={
                  insightsLoading ? "…" : fmtNum(coverage.uniqueProducts || 0)
                }
                sub="Based on current dataset"
                hint={isDerivedFromSample ? "sample" : null}
              />
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Severity donut */}
              <div className={classNames(CARD, CARD_PAD)}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className={CARD_TITLE}>Severity Distribution</div>
                  {isDerivedFromSample ? (
                    <Pill>{aggMeta.note || "sample"}</Pill>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="h-[200px] sm:h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={severityDonut}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={55}
                          outerRadius={85}
                          paddingAngle={2}
                        >
                          {severityDonut.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <RTooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {severityDonut.map((d) => (
                      <div
                        key={d.name}
                        className="flex items-center justify-between rounded-xl border border-gray-100 px-3 py-2 dark:border-gray-800"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: d.color }}
                          />
                          <span className="font-semibold text-gray-700 dark:text-gray-200">
                            {d.name}
                          </span>
                        </div>
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {fmtNum(d.value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-gray-100 p-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  Fokus triage biasanya dimulai dari{" "}
                  <span className="font-semibold">Critical + High</span>.
                </div>
              </div>

              {/* Trend */}
              <div className={classNames(CARD, CARD_PAD)}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className={CARD_TITLE}>Trend (CVE Updates)</div>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {forceAllTime ? "All-time" : `${rangeStart} → ${rangeEnd}`}
                  </span>
                </div>

                <div className="h-[240px] sm:h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trend || []}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10 }}
                        minTickGap={18}
                      />
                      <YAxis tick={{ fontSize: 10 }} />
                      <RTooltip />
                      {trendKeys?.length ? (
                        trendKeys.includes("count") ? (
                          <Line
                            type="monotone"
                            dataKey="count"
                            stroke="#60a5fa"
                            strokeWidth={2}
                            dot={false}
                          />
                        ) : (
                          trendKeys.map((k) => (
                            <Line
                              key={k}
                              type="monotone"
                              dataKey={k}
                              stroke={PALETTE[k] || "#60a5fa"}
                              strokeWidth={2}
                              dot={false}
                            />
                          ))
                        )
                      ) : (
                        <Line
                          type="monotone"
                          dataKey="count"
                          stroke="#60a5fa"
                          strokeWidth={2}
                          dot={false}
                        />
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-3 rounded-xl border border-gray-100 p-3 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
                  {trend?.length
                    ? "Spike biasanya mengindikasikan batch update / re-analysis dari upstream."
                    : "No trend data available."}
                </div>
              </div>
            </div>

            {/* Coverage + Watchlist */}
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {/* Coverage */}
              <div className={classNames(CARD, CARD_PAD)}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className={CARD_TITLE}>Data Freshness & Coverage</div>
                  {isDerivedFromSample ? (
                    <Pill>{aggMeta.note || "sample"}</Pill>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>Latest Modified</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {coverage.lastModifiedMax || "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>Latest Published</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {coverage.lastPublishedMax || "—"}
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>Missing Vendor</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {fmtNum(coverage.missingVendor || 0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>Missing Product</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {fmtNum(coverage.missingProduct || 0)}
                    </div>
                  </div>

                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>UNKNOWN Severity</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {fmtNum(coverage.unknownSeverity || 0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                    <div className={MUTED2}>Sample Size</div>
                    <div className="mt-1 font-semibold text-gray-900 dark:text-gray-100">
                      {fmtNum(aggMeta.sampleSize || 0)}
                    </div>
                  </div>
                </div>

                <div className="mt-3 rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                  <div className="mb-2 text-xs font-semibold text-gray-700 dark:text-gray-200">
                    Risk Snapshot
                  </div>
                  <div className="h-[120px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={severityBarTop}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <RTooltip />
                        <Bar dataKey="value">
                          {severityBarTop.map((e) => (
                            <Cell key={e.name} fill={e.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* Watchlist */}
              <div className={classNames(CARD, CARD_PAD)}>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className={CARD_TITLE}>Watchlist</div>
                  <Pill>local</Pill>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={watchTerm}
                    onChange={(e) => setWatchTerm(e.target.value)}
                    placeholder="Add watch term (vendor/product/CVE)…"
                    className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200 dark:border-gray-700 dark:bg-gray-950/60 dark:text-gray-100"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") addWatch();
                    }}
                  />
                  <Button
                    onClick={addWatch}
                    title="Add term to local watchlist"
                  >
                    Add
                  </Button>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {(watchTerms || []).map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-900/60 dark:text-gray-200"
                    >
                      <button
                        onClick={() => triggerSearch(t)}
                        className="hover:underline"
                        title="Search this term"
                      >
                        {t}
                      </button>
                      <button
                        onClick={() => removeWatch(t)}
                        className="rounded-full border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-950/60 dark:hover:bg-gray-900/60"
                        title="Remove"
                        type="button"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                  {(!watchTerms || watchTerms.length === 0) && (
                    <div className="text-sm text-gray-500 dark:text-gray-300">
                      No watch terms yet.
                    </div>
                  )}
                </div>

                <div className="mt-3 rounded-xl border border-gray-100 p-3 dark:border-gray-800">
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-gray-700 dark:text-gray-200">
                      Matches
                    </span>
                    <span className="text-gray-500 dark:text-gray-400">
                      {fmtNum(watchMatches.length)}
                    </span>
                  </div>

                  {watchMatches.length ? (
                    <div className="space-y-2">
                      {watchMatches.map((m, idx) => (
                        <div
                          key={`${m.cve_id}-${idx}`}
                          className="flex items-start justify-between gap-3 rounded-xl border border-gray-100 px-3 py-2 dark:border-gray-800"
                        >
                          <div className="min-w-0">
                            <Link
                              to={`/cve/${encodeURIComponent(m.cve_id)}`}
                              className="truncate text-xs font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300"
                            >
                              {m.cve_id}
                            </Link>
                            <div className="mt-1 truncate text-[11px] text-gray-500 dark:text-gray-400">
                              {m.vendor || "—"} / {m.product || "—"}
                            </div>
                          </div>
                          <div className="shrink-0">
                            <SeverityBadge level={m.severity} />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-sm text-gray-500 dark:text-gray-300">
                      No matches found.
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Table / Mobile Cards */}
            <div className="space-y-3">
              {/* Mobile cards */}
              <div className="grid grid-cols-1 gap-3 lg:hidden">
                {loading ? (
                  <div
                    className={classNames(
                      CARD,
                      "p-6 text-center text-sm",
                      MUTED
                    )}
                  >
                    Loading CVEs…
                  </div>
                ) : rows.length === 0 ? (
                  <div
                    className={classNames(
                      CARD,
                      "p-6 text-center text-sm",
                      MUTED
                    )}
                  >
                    <div className="space-y-2">
                      <div>
                        No CVEs found{" "}
                        {!forceAllTime ? (
                          <>
                            for{" "}
                            <span className="font-medium">{rangeStart}</span> to{" "}
                            <span className="font-medium">{rangeEnd}</span>
                          </>
                        ) : null}
                        .
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {!forceAllTime && !q ? (
                          <Button
                            onClick={onShowAllTime}
                            title="Fetch without date filter"
                          >
                            Show all-time
                          </Button>
                        ) : null}
                        {forceAllTime ? (
                          <Button
                            onClick={onBackToRange}
                            title="Back to date range filter"
                          >
                            Back to range
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ) : (
                  rows.map((row, idx) => (
                    <MobileRowCard
                      key={
                        row.cve_id ||
                        `${row.vendor}-${row.product}-${row.published}-${row.modified}-${idx}`
                      }
                      row={row}
                      onPreview={openDetail}
                    />
                  ))
                )}
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block">
                <div className="overflow-hidden rounded-2xl border border-gray-200 shadow-sm dark:border-gray-800">
                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-800">
                      <thead className="bg-gray-50 dark:bg-gray-900/60">
                        <tr>
                          <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            CVE
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            Vendor / Product
                          </th>
                          <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            Severity
                          </th>
                          <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            Published
                          </th>

                          <th className="whitespace-nowrap px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            Change
                          </th>
                          <th className="whitespace-nowrap px-4 py-3 text-right text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                            Actions
                          </th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-gray-100 bg-white dark:divide-gray-900 dark:bg-gray-950/40">
                        {loading && (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-10 text-center text-sm text-gray-500 dark:text-gray-300"
                            >
                              Loading CVEs…
                            </td>
                          </tr>
                        )}

                        {!loading && rows.length === 0 && (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-300"
                            >
                              <div className="space-y-2">
                                <div>
                                  No CVEs found{" "}
                                  {!forceAllTime ? (
                                    <>
                                      for{" "}
                                      <span className="font-medium">
                                        {rangeStart}
                                      </span>{" "}
                                      to{" "}
                                      <span className="font-medium">
                                        {rangeEnd}
                                      </span>
                                    </>
                                  ) : null}
                                  .
                                </div>
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                  {!forceAllTime && !q ? (
                                    <Button
                                      onClick={onShowAllTime}
                                      title="Fetch without date filter"
                                    >
                                      Show all-time
                                    </Button>
                                  ) : null}

                                  {forceAllTime ? (
                                    <Button
                                      onClick={onBackToRange}
                                      title="Back to date range filter"
                                    >
                                      Back to range
                                    </Button>
                                  ) : null}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}

                        {!loading &&
                          rows.map((row, idx) => {
                            const key =
                              row.cve_id ||
                              `${row.vendor}-${row.product}-${row.published}-${row.modified}-${idx}`;

                            return (
                              <tr
                                key={key}
                                className="hover:bg-gray-50/60 dark:hover:bg-gray-900/40"
                              >
                                <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-blue-700 underline underline-offset-2 dark:text-blue-300">
                                  {row.cve_id ? (
                                    <Link
                                      to={`/cve/${encodeURIComponent(
                                        row.cve_id
                                      )}`}
                                    >
                                      {row.cve_id}
                                    </Link>
                                  ) : (
                                    <span className="text-gray-500 dark:text-gray-400">
                                      —
                                    </span>
                                  )}
                                </td>

                                <td className="px-4 py-3 text-sm text-gray-800 dark:text-gray-200">
                                  <div className="min-w-0">
                                    <div className="truncate font-medium">
                                      {row.vendor || "—"}
                                    </div>
                                    <div className="truncate text-gray-500 dark:text-gray-400">
                                      {row.product || "—"}
                                    </div>
                                    {row.summary ? (
                                      <div className="mt-1 line-clamp-1 text-xs text-gray-500 dark:text-gray-400">
                                        {row.summary}
                                      </div>
                                    ) : null}
                                  </div>
                                </td>

                                <td className="whitespace-nowrap px-4 py-3 text-sm">
                                  <SeverityBadge level={row.severity} />
                                </td>

                                <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-700 dark:text-gray-300">
                                  {row.published || "—"}
                                </td>



                                <td className="whitespace-nowrap px-4 py-3 text-sm">
                                  <ChangeTypeTag type={row.change_type} />
                                </td>

                                <td className="whitespace-nowrap px-4 py-3 text-right text-sm">
                                  <div className="flex items-center justify-end gap-2">
                                    <Button
                                      onClick={() => openDetail(row.cve_id)}
                                      disabled={!row.cve_id}
                                      title="Preview detail"
                                    >
                                      Preview
                                    </Button>
                                    <Link
                                      to={`/cve/${encodeURIComponent(
                                        row.cve_id || ""
                                      )}`}
                                      className={classNames(
                                        "inline-flex items-center justify-center rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium transition hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-900/60 dark:text-gray-200",
                                        !row.cve_id &&
                                          "pointer-events-none opacity-50"
                                      )}
                                      title="Open detail page"
                                    >
                                      Open
                                    </Link>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Pagination */}
              <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-gray-600 dark:text-gray-300">
                  Page <span className="font-medium">{page}</span>
                  {typeof totalPages === "number" ? (
                    <>
                      {" "}
                      of <span className="font-medium">{totalPages}</span>
                    </>
                  ) : (
                    <span className="ml-1 text-xs text-gray-500 dark:text-gray-400">
                      {hasMore ? "(more available)" : "(end)"}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    title="Previous page"
                  >
                    Previous
                  </Button>

                  <Button
                    disabled={nextDisabled}
                    onClick={() => setPage((p) => p + 1)}
                    title="Next page"
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Drawer + Backdrop */}
          {detailOpen ? (
            <div className="fixed inset-0 z-20">
              <div
                className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
                onClick={() => setDetailOpen(false)}
              />
              <div
                className={classNames(
                  "absolute inset-y-0 right-0 h-full w-full transform bg-white shadow-2xl transition-transform dark:bg-gray-950",
                  "sm:w-[520px]"
                )}
                role="dialog"
                aria-modal="true"
              >
                <div className="flex h-full flex-col">
                  <div className="flex items-center justify-between border-b px-4 py-3 dark:border-gray-800">
                    <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                      CVE Preview
                    </div>
                    <Button
                      onClick={() => setDetailOpen(false)}
                      title="Close (Esc)"
                    >
                      Close
                    </Button>
                  </div>

                  <div className="flex-1 overflow-auto p-4">
                    {detailLoading ? (
                      <div className="py-10 text-center text-sm text-gray-500 dark:text-gray-300">
                        Loading details…
                      </div>
                    ) : null}

                    {!detailLoading && detail?.error ? (
                      <div className="rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200">
                        {detail.error}
                      </div>
                    ) : null}

                    {!detailLoading && detail && !detail.error ? (
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="truncate text-base font-semibold text-gray-900 dark:text-gray-100">
                              {detail.cve_id || detail.id || "CVE"}
                            </div>
                            {detail.severity ? (
                              <div className="mt-2">
                                <SeverityBadge
                                  level={String(detail.severity).toUpperCase()}
                                />
                              </div>
                            ) : null}
                          </div>

                          {detail.cve_id || detail.id ? (
                            <Link
                              to={`/cve/${encodeURIComponent(
                                detail.cve_id || detail.id
                              )}`}
                              className="shrink-0 rounded-xl border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-900/60 dark:text-gray-200"
                            >
                              Open full page
                            </Link>
                          ) : null}
                        </div>

                        {detail.summary ? (
                          <p className="text-sm text-gray-700 dark:text-gray-200">
                            {detail.summary}
                          </p>
                        ) : null}

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-sm">
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Vendor
                            </div>
                            <div className="mt-1 text-gray-900 dark:text-gray-100">
                              {detail.vendor || <span className="italic text-gray-400">Not specified</span>}
                            </div>
                          </div>
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Product
                            </div>
                            <div className="mt-1 text-gray-900 dark:text-gray-100">
                              {detail.product || <span className="italic text-gray-400">Not specified</span>}
                            </div>
                          </div>
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Published
                            </div>
                            <div className="mt-1 text-gray-900 dark:text-gray-100">
                              {detail.published || <span className="italic text-gray-400">Not specified</span>}
                            </div>
                          </div>
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Modified
                            </div>
                            <div className="mt-1 text-gray-900 dark:text-gray-100">
                              {detail.modified || <span className="italic text-gray-400">Not specified</span>}
                            </div>
                          </div>
                        </div>

                        {detail.cvss ? (
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
                              CVSS
                            </div>
                            <pre className="whitespace-pre-wrap break-words text-xs text-gray-800 dark:text-gray-200">
                              {JSON.stringify(detail.cvss, null, 2)}
                            </pre>
                          </div>
                        ) : null}

                        {detail.metrics ? (
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Metrics
                            </div>
                            <pre className="whitespace-pre-wrap break-words text-xs text-gray-800 dark:text-gray-200">
                              {JSON.stringify(detail.metrics, null, 2)}
                            </pre>
                          </div>
                        ) : null}

                        {detail.affected_products &&
                        Array.isArray(detail.affected_products) ? (
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
                              Affected Products
                            </div>
                            <ul className="space-y-1 text-xs text-gray-800 dark:text-gray-200">
                              {detail.affected_products.map((p, idx) => (
                                <li
                                  key={idx}
                                  className="rounded-xl border border-gray-100 p-2 dark:border-gray-800"
                                >
                                  {typeof p === "string"
                                    ? p
                                    : JSON.stringify(p)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        {detail.references &&
                        Array.isArray(detail.references) ? (
                          <div className="rounded-2xl border p-3 dark:border-gray-800">
                            <div className="mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">
                              References
                            </div>
                            <ul className="space-y-2 text-xs">
                              {detail.references.map((ref, idx) => (
                                <li key={idx} className="break-all">
                                  {ref?.url ? (
                                    <a
                                      href={ref.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="text-blue-700 underline underline-offset-2 dark:text-blue-300"
                                    >
                                      {ref.url}
                                    </a>
                                  ) : (
                                    <span className="text-gray-800 dark:text-gray-200">
                                      {typeof ref === "string"
                                        ? ref
                                        : JSON.stringify(ref)}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
