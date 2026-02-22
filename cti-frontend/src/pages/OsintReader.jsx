// src/pages/OsintReader.jsx — FINAL (SAFE ERROR HANDLING)
import React, { useEffect, useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { buildApiUrl, resolveThumbUrl } from "../services/api";
import { getToken } from "../services/auth";

/**
 * OSINT Article Reader (List + Filters)
 * - STRICT endpoints: /api/osint/articles
 * - Thumbnail URL resolver: resolveThumbUrl()
 * - Detail route: /osint/articles/:id
 * - ✅ SAFE ERROR HANDLING: UI shows neutral messages, no technical leak
 * - ✅ Request header minimal (auth only)
 */

const CATEGORY_OPTIONS = [
  { label: "All", value: "" },
  { label: "OSINT", value: "OSINT" },
  { label: "Ransomware", value: "Ransomware" },
  { label: "DDoS", value: "DDoS" },
  { label: "Vulnerability", value: "Vulnerability" },
  { label: "Data Breach", value: "Data Breach" },
  { label: "Threat Actor", value: "Threat Actor" },
];

const IS_DEV = process.env.NODE_ENV !== "production";

function classNames(...xs) {
  return xs.filter(Boolean).join(" ");
}

// ------------------------------
// Safe error helpers (NO LEAK)
// ------------------------------
function uiErrorMessage(_err, fallback) {
  // never expose technical details to users
  return fallback || "Terjadi kesalahan. Silakan coba lagi.";
}

async function readErrorBodySafe(res) {
  // read error body for logging only (dev)
  try {
    const ct = res.headers?.get?.("content-type") || "";
    if (ct.includes("application/json")) return await res.json();
    return await res.text();
  } catch {
    return null;
  }
}

// ------------------------------
// Auth headers (auth only)
// ------------------------------

function getAuthHeaders({ withJson = false } = {}) {
  const token = getToken();

  const headers = {};
  if (withJson) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;

  return headers;
}

// ==================================================================
// HOOK: Fetch articles
// ==================================================================
function useArticles({ category, topOnly, search }) {
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);

  // NOTE: error shown to user must be neutral
  const [error, setError] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (topOnly) params.set("top_only", "true");
      if (search) params.set("search", search);

      const url = `${buildApiUrl("/api/osint/articles")}${
        params.toString() ? `?${params.toString()}` : ""
      }`;

      const res = await fetch(url, {
        method: "GET",
        headers: getAuthHeaders({ withJson: false }),
        credentials: "include",
      });

      if (!res.ok) {
        const dbg = await readErrorBodySafe(res);
        if (IS_DEV) console.debug("[OSINT] list failed:", res.status, dbg);
        throw new Error("LIST_FAILED");
      }

      const json = await res.json();

      const normalized = (Array.isArray(json) ? json : []).map((a) => ({
        ...a,
        thumbnail_url: resolveThumbUrl(a?.thumbnail_url),
      }));

      setData(normalized);
    } catch (err) {
      if (IS_DEV) console.debug("[OSINT] fetch articles error:", err);
      setError(uiErrorMessage(err, "Gagal memuat artikel. Silakan coba lagi."));
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [category, topOnly, search]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { data, loading, error, refetch: fetchData, setData, setError };
}

function EmptyState({ onReset }) {
  return (
    <div className="text-center py-20 border rounded-2xl border-dashed dark:border-gray-700">
      <div className="page-title mb-2">No articles found</div>
      <p className="text-gray-500 dark:text-gray-400 mb-6">
        Try adjusting your filter or search keyword.
      </p>
      <button
        onClick={onReset}
        className="px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500"
      >
        Reset Filters
      </button>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 animate-pulse">
      <div className="aspect-video bg-gray-200 dark:bg-gray-800" />
      <div className="p-4 space-y-3">
        <div className="h-5 bg-gray-200 dark:bg-gray-800 rounded w-3/4" />
        <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-1/2" />
        <div className="h-4 bg-gray-200 dark:bg-gray-800 rounded w-2/3" />
      </div>
    </div>
  );
}

