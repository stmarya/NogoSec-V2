// src/pages/RecapTicket.jsx — FINAL (SAFE ERROR HANDLING + STABLE FETCH)

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { useSearchParams } from "react-router-dom";
import { buildApiUrl, POST } from "../services/api";
import {
  getSelectedTenant,
  setSelectedTenant,
  meTenants,
} from "../services/auth";

// ... (existing imports)

const CARD =
  "rounded-2xl border border-gray-200 bg-white shadow-sm panel-hover dark:border-gray-800 dark:bg-gray-900";
const BTN =
  "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold transition border";
const BTN_PRIMARY =
  "bg-gray-900 text-white border-gray-900 hover:bg-black dark:bg-white dark:text-gray-900 dark:border-white dark:hover:bg-gray-100";
const BTN_GHOST =
  "bg-white text-gray-900 border-gray-200 hover:bg-gray-50 dark:bg-gray-900 dark:text-gray-100 dark:border-gray-800 dark:hover:bg-gray-800";
const INPUT =
  "w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 outline-none ring-0 focus:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-700";
const SELECT = INPUT;

const DEFAULT_LIMIT = 20;

// Backend supports: Closed | Open | In Progress (case-insensitive) + "all"
const STATUS_OPTIONS = ["all", "Closed", "Open", "In Progress"];

// Backend expects severity enum text like: critical/high/medium/low/info
const SEVERITY_OPTIONS = ["all", "critical", "high", "medium", "low", "info"];

// Mapping tenant → default client name (untuk filter & judul)
const TENANT_CLIENT_MAP = {
  default: "IFG",
  taspen: "Taspen",
  boii: "BOII",
  ciliwung: "Ciliwung",
};

const IS_DEV = process.env.NODE_ENV !== "production";
const DEBUG_RECAP_EVENTS =
  IS_DEV &&
  ["1", "true", "yes", "on"].includes(
    String(process.env.REACT_APP_DEBUG_RECAP_EVENTS || "")
      .trim()
      .toLowerCase(),
  );

function deriveClientFromTenant(tenantKey) {
  if (!tenantKey) return null;
  const key = String(tenantKey).toLowerCase();
  const mapped = TENANT_CLIENT_MAP[key];
  if (mapped) return mapped;
  return tenantKey.charAt(0).toUpperCase() + tenantKey.slice(1);
}

// ===== SAFE ERROR HELPERS =====
function uiErrorMessage(_err, fallback) {
  return fallback || "Terjadi kesalahan. Silakan coba lagi.";
}
function logDev(...args) {
  if (IS_DEV) console.debug(...args);
}
function logRecapEvent(...args) {
  if (DEBUG_RECAP_EVENTS) console.info(...args);
}

// ===== formatting =====
function fmtDateTime(v) {
  if (!v) return "-";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(d);
}

