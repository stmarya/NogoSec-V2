// =====================================
// src/pages/reports.jsx (FULL FINAL — Global Time Range + SAFE ERROR HANDLING)
// FIXES:
// - ✅ Use correct backend endpoint: /reports/recap (limit) instead of /reports/list
// - ✅ Defensive Array.isArray() to prevent "(p||[]).map is not a function"
// - ✅ drawer detail race-condition (stamp ref)
// - ✅ reset page to 1 when timeRange/filters change
// - ✅ safe error handling (never render raw technical error)
// =====================================
import React, { useEffect, useMemo, useRef, useState } from "react";
import api, { isAbort } from "../services/api";
import { getSelectedTenant } from "../services/auth";
import KPIRow from "../components/reports/KPIRow";
import LineChartByCategory from "../components/LineChartByCategory";
import BarChartCompact from "../components/BarChartCompact";
import AddReportForm from "../components/reports/AddReportForm";
import ReportsTable from "../components/reports/ReportsTable";
import ReportDetailDrawer from "../components/reports/ReportDetailDrawer";
import AddReportBubble from "../components/AddReportBubble";
import "../styles/security-theme.css";

// 🔗 GLOBAL TIME RANGE
import { useTimeRange, DateHelpers } from "../components/TimeRangeKit";
const { toISODate } = DateHelpers;

// ---------- helpers ----------
const clampInt = (v, d) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : d;
};
const loadSS = (k, d) => {
  try {
    return sessionStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const saveSS = (k, v) => {
  try {
    sessionStorage.setItem(k, String(v));
  } catch {}
};
const qp = (obj) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, v]) => {
      if (v == null) return false;
      if (typeof v === "string") return v.trim() !== "";
      if (Array.isArray(v)) return v.length > 0;
      return true;
    }),
  );

const resolveTenantFilter = () => {
  try {
    const t = getSelectedTenant?.();
    if (!t) return {};
    if (typeof t === "string" || typeof t === "number") {
      return { tenant_id: String(t) };
    }
    if (typeof t === "object") {
      const tenantId = t?.id || t?.tenant_id || t?.tenantId || t?.slug;
      return tenantId ? { tenant_id: String(tenantId) } : {};
    }
  } catch {}
  return {};
};

// ---------- SAFE ERROR HANDLING (UI) ----------
const isDev =
  (typeof process !== "undefined" &&
    process.env &&
    process.env.NODE_ENV !== "production") ||
  false;

function extractErrorId(err) {
  return (
    err?.error_id ||
    err?.data?.error_id ||
    err?.response?.data?.error_id ||
    err?.cause?.error_id ||
    null
  );
}