function ArticleCard({ item, onOpen, onRegenerate, busy }) {
  const thumb = item.thumbnail_url;

  const created = useMemo(() => {
    try {
      return item.created_at ? new Date(item.created_at).toLocaleString() : "";
    } catch {
      return "";
    }
  }, [item.created_at]);

  return (
    <div className="group rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:shadow-lg transition">
      <div className="relative">
        {thumb ? (
          <img
            src={thumb}
            alt={item.title}
            className="aspect-video w-full object-cover"
          />
        ) : (
          <div className="aspect-video bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
            <span className="text-gray-500 dark:text-gray-400">
              No thumbnail
            </span>
          </div>
        )}

        {item.is_top && (
          <span className="absolute top-3 left-3 badge-text px-2 py-1 rounded-full bg-amber-500 text-white">
            TOP
          </span>
        )}
      </div>

      <div className="p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="badge-text px-2 py-1 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
            {item.category || "General"}
          </span>
          <span className="caption-text">{created}</span>
        </div>

        <h3 className="subsection-title mb-2 line-clamp-2">{item.title}</h3>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onOpen(item)}
            className="px-3 py-2 rounded-xl bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900 hover:opacity-90"
          >
            Read
          </button>

          {!thumb && (
            <button
              disabled={busy}
              onClick={() => onRegenerate(item)}
              className={classNames(
                "px-3 py-2 rounded-xl border",
                busy
                  ? "opacity-60 cursor-not-allowed border-gray-300"
                  : "border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800",
              )}
            >
              {busy ? "Generating…" : "Generate Thumbnail"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ==================================================================
// MAIN PAGE
// ==================================================================
export default function OsintReader() {
  const navigate = useNavigate();

  const [category, setCategory] = useState("");
  const [topOnly, setTopOnly] = useState(false);
  const [typing, setTyping] = useState("");
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState(null);

  const { data, loading, error, refetch, setData, setError } = useArticles({
    category,
    topOnly,
    search: q,
  });

  // debounce search
  useEffect(() => {
    const t = setTimeout(() => setQ(typing.trim()), 400);
    return () => clearTimeout(t);
  }, [typing]);

  const onOpen = (item) => navigate(`/osint/articles/${item.id}`);

  // ✅ SAFE: regenerate error message is neutral (no alert(err.message))
  const onRegenerate = async (item) => {
    setBusyId(item.id);
    setError(null);

    try {
      const payload = {
        category_override: item.category || "OSINT",
        seed_override: `${item.category || "OSINT"}::${item.title}`,
      };

      const url = buildApiUrl(
        `/api/osint/articles/${encodeURIComponent(item.id)}/thumbnail/regenerate`,
      );

      const res = await fetch(url, {
        method: "POST",
        headers: getAuthHeaders({ withJson: true }),
        body: JSON.stringify(payload),
        credentials: "include",
      });

      if (!res.ok) {
        const dbg = await readErrorBodySafe(res);
        if (IS_DEV)
          console.debug("[OSINT] regenerate failed:", res.status, dbg);
        throw new Error("REGEN_FAILED");
      }

      const fresh = await res.json();

      setData((prev) =>
        prev.map((x) =>
          x.id === item.id
            ? { ...x, thumbnail_url: resolveThumbUrl(fresh.thumbnail_url) }
            : x,
        ),
      );
    } catch (err) {
      if (IS_DEV) console.debug("[OSINT] regenerate error:", err);
      setError(
        uiErrorMessage(err, "Gagal membuat thumbnail. Silakan coba lagi."),
      );
    } finally {
      setBusyId(null);
    }
  };

  const resetFilters = () => {
    setCategory("");
    setTopOnly(false);
    setTyping("");
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      {/* HEADER */}
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h1 className="page-title">OSINT Articles</h1>

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <input
            type="text"
            value={typing}
            onChange={(e) => setTyping(e.target.value)}
            placeholder="Search title…"
            className="w-64 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-4 py-2"
          />

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2"
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={topOnly}
              onChange={(e) => setTopOnly(e.target.checked)}
              className="rounded-md border-gray-300 text-indigo-600"
            />
            <span className="body-text-secondary">Show Top Only</span>
          </label>

          <button
            onClick={refetch}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500"
          >
            Refresh
          </button>
        </div>
      </div>

      {/* ERROR (neutral) */}
      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300 border border-red-200">
          {error}
        </div>
      )}

      {/* CONTENT */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : data.length === 0 ? (
        <EmptyState onReset={resetFilters} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
          {data.map((item) => (
            <ArticleCard
              key={item.id}
              item={item}
              onOpen={onOpen}
              onRegenerate={onRegenerate}
              busy={busyId === item.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