function fmtDateOnly(v) {
  if (!v) return "-";
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function secondsToHuman(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return "-";
  const s = Math.floor(n % 60);
  const m = Math.floor((n / 60) % 60);
  const h = Math.floor(n / 3600);
  if (h > 0) return `${h}j ${m}m ${s}d`;
  if (m > 0) return `${m}m ${s}d`;
  return `${s}d`;
}

function shortId(v) {
  if (!v) return "-";
  const s = String(v);
  if (s.startsWith("K_T_")) return s;
  return s.length > 10 ? s.slice(0, 10) : s;
}

function normalizeArray(v) {
  if (!v) return [];
  if (Array.isArray(v))
    return v
      .filter(Boolean)
      .map((x) => String(x).trim())
      .filter(Boolean);
  return String(v)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function severityBadgeClass(sev) {
  const s = String(sev || "unknown").toLowerCase();
  if (s === "critical")
    return "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200";
  if (s === "high")
    return "bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-200";
  if (s === "medium")
    return "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200";
  if (s === "low")
    return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200";
  if (s === "info")
    return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200";
  return "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200";
}

function statusBadgeClass(st) {
  const s = String(st || "").toLowerCase();
  if (s === "closed")
    return "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200";
  if (s === "open")
    return "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-200";
  if (s.includes("progress"))
    return "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-200";
  return "bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200";
}

// ===== Subject generator fallback (if backend doesn't provide subject) =====
function buildSubject(row) {
  const kategori = (row?.category || row?.category_raw || "")
    .toString()
    .toLowerCase();
  const ip = (row?.ip || "").toString().trim();
  const dest = (row?.dest_ip_raw || row?.destination_ip || "")
    .toString()
    .trim();
  const targetHost = (row?.target_host || "").toString().trim();
  const total = row?.total_activity != null ? String(row.total_activity) : "";
  const country = (row?.country || "").toString().trim();
  const url = (row?.url || "").toString().trim();

  if (row?.subject && String(row.subject).trim())
    return String(row.subject).trim();

  const unknownSrc = "unknown source";
  const unknownTgt = "unknown target";

  const srcLabel = ip ? `IP ${ip}` : unknownSrc;
  const locLabel = country ? ` (${country})` : "";
  const hostLabel = targetHost || unknownTgt;

  switch (kategori) {
    case "remoting":
      return `Suspicious Remote Access detected from ${srcLabel}${
        dest ? ` to ${dest}` : ""
      }.`;

    case "web attack":
      return `Web Attack detected on ${hostLabel} from ${srcLabel}${locLabel}${
        total ? ` (${total} attempts)` : "."
      }`;

    case "malicious url":
      return `Suspicious URL Access detected from ${srcLabel}${
        url ? ` targeting ${url}` : ""
      }.`;

    case "malware":
      return `Malware execution detected on ${hostLabel} from ${srcLabel}.`;

    default: {
      const catLabel = row?.category || "Security Incident";
      if (url) return `${catLabel} related to URL ${url}.`;
      if (targetHost) return `${catLabel} targeting ${targetHost}.`;
      if (ip) return `${catLabel} detected from ${srcLabel}.`;
      return `${catLabel} detected.`;
    }
  }
}

// ===== helpers lain =====
function buildQuery(params) {
  const usp = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === "" || v === "all") return;
    if (Array.isArray(v)) {
      v.forEach((it) => {
        if (it != null && String(it).trim() !== "") usp.append(k, String(it));
      });
      return;
    }
    usp.set(k, String(v));
  });
  return usp.toString();
}

function pad2(n) {
  const s = String(n);
  return s.length >= 2 ? s : `0${s}`;
}