function looksTechnical(msg) {
  if (!msg) return false;
  const s = String(msg);

  if (/^(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\s+https?:\/\/\S+/i.test(s))
    return true;
  if (/https?:\/\/\S+/i.test(s)) return true;
  if (/\b\d{3}\b.*(not found|unauthorized|forbidden|bad request)/i.test(s))
    return true;
  if (/Traceback|stack|at\s+\w+\s*\(|File\s+".*"\s*,\s*line/i.test(s))
    return true;
  if (/\/api\/|\/reports\/|\/auth\/|\/assets\/|\/cves\//i.test(s)) return true;
  if (/tenant not found/i.test(s)) return true;

  return false;
}

function toUserMessage(
  err,
  fallback = "Terjadi kesalahan. Silakan coba lagi.",
) {
  if (isAbort?.(err)) return "";
  const errorId = extractErrorId(err);

  const candidate =
    err?.safeMessage ||
    err?.userMessage ||
    err?.response?.data?.message ||
    err?.response?.data?.detail ||
    err?.data?.message ||
    err?.data?.detail ||
    err?.message ||
    "";

  const msg = String(candidate || "").trim();
  const base = !msg || looksTechnical(msg) ? fallback : msg;
  return errorId ? `${base} (ID: ${errorId})` : base;
}

// ---- Adapter trend kategori ----
function ensureCategorySeries(raw) {
  const data = Array.isArray(raw?.data)
    ? raw.data
    : Array.isArray(raw)
      ? raw
      : [];
  if (!data.length) return [];

  const hasPivot = data.some((row) =>
    Object.keys(row || {}).some((k) => {
      const kl = String(k).toLowerCase();
      return (
        kl !== "date" && kl !== "count" && kl !== "total" && kl !== "category"
      );
    }),
  );
  if (hasPivot) return data;

  if (data[0]?.category) {
    const byDate = new Map();
    for (const r of data) {
      const d = r.date;
      const cat = r.category;
      const val = Number(r.value ?? r.count ?? 0) || 0;
      if (!d || !cat) continue;
      if (!byDate.has(d)) byDate.set(d, { date: d });
      const obj = byDate.get(d);
      obj[cat] = (obj[cat] || 0) + val;
    }
    return Array.from(byDate.values()).sort((a, b) =>
      String(a.date).localeCompare(String(b.date)),
    );
  }

  // fallback: jangan pakai "COUNT" karena topCategories nge-skip "count"
  return data.map((r) => ({ date: r.date, TOTAL: Number(r.count ?? 0) }));
}

// Normalize recap response → always array rows + number total
function normalizeRecap(list) {
  // backend recap biasanya: { items: [...], total: n } atau { data: [...], total: n }
  const itemsCandidate =
    list?.items ?? list?.data ?? list?.rows ?? list?.results ?? list ?? [];
  const rows = Array.isArray(itemsCandidate) ? itemsCandidate : [];

  const total =
    typeof list?.total === "number"
      ? list.total
      : typeof list?.count === "number"
        ? list.count
        : rows.length;

  return { rows, total };
}

export default function ReportsPage() {
  // ===== Global time range =====
  const { start, end } = useTimeRange();
  const startStr = start ? toISODate(start) : null;
  const endStr = end ? toISODate(end) : null;

  // --------- filters & meta states ---------
  const [filters, setFilters] = useState({
    categories: [],
    severity: "",
    action: "",
    status: "",
    provider: "",
    q: "",
  });

  const [kpi, setKpi] = useState(null);
  const [trend, setTrend] = useState([]);
  const [sevDist, setSevDist] = useState([]);
  const [actDist, setActDist] = useState([]);

  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState("");

  // --------- table states ---------
  const initialSize = clampInt(loadSS("reports.pageSize", "20"), 20);
  const [table, setTable] = useState({
    page: 1,
    size: initialSize,
    total: 0,
    sort: "-reportDate", // kalau backend recap tidak support, akan diabaikan
    rows: [],
  });
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState("");

  // selection & view
  const initialViewMode = loadSS("reports.viewMode", "table");
  const [selection, setSelection] = useState([]);
  const [viewMode, setViewMode] = useState(initialViewMode);

  // drawer/detail
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentRow, setCurrentRow] = useState(null);

  // Add report modal
  const [showAddForm, setShowAddForm] = useState(false);

  // lock scroll on modal
  useEffect(() => {
    if (!showAddForm) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [showAddForm]);

  // --------- derived query params ---------
  const commonParams = useMemo(() => {
    return qp({
      start: startStr,
      end: endStr,

      category: filters.categories,
      severity: filters.severity,
      action: filters.action,
      status: filters.status,
      provider: filters.provider,
      q: filters.q,
    });
  }, [startStr, endStr, filters]);

  // Persist preferences
  useEffect(() => saveSS("reports.viewMode", viewMode), [viewMode]);
  useEffect(() => saveSS("reports.pageSize", table.size), [table.size]);

  // Reset selection
  useEffect(() => {
    setSelection([]);
  }, [startStr, endStr, filters, table.page, table.size, table.sort]);

  // Reset page to 1 when range/filters change
  useEffect(() => {
    setTable((t) => ({ ...t, page: 1 }));
  }, [startStr, endStr, filters]);

  const metaReqRef = useRef(0);
  const tableReqRef = useRef(0);
  const detailReqRef = useRef(0);

  const loadMeta = async () => {
    const stamp = ++metaReqRef.current;
    setMetaLoading(true);
    setMetaError("");

    try {
      const tenantFilter = resolveTenantFilter();
      const results = await Promise.allSettled([
        api.post("/api/reports/kpis/query", {
          ...commonParams,
          ...tenantFilter,
        }),
        api.post("/api/reports/trend/query", {
          ...commonParams,
          ...tenantFilter,
          group_by: "category",
        }),
        api.post("/api/reports/severity-dist/query", {
          ...commonParams,
          ...tenantFilter,
        }),
        api.post("/api/reports/actions-dist/query", {
          ...commonParams,
          ...tenantFilter,
        }),
      ]);

      if (metaReqRef.current !== stamp) return;

      const [rk, rt, rs, ra] = results;

      if (rk.status === "fulfilled") setKpi(rk.value ?? null);

      if (rt.status === "fulfilled") setTrend(ensureCategorySeries(rt.value));

      if (rs.status === "fulfilled") {
        const v = rs.value?.data ?? rs.value ?? [];
        setSevDist(Array.isArray(v) ? v : []);
      }

      if (ra.status === "fulfilled") {
        const v = ra.value?.data ?? ra.value ?? [];
        setActDist(Array.isArray(v) ? v : []);
      }

      const errs = results
        .filter((r) => r.status === "rejected")
        .map((r) =>
          toUserMessage(
            r.reason,
            "Gagal memuat ringkasan laporan. Silakan coba lagi.",
          ),
        )
        .filter(Boolean);

      if (errs.length) setMetaError(errs.join(" · "));
    } catch (e) {
      if (isDev && !isAbort?.(e)) console.debug("[reports] loadMeta error:", e);
      const msg = toUserMessage(
        e,
        "Gagal memuat ringkasan laporan. Silakan coba lagi.",
      );
      if (msg) setMetaError(msg);
    } finally {
      if (metaReqRef.current === stamp) setMetaLoading(false);
    }
  };

  const loadTable = async () => {
    const stamp = ++tableReqRef.current;
    setTableLoading(true);
    setTableError("");

    try {
      const tenantFilter = resolveTenantFilter();
      // ✅ IMPORTANT: backend kamu pakai /reports/recap & param limit
      const list = await api.post("/api/reports/recap/query", {
        ...commonParams,
        ...tenantFilter,
        page: table.page,
        limit: table.size,
        // sort optional (backend boleh ignore)
        sort: table.sort,
      });

      if (tableReqRef.current !== stamp) return;

      const { rows, total } = normalizeRecap(list);

      setTable((prev) => ({
        ...prev,
        rows,
        total,
      }));
    } catch (e) {
      if (isDev && !isAbort?.(e))
        console.debug("[reports] loadTable error:", e);
      const msg = toUserMessage(
        e,
        "Gagal memuat daftar laporan. Silakan coba lagi.",
      );
      if (msg) setTableError(msg);

      setTable((prev) => ({ ...prev, rows: [], total: 0 }));
    } finally {
      if (tableReqRef.current === stamp) setTableLoading(false);
    }
  };

  useEffect(() => {
    loadMeta(); // eslint-disable-line
  }, [commonParams]);

  useEffect(() => {
    loadTable(); // eslint-disable-line
  }, [commonParams, table.page, table.size, table.sort]);

  useEffect(() => {
    const onTenantChanged = () => {
      setTable((t) => ({ ...t, page: 1 }));
      loadMeta();
      loadTable();
    };
    window.addEventListener("tenant:changed", onTenantChanged);
    return () => window.removeEventListener("tenant:changed", onTenantChanged);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Esc to close modal
  useEffect(() => {
    if (!showAddForm) return;
    const onEsc = (e) => e.key === "Escape" && setShowAddForm(false);
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [showAddForm]);

  // --------- Top Categories from pivot trend ---------
  const topCategories = useMemo(() => {
    const totals = {};
    (trend || []).forEach((row) => {
      Object.entries(row || {}).forEach(([k, v]) => {
        const key = String(k || "").toLowerCase();
        if (["date", "count", "total", "category"].includes(key)) return;
        const n = Number(v ?? 0);
        if (!Number.isFinite(n)) return;
        totals[k] = (totals[k] || 0) + n;
      });
    });

    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [trend]);

  // --------- handlers ---------
  const onOpenDetail = async (row) => {
    const stamp = ++detailReqRef.current;

    setCurrentRow({ ...row, _loading: true, _error: null });
    setDrawerOpen(true);

    try {
      const [detail, rep, notif] = await Promise.all([
        api.get(`/reports/${row.id}`),
        api.get(`/reports/${row.id}/reputation`).catch(() => ({ checks: [] })),
        api
          .get(`/reports/${row.id}/notifications`)
          .catch(() => ({ items: [] })),
      ]);

      if (detailReqRef.current !== stamp) return;

      setCurrentRow({
        ...row,
        detail,
        reputation: rep,
        notifications: notif,
        _loading: false,
        _error: null,
      });
    } catch (e) {
      if (isDev && !isAbort?.(e)) console.debug("[reports] detail error:", e);
      if (detailReqRef.current !== stamp) return;
      setCurrentRow((r) => ({
        ...r,
        _loading: false,
        _error: toUserMessage(
          e,
          "Gagal memuat detail laporan. Silakan coba lagi.",
        ),
      }));
    }
  };

  const onCloseDrawer = () => {
    detailReqRef.current += 1;
    setDrawerOpen(false);
  };

  const onSubmitNew = async (payloadFlat) => {
    await api.post("/reports", payloadFlat);
    setShowAddForm(false);
    loadTable();
    loadMeta();
  };

  const onRerun = async (ids) => {
    const body = { ids: Array.isArray(ids) ? ids : [ids] };
    await api.post("/intel/reputation/rerun", body);
    loadTable();
  };

  const onResend = async (ids) => {
    const body = { ids: Array.isArray(ids) ? ids : [ids] };
    await api.post("/notifications/resend", body);
    loadTable();
  };

  const onDelete = async (ids) => {
    await api.del("/reports", { ids: Array.isArray(ids) ? ids : [ids] });
    setSelection([]);
    loadTable();
  };

  // --------- render ---------
  return (
    <div className="min-h-screen w-full px-4 md:px-6 py-4 space-y-4">
      <KPIRow data={kpi} loading={metaLoading} error={metaError} />

      <div className="bg-white dark:bg-neutral-900 rounded-xl shadow p-4">
        <h3 className="text-base font-semibold mb-2">Trend by Category</h3>
        <LineChartByCategory
          data={Array.isArray(trend) ? trend : []}
          isDark={false}
          height="clamp(230px, 34vh, 360px)"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-neutral-900 rounded-xl shadow p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold">Top Categories</h3>
            <span className="text-xs opacity-60">Top 8</span>
          </div>
          <BarChartCompact
            data={Array.isArray(topCategories) ? topCategories : []}
            height={220}
            loading={metaLoading}
          />
        </div>

        <div className="bg-white dark:bg-neutral-900 rounded-xl shadow p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold">Action Distribution</h3>
            <span className="text-xs opacity-60">Top</span>
          </div>
          <BarChartCompact
            data={(Array.isArray(actDist) ? actDist : []).map((d) => ({
              name: d?.name,
              value: Number(d?.value || 0),
            }))}
            height={220}
            loading={metaLoading}
          />
        </div>

        <div className="bg-white dark:bg-neutral-900 rounded-xl shadow p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold">Severity Distribution</h3>
            <span className="text-xs opacity-60">Top</span>
          </div>
          <BarChartCompact
            data={(Array.isArray(sevDist) ? sevDist : []).map((d) => ({
              name: d?.name,
              value: Number(d?.value || 0),
            }))}
            height={220}
            loading={metaLoading}
          />
        </div>
      </div>

      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg md:text-xl font-semibold">Security Reports</h2>
      </div>

      <AddReportBubble
        onClick={() => setShowAddForm(true)}
        aria-label="Add report"
      />

      <ReportsTable
        rows={Array.isArray(table.rows) ? table.rows : []}
        page={table.page}
        size={table.size}
        total={table.total}
        sort={table.sort}
        viewMode={viewMode}
        selected={selection}
        loading={tableLoading}
        error={tableError}
        onSelect={setSelection}
        onChangePage={(p) => setTable((t) => ({ ...t, page: p }))}
        onChangeSize={(s) => setTable((t) => ({ ...t, size: s, page: 1 }))}
        onChangeSort={(s) => setTable((t) => ({ ...t, sort: s }))}
        onViewMode={setViewMode}
        onOpenDetail={onOpenDetail}
        onBulkRerun={() => selection.length && onRerun(selection)}
        onBulkResend={() => selection.length && onResend(selection)}
        onBulkDelete={() => selection.length && onDelete(selection)}
      />

      {showAddForm && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center overflow-y-hidden"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowAddForm(false)}
        >
          <div
            className="w-full max-w-2xl mx-4 rounded-2xl shadow-2xl bg-white overflow-hidden"
            style={{ height: "85vh" }}
            onClick={(e) => e.stopPropagation()}
          >
            <AddReportForm
              onSubmit={onSubmitNew}
              onClose={() => setShowAddForm(false)}
            />
          </div>
        </div>
      )}

      <ReportDetailDrawer
        open={drawerOpen}
        data={currentRow}
        onClose={onCloseDrawer}
        onRerun={() => currentRow?.id && onRerun(currentRow.id)}
        onResend={() => currentRow?.id && onResend(currentRow.id)}
      />
    </div>
  );
}