function toISODate(d) {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return "";
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function parseISODate(s) {
  if (!s) return null;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatRangeLabel(startISO, endISO) {
  const s = parseISODate(startISO);
  const e = parseISODate(endISO);
  if (!s || !e) return "-";
  const fmt = new Intl.DateTimeFormat("id-ID", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
  return `${fmt.format(s)} — ${fmt.format(e)}`;
}

function fallbackThisMonthRange() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { start: toISODate(start), end: toISODate(end) };
}

// ===== Main Page =====
export default function RecapTicket() {
  const [searchParams] = useSearchParams();

  // Tenant state (init from storage)
  const [tenantKey, setTenantKey] = useState(() => {
    try {
      const t = getSelectedTenant?.();
      if (!t) return null;
      if (typeof t === "string") return t;
      if (typeof t === "number") return String(t);
      if (typeof t === "object") {
        return (
          t.slug || t.name || t.tenant || (t.id != null ? String(t.id) : null)
        );
      }
      return String(t);
    } catch {
      return null;
    }
  });

  const [resolvingTenant, setResolvingTenant] = useState(false);

  // Active resolution: if tenantKey is null, try to fetch meTenants and pick one
  useEffect(() => {
    if (tenantKey) return; // already have one

    // checks if we are already resolving to avoid double call
    setResolvingTenant(true);

    const resolve = async () => {
      try {
        logRecapEvent("[RecapTicket] Active resolving tenant...");
        // Don't swallow error here, let the catch block handle it
        const data = await meTenants();

        // CHECK IF DECRYPTION FAILED
        if (data && data.enc) {
          console.error(
            "[RecapTicket] Encrypted payload received from backend for browser client.",
          );
          setError(
            "CONFIGURATION ERROR: Backend returned encrypted payload for browser client. Please configure endpoint to return plaintext JSON.",
          );
          setResolvingTenant(false);
          return;
        }

        const list = Array.isArray(data?.memberships) ? data.memberships : [];
        if (!list.length) {
          logRecapEvent("[RecapTicket] No memberships found.");
          setResolvingTenant(false);
          return;
        }

        // Logic similar to TenantSwitcher
        let chosen = "";
        if (data?.default_tenant_id) {
          const def = list.find(
            (t) => Number(t.id) === Number(data.default_tenant_id),
          );
          if (def?.slug) chosen = String(def.slug);
        }
        if (!chosen && list[0]?.slug) chosen = String(list[0].slug);

        if (chosen) {
          logRecapEvent("[RecapTicket] Resolved tenant:", chosen);
          setTenantKey(chosen);
          setSelectedTenant(chosen); // Sync global storage

          // Dispatch event so other components (like TopBar) sync up if needed
          window.dispatchEvent(
            new CustomEvent("tenant:changed", { detail: { slug: chosen } }),
          );
        }
      } catch (e) {
        logDev("[RecapTicket] Failed to resolve tenant:", e);
      } finally {
        setResolvingTenant(false);
      }
    };

    resolve();
  }, [tenantKey]);

  // Listen for tenant changes (TopBar switcher)
  useEffect(() => {
    const onTenantChanged = (e) => {
      const slug = e.detail?.slug;
      logRecapEvent("[RecapTicket] tenant:changed event:", slug);
      if (slug) setTenantKey(slug);
      else {
        // fallback read
        const t = getSelectedTenant?.();
        const k =
          typeof t === "object"
            ? t?.slug || t?.name || t?.tenant
            : String(t || "");
        logRecapEvent("[RecapTicket] fallback tenant:", k);
        setTenantKey(k || null);
      }
    };

    window.addEventListener("tenant:changed", onTenantChanged);
    return () => window.removeEventListener("tenant:changed", onTenantChanged);
  }, []);

  const client = useMemo(
    () => (tenantKey ? deriveClientFromTenant(tenantKey) : null),
    [tenantKey],
  );

  // time range dari TopBar (URL)
  const { effectiveStart, effectiveEnd } = useMemo(() => {
    const start = searchParams.get("start") || "";
    const end = searchParams.get("end") || "";
    if (start && end) return { effectiveStart: start, effectiveEnd: end };
    const fb = fallbackThisMonthRange();
    return { effectiveStart: fb.start, effectiveEnd: fb.end };
  }, [searchParams]);

  const [status, setStatus] = useState("all");
  const [severity, setSeverity] = useState("all");
  const [actionFilter, setActionFilter] = useState("");
  const [q, setQ] = useState("");

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(DEFAULT_LIMIT);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    critical: 0,
    high: 0,
    avg_response_seconds: null,
  });
  const [totalPages, setTotalPages] = useState(1);

  const [selectedRow, setSelectedRow] = useState(null);

  // Send modal
  const [sendOpen, setSendOpen] = useState(false);
  const [sendChannel, setSendChannel] = useState("telegram");
  const [sendFormat, setSendFormat] = useState("pdf");
  const [sendTo, setSendTo] = useState("");
  const [sendMessage, setSendMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState("");

  const qDebounceRef = useRef(null);
  const inFlightSigRef = useRef("");
  const inFlightAbortRef = useRef(null);
  const initializedPageEffectRef = useRef(false);

  const rangeLabel = useMemo(
    () => formatRangeLabel(effectiveStart, effectiveEnd),
    [effectiveStart, effectiveEnd],
  );

  const title = useMemo(() => {
    const label = client || tenantKey || "-";
    return `Recap Ticket ${label} (${rangeLabel})`;
  }, [client, tenantKey, rangeLabel]);

  const computedRows = useMemo(() => {
    return (rows || []).map((r) => {
      const ticketId = r.ticket_id || r.ticket_code || r.ticket_uuid || r.id;
      const ticketTime = r.ticket_time || r.created_at || r.createdAt;
      const startAlertTime =
        r.start_alert_time ||
        r.reported_at ||
        r.reportedAt ||
        r.created_at ||
        r.createdAt;
      const responseTime = r.response_time || r.time_sent || r.timeSent;
      const sev = (r.severity || r.severity_raw || "unknown").toString();

      const actions = normalizeArray(
        r.action_all || r.actions || r.action_raw || r.action_primary,
      );

      let st = r.status;
      if (!st) st = responseTime ? "Closed" : "Open";

      let durationSec = r.response_duration_seconds;
      if (durationSec == null) {
        const a = startAlertTime ? new Date(startAlertTime) : null;
        const b = responseTime ? new Date(responseTime) : null;
        if (
          a &&
          b &&
          !Number.isNaN(a.getTime()) &&
          !Number.isNaN(b.getTime())
        ) {
          durationSec = Math.max(
            0,
            Math.floor((b.getTime() - a.getTime()) / 1000),
          );
        } else {
          durationSec = null;
        }
      }

      const sourceIp = (r.ip || "").toString().trim();
      const country = (r.country || "").toString().trim();
      const username = (r.username || "").toString().trim();
      const sourceLabel = sourceIp
        ? `${sourceIp}${
            username ? ` (${username})` : country ? ` (${country})` : ""
          }`
        : "-";

      return {
        ...r,
        _ticketId: ticketId,
        _ticketTime: ticketTime,
        _subject: buildSubject(r),
        _severity: sev,
        _actions: actions,
        _startAlertTime: startAlertTime,
        _responseTime: responseTime,
        _status: st,
        _durationSec: durationSec,
        _sourceLabel: sourceLabel,
      };
    });
  }, [rows]);

  // ===== Fetch recap (stable callback) =====
  const fetchRecapTickets = useCallback(
    async ({ nextPage = page, nextLimit = limit, nextQ = q } = {}) => {
      // If we are currently resolving tenant, do not show error yet, just return
      if (!tenantKey) {
        if (!resolvingTenant) {
          setError("Tenant belum dipilih (tenant tidak ditemukan).");
        }
        return;
      }
      if (!effectiveStart || !effectiveEnd) {
        setError("Time range belum tersedia dari TopBar (start/end).");
        return;
      }

      const requestSig = JSON.stringify({
        tenant_id: tenantKey || "",
        start: effectiveStart,
        end: effectiveEnd,
        status: status === "all" ? "" : status,
        severity: severity === "all" ? "" : String(severity).toLowerCase(),
        action: actionFilter || "",
        q: nextQ || "",
        page: nextPage,
        limit: nextLimit,
      });

      if (inFlightSigRef.current === requestSig) {
        return;
      }

      if (inFlightAbortRef.current) {
        try {
          inFlightAbortRef.current.abort();
        } catch {
          // noop
        }
      }

      const abortController = new AbortController();
      inFlightAbortRef.current = abortController;
      inFlightSigRef.current = requestSig;

      setLoading(true);
      setError("");

      try {
        const payload = {
          tenant_id: tenantKey || undefined,
          start: effectiveStart,
          end: effectiveEnd,
          status: status === "all" ? undefined : status,
          severity:
            severity === "all" ? undefined : String(severity).toLowerCase(),
          action: actionFilter || undefined,
          q: nextQ || undefined,
          page: nextPage,
          limit: nextLimit,
        };

        const data = await POST("/api/reports/recap/query", payload, {
          signal: abortController.signal,
        });

        setRows(Array.isArray(data?.rows) ? data.rows : []);
        setSummary({
          total: Number(data?.summary?.total || 0),
          critical: Number(data?.summary?.critical || 0),
          high: Number(data?.summary?.high || 0),
          avg_response_seconds:
            data?.summary?.avg_response_seconds != null
              ? Number(data.summary.avg_response_seconds)
              : null,
        });
        setTotalPages(Number(data?.total_pages || data?.totalPages || 1) || 1);
      } catch (e) {
        if (e?.name === "AbortError" || e?.__ABORT) {
          return;
        }
        logDev("[RecapTicket] fetch recap error:", e);
        setRows([]);
        setSummary({
          total: 0,
          critical: 0,
          high: 0,
          avg_response_seconds: null,
        });
        setTotalPages(1);

        // ✅ neutral UI message
        setError(
          uiErrorMessage(e, "Gagal memuat recap ticket. Silakan coba lagi."),
        );
      } finally {
        if (inFlightAbortRef.current === abortController) {
          inFlightAbortRef.current = null;
        }
        if (inFlightSigRef.current === requestSig) {
          inFlightSigRef.current = "";
        }
        setLoading(false);
      }
    },
    [
      tenantKey,
      effectiveStart,
      effectiveEnd,
      client,
      status,
      severity,
      actionFilter,
      page,
      limit,
      q,
    ],
  );

  // reset page ketika filter/range/limit berubah → fetch page 1
  useEffect(() => {
    setPage(1);
    fetchRecapTickets({ nextPage: 1, nextLimit: limit, nextQ: q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    client,
    status,
    severity,
    actionFilter,
    tenantKey,
    effectiveStart,
    effectiveEnd,
    limit,
  ]);

  // debounce search → fetch page 1
  useEffect(() => {
    if (qDebounceRef.current) clearTimeout(qDebounceRef.current);
    qDebounceRef.current = setTimeout(() => {
      setPage(1);
      fetchRecapTickets({ nextPage: 1, nextLimit: limit, nextQ: q });
    }, 350);

    return () => {
      if (qDebounceRef.current) clearTimeout(qDebounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  // page change → fetch that page (avoid duplicate on initial)
  useEffect(() => {
    if (!initializedPageEffectRef.current) {
      initializedPageEffectRef.current = true;
      return;
    }
    fetchRecapTickets({ nextPage: page, nextLimit: limit, nextQ: q });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    return () => {
      if (inFlightAbortRef.current) {
        try {
          inFlightAbortRef.current.abort();
        } catch {
          // noop
        }
      }
    };
  }, []);

  // ===== Export & Send =====
  function onDownload(format) {
    if (!tenantKey || !effectiveStart || !effectiveEnd) return;
    const qsStr = buildQuery({
      tenant_id: tenantKey || undefined,
      start: effectiveStart,
      end: effectiveEnd,
      status,
      severity: severity === "all" ? "all" : String(severity).toLowerCase(),
      action: actionFilter || undefined,
      q,
      format,
    });
    window.open(
      `${buildApiUrl("/api/reports/recap/export")}?${qsStr}`,
      "_blank",
      "noopener,noreferrer",
    );
  }

  async function onSend() {
    if (!tenantKey || !effectiveStart || !effectiveEnd) return;
    if (!sendTo.trim()) {
      setSendErr("Tujuan (chat_id / phone / email) wajib diisi.");
      return;
    }
    setSending(true);
    setSendErr("");

    try {
      const payload = {
        tenant_id: tenantKey || null,
        start: effectiveStart,
        end: effectiveEnd,
        status: status === "all" ? null : status,
        severity: severity === "all" ? null : String(severity).toLowerCase(),
        action: actionFilter || null,
        q: q || null,
        channel: sendChannel,
        format: sendFormat,
        destination: sendTo.trim(),
        message: sendMessage?.trim() || null,
      };

      await POST("/api/reports/recap/send", payload);

      setSendOpen(false);
      setSendTo("");
      setSendMessage("");
    } catch (e) {
      logDev("[RecapTicket] send error:", e);
      setSendErr(
        uiErrorMessage(e, "Gagal mengirim report. Silakan coba lagi."),
      );
    } finally {
      setSending(false);
    }
  }

  const resetFilters = () => {
    setStatus("all");
    setSeverity("all");
    setActionFilter("");
    setQ("");
    setPage(1);
  };

  return (
    <div className="p-4 md:p-6">
      {/* Resolving indicator overlay or inline */}
      {resolvingTenant && !tenantKey && (
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700 dark:border-blue-900/30 dark:bg-blue-900/20 dark:text-blue-200 flex items-center gap-2">
          <svg
            className="animate-spin h-4 w-4 text-blue-700 dark:text-blue-200"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            ></circle>
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            ></path>
          </svg>
          Checking tenant access...
        </div>
      )}

      {/* Header */}
      <div className="mb-4 flex flex-col gap-3 md:mb-6 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">
            {title}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            View & evaluasi tiket mengikuti time range dari TopBar.
          </p>
          <div className="mt-2 inline-flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            <span className="rounded-full border border-gray-200 bg-white px-3 py-1 dark:border-gray-800 dark:bg-gray-900">
              Dates: {rangeLabel}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={`${BTN} ${BTN_GHOST}`}
            onClick={() => onDownload("csv")}
            disabled={loading}
            title="Download CSV"
          >
            Download CSV
          </button>
          <button
            type="button"
            className={`${BTN} ${BTN_GHOST}`}
            onClick={() => onDownload("xlsx")}
            disabled={loading}
            title="Download Excel"
          >
            Download Excel
          </button>
          <button
            type="button"
            className={`${BTN} ${BTN_PRIMARY}`}
            onClick={() => setSendOpen(true)}
            disabled={loading}
            title="Send report"
          >
            Send Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className={`${CARD} mb-4 p-4`}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
              Severity
            </label>
            <select
              className={SELECT}
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {SEVERITY_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s === "all" ? "All" : s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
              Status
            </label>
            <select
              className={SELECT}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s === "all" ? "All" : s}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
              Action
            </label>
            <input
              className={INPUT}
              placeholder="Filter action (contains)..."
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
            />
          </div>

          <div className="md:col-span-12">
            <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
              Search
            </label>
            <input
              className={INPUT}
              placeholder="Cari Ticket ID / keyword di Subject / IP / host..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        </div>

        {error ? (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-200">
            {error}
            <div className="mt-2">
              <button
                type="button"
                className={`${BTN} ${BTN_GHOST}`}
                onClick={() =>
                  fetchRecapTickets({ nextPage: 1, nextLimit: limit, nextQ: q })
                }
                disabled={loading}
              >
                Retry
              </button>
              <button
                type="button"
                className={`${BTN} ${BTN_GHOST} ml-2`}
                onClick={resetFilters}
                disabled={loading}
              >
                Reset Filters
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Summary */}
      <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className={`${CARD} p-4`}>
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
            Total Tickets
          </div>
          <div className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
            {loading ? "…" : summary.total}
          </div>
          <div className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            Periode: {rangeLabel}
          </div>
        </div>

        <div className={`${CARD} p-4`}>
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
            Critical
          </div>
          <div className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
            {loading ? "…" : summary.critical}
          </div>
        </div>

        <div className={`${CARD} p-4`}>
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
            High
          </div>
          <div className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
            {loading ? "…" : summary.high}
          </div>
        </div>

        <div className={`${CARD} p-4`}>
          <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
            Avg Response Time
          </div>
          <div className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100">
            {loading ? "…" : secondsToHuman(summary.avg_response_seconds)}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className={`${CARD} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-800">
          <div className="text-sm font-semibold text-gray-900 dark:text-gray-100">
            Recap Table
          </div>

          <div className="flex items-center gap-2">
            <div className="text-xs text-gray-500 dark:text-gray-400">
              Page {page} / {totalPages}
            </div>
            <select
              className="rounded-xl border border-gray-200 bg-white px-2 py-1 text-xs text-gray-900 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-100"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value) || DEFAULT_LIMIT);
                setPage(1);
              }}
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}/page
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="min-w-[1200px] w-full border-collapse">
            <thead className="bg-gray-50 text-xs font-semibold text-gray-700 dark:bg-gray-800/40 dark:text-gray-200">
              <tr>
                <th className="px-4 py-3 text-left">Ticket ID</th>
                <th className="px-4 py-3 text-left">Ticket Time</th>
                <th className="px-4 py-3 text-left">Subject</th>
                <th className="px-4 py-3 text-left">Severity</th>
                <th className="px-4 py-3 text-left">Action</th>
                <th className="px-4 py-3 text-left">Start Alert Time</th>
                <th className="px-4 py-3 text-left">Response Time</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Source IP</th>
                <th className="px-4 py-3 text-left">Resp. Duration</th>
              </tr>
            </thead>

            <tbody className="text-sm text-gray-800 dark:text-gray-100">
              {loading ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-8 text-center text-gray-500 dark:text-gray-400"
                  >
                    Loading data...
                  </td>
                </tr>
              ) : computedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-8 text-center text-gray-500 dark:text-gray-400"
                  >
                    Tidak ada data untuk filter/periode ini.
                  </td>
                </tr>
              ) : (
                computedRows.map((r, idx) => (
                  <tr
                    key={r.ticket_uuid || r.id || `${r._ticketId}-${idx}`}
                    className={`cursor-pointer border-t border-gray-100 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-800/30 ${
                      idx % 2 === 1
                        ? "bg-white dark:bg-gray-900"
                        : "bg-gray-50/30 dark:bg-gray-900"
                    }`}
                    onClick={() => setSelectedRow(r)}
                  >
                    <td className="px-4 py-3 font-mono text-xs">
                      {shortId(r._ticketId)}
                    </td>
                    <td className="px-4 py-3">{fmtDateOnly(r._ticketTime)}</td>
                    <td className="px-4 py-3">
                      <div className="max-w-[520px] truncate">{r._subject}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${severityBadgeClass(
                          r._severity,
                        )}`}
                      >
                        {String(r._severity || "unknown").toLowerCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(r._actions || []).slice(0, 3).map((a, i2) => (
                          <span
                            key={`${a}-${i2}`}
                            className="inline-flex items-center rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-100"
                            title={a}
                          >
                            {a}
                          </span>
                        ))}
                        {(r._actions || []).length > 3 ? (
                          <span className="text-xs text-gray-500 dark:text-gray-400">
                            +{(r._actions || []).length - 3}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {fmtDateTime(r._startAlertTime)}
                    </td>
                    <td className="px-4 py-3">
                      {fmtDateTime(r._responseTime)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(
                          r._status,
                        )}`}
                      >
                        {r._status}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {r._sourceLabel}
                    </td>
                    <td className="px-4 py-3">
                      {secondsToHuman(r._durationSec)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 dark:border-gray-800">
          <div className="text-xs text-gray-500 dark:text-gray-400">
            Total rows: {summary.total}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className={`${BTN} ${BTN_GHOST}`}
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Prev
            </button>
            <button
              type="button"
              className={`${BTN} ${BTN_GHOST}`}
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Drawer Detail */}
      {selectedRow ? (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setSelectedRow(null)}
          />
          <div className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-2xl dark:bg-gray-950">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm text-gray-500 dark:text-gray-400">
                  Ticket
                </div>
                <div className="text-lg font-bold text-gray-900 dark:text-gray-100">
                  {shortId(selectedRow._ticketId)}
                </div>
              </div>
              <button
                type="button"
                className={`${BTN} ${BTN_GHOST}`}
                onClick={() => setSelectedRow(null)}
              >
                Close
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className={`${CARD} p-4`}>
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  Subject
                </div>
                <div className="mt-1 whitespace-pre-wrap text-sm text-gray-900 dark:text-gray-100">
                  {selectedRow._subject}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Ticket Time
                  </div>
                  <div className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                    {fmtDateTime(selectedRow._ticketTime)}
                  </div>
                </div>

                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Severity
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${severityBadgeClass(
                        selectedRow._severity,
                      )}`}
                    >
                      {String(selectedRow._severity || "unknown").toLowerCase()}
                    </span>
                  </div>
                </div>

                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Start Alert Time
                  </div>
                  <div className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                    {fmtDateTime(selectedRow._startAlertTime)}
                  </div>
                </div>

                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Response Time
                  </div>
                  <div className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                    {fmtDateTime(selectedRow._responseTime)}
                  </div>
                </div>

                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Response Duration
                  </div>
                  <div className="mt-1 text-sm text-gray-900 dark:text-gray-100">
                    {secondsToHuman(selectedRow._durationSec)}
                  </div>
                </div>

                <div className={`${CARD} p-4`}>
                  <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                    Status
                  </div>
                  <div className="mt-1">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeClass(
                        selectedRow._status,
                      )}`}
                    >
                      {selectedRow._status}
                    </span>
                  </div>
                </div>
              </div>

              <div className={`${CARD} p-4`}>
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  Actions
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(selectedRow._actions || []).length ? (
                    selectedRow._actions.map((a, i) => (
                      <span
                        key={`${a}-${i}`}
                        className="inline-flex items-center rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold text-gray-800 dark:bg-gray-800 dark:text-gray-100"
                      >
                        {a}
                      </span>
                    ))
                  ) : (
                    <div className="text-sm text-gray-500 dark:text-gray-400">
                      -
                    </div>
                  )}
                </div>
              </div>

              <div className={`${CARD} p-4`}>
                <div className="text-xs font-semibold text-gray-500 dark:text-gray-400">
                  Source IP
                </div>
                <div className="mt-1 font-mono text-xs text-gray-900 dark:text-gray-100">
                  {selectedRow._sourceLabel}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Send Modal */}
      {sendOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => !sending && setSendOpen(false)}
          />
          <div className={`${CARD} relative w-full max-w-lg p-5`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-gray-900 dark:text-gray-100">
                  Send Recap Report
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  {client || tenantKey || "-"} • {rangeLabel}
                </div>
              </div>
              <button
                type="button"
                className={`${BTN} ${BTN_GHOST}`}
                onClick={() => !sending && setSendOpen(false)}
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Channel
                </label>
                <select
                  className={SELECT}
                  value={sendChannel}
                  onChange={(e) => setSendChannel(e.target.value)}
                >
                  <option value="telegram">Telegram</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Format
                </label>
                <select
                  className={SELECT}
                  value={sendFormat}
                  onChange={(e) => setSendFormat(e.target.value)}
                >
                  <option value="pdf">PDF</option>
                  <option value="xlsx">Excel</option>
                  <option value="csv">CSV</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Destination (chat_id / phone / email)
                </label>
                <input
                  className={INPUT}
                  value={sendTo}
                  onChange={(e) => setSendTo(e.target.value)}
                  placeholder="contoh: -100xxxxxxxxxx / 62812xxxx / soc@company.com"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Message (optional)
                </label>
                <textarea
                  className={`${INPUT} min-h-[90px]`}
                  value={sendMessage}
                  onChange={(e) => setSendMessage(e.target.value)}
                  placeholder="Pesan pengantar..."
                />
              </div>

              {sendErr ? (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-200">
                  {sendErr}
                </div>
              ) : null}

              <div className="mt-1 flex items-center justify-end gap-2">
                <button
                  type="button"
                  className={`${BTN} ${BTN_GHOST}`}
                  onClick={() => !sending && setSendOpen(false)}
                  disabled={sending}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={`${BTN} ${BTN_PRIMARY}`}
                  onClick={onSend}
                  disabled={sending}
                >
                  {sending ? "Sending..." : "Send"}
                </button>
              </div>

              <div className="text-xs text-gray-500 dark:text-gray-400">
                * Endpoint backend yang dipakai:{" "}
                <span className="font-mono">POST /api/reports/recap/send</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
