import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  MagnifyingGlassIcon,
  PlusIcon,
  FireIcon,
  GlobeAltIcon,
  EnvelopeIcon,
  LinkIcon,
  FingerPrintIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import api from "../services/api";

/**
 * HOME — Threat Hunting Landing Page
 * -------------------------------------------------------------
 * - Hero title + global search bar
 * - Smart query classification (IP/URL/Domain/Email/CVE/Hash/Keyword)
 * - Contextual suggestions: Reputation, CVE Search, OSINT Leaks
 * - Trending Insights: latest CVE cards
 * - TailwindCSS + Framer Motion animations
 */

export default function Home() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [items, setItems] = useState([]); // normalized CVE list
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // keyboard focus mgmt for suggestion list
  const [active, setActive] = useState(-1);
  const inputRef = useRef(null);

  // --- fetch recent CVEs (8) -------------------------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        let res = await api.get(`/api/cves/recent?limit=8`);
        const rawList = Array.isArray(res)
          ? res
          : res?.items || res?.data || res?.results || res?.list || [];
        const normalized = rawList.map(normalizeCve).filter(Boolean);
        if (alive) setItems(normalized);
      } catch (e) {
        try {
          const r = await fetch(`/api/cves/recent?limit=8`);
          if (!r.ok) throw new Error(`${r.status}`);
          const j = await r.json();
          const rawList = Array.isArray(j) ? j : j?.items || j?.data || [];
          if (alive) setItems(rawList.map(normalizeCve).filter(Boolean));
        } catch (err) {
          if (alive) setError("Gagal memuat CVE terbaru.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // --- smart suggestions -----------------------------------------------------
  const suggestions = useMemo(() => buildSuggestions(q.trim()), [q]);

  // --- search submit ---------------------------------------------------------
  const onSubmit = (e) => {
    e.preventDefault();
    const query = (q || "").trim();
    if (!query) return;

    if (suggestions.length > 0) {
      const s = suggestions[Math.max(0, active)];
      navigate(s.to);
      return;
    }

    // Fallback → general CVE search
    navigate(`/cves/search?q=${encodeURIComponent(query)}&auto=1`);
  };

  const onKeyDown = (e) => {
    if (suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((v) => (v + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((v) => (v - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      if (active >= 0 && active < suggestions.length) {
        e.preventDefault();
        navigate(suggestions[active].to);
      }
    } else if (e.key === "Escape") {
      setActive(-1);
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] w-full bg-gray-50 dark:bg-gray-900">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* HERO */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="pt-16 sm:pt-20 lg:pt-24 text-center"
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-medium text-gray-600 shadow-sm ring-1 ring-gray-200 dark:bg-gray-800/50 dark:text-gray-300 dark:ring-gray-700">
            <span className="inline-block h-2 w-2 rounded-full bg-rose-500" />
            Real‑time Cyber Threat Intelligence
          </div>

          <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-gray-900 sm:text-5xl lg:text-6xl dark:text-white">
            <span className="align-middle">⚡</span>{" "}
            <span className="bg-gradient-to-r from-gray-900 via-rose-600 to-pink-600 bg-clip-text text-transparent dark:from-white dark:via-rose-400 dark:to-pink-400">
              Threat Hunting
            </span>
          </h1>

          {/* Search */}
          <div className="relative mx-auto mt-10 w-full max-w-4xl">
            <form
              onSubmit={onSubmit}
              className="flex w-full items-center gap-2 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700"
            >
              <div className="pointer-events-none pl-3">
                <MagnifyingGlassIcon className="h-6 w-6 text-gray-400" />
              </div>
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(-1);
                }}
                onKeyDown={onKeyDown}
                placeholder="Search Keywords, IP, Domains, Emails, CVE IDs, Hashes, URLs ..."
                className="flex-1 rounded-xl border-0 bg-transparent py-3 pl-1 text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-0 dark:text-white"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-3 text-white hover:bg-rose-600 focus:outline-none active:scale-[.99]"
              >
                <span className="hidden sm:inline">Search</span>
                <MagnifyingGlassIcon className="h-5 w-5" />
              </button>
            </form>

            {/* Suggestion Panel */}
            {q.trim() && suggestions.length > 0 && (
              <div className="absolute z-10 mt-2 w-full overflow-hidden rounded-xl bg-white shadow-lg ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700">
                {suggestions.map((s, i) => (
                  <button
                    key={s.to + i}
                    onMouseEnter={() => setActive(i)}
                    onMouseLeave={() => setActive(-1)}
                    onClick={() => navigate(s.to)}
                    className={[
                      "flex w-full items-center gap-3 px-4 py-3 text-left",
                      i === active
                        ? "bg-gray-50 dark:bg-gray-700/40"
                        : "bg-white dark:bg-gray-800",
                    ].join(" ")}
                  >
                    <s.icon className="h-5 w-5 text-gray-500 dark:text-gray-300" />
                    <div className="flex-1 min-w-0">
                      <div className="truncate font-medium text-gray-900 dark:text-white">
                        {s.label}
                      </div>
                      <div className="truncate text-xs text-gray-500 dark:text-gray-300">
                        {s.desc}
                      </div>
                    </div>
                    <span className="text-xs text-rose-500">Go</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </motion.div>

        {/* Trending Insights */}
        <section className="mt-14">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
            <FireIcon className="h-5 w-5 text-rose-500" />
            Trending Insights
          </div>

          {loading ? (
            <GridSkeleton />
          ) : error ? (
            <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:ring-rose-900">
              {error}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((it) => (
                <CveCard
                  key={it.id}
                  cve={it}
                  onOpen={(id) =>
                    navigate(`/cves/search?q=${encodeURIComponent(id)}`)
                  }
                />
              ))}

              {/* Add Shortcut tile (optional quick action) */}
              <AddShortcut onClick={() => navigate("/cves/search")} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

function AddShortcut({ onClick }) {
  return (
    <button
      onClick={onClick}
      className="group flex h-full min-h-[120px] w-full items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-white text-gray-600 shadow-sm transition hover:border-gray-300 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:border-gray-600 dark:hover:bg-gray-750"
    >
      <div className="flex items-center gap-2">
        <PlusIcon className="h-6 w-6" />
        <span className="font-medium">Add shortcut</span>
      </div>
    </button>
  );
}

function CveCard({ cve, onOpen }) {
  const sev = (cve.severity || "UNKNOWN").toUpperCase();
  const sevStyle = useMemo(() => severityStyle(sev), [sev]);

  return (
    <motion.button
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      onClick={() => onOpen?.(cve.id)}
      className="flex w-full flex-col rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-gray-200 transition hover:shadow-md dark:bg-gray-800 dark:ring-gray-700"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {cve.vendor || cve.source || "CVE"}
          </div>
          <h3 className="mt-1 line-clamp-1 font-semibold text-gray-900 dark:text-white">
            {cve.id}
          </h3>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${sevStyle.badge}`}
          title={`Severity: ${sev}${cve.score ? ` (${cve.score})` : ""}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${sevStyle.dot}`} />
          {sev}
        </span>
      </div>

      <p className="mt-3 line-clamp-2 text-sm text-gray-700 dark:text-gray-300">
        {cve.title ||
          cve.summary ||
          cve.description ||
          "No description available."}
      </p>

      <div className="mt-4 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
        <span>Published: {formatDate(cve.published)}</span>
        {cve.score != null && (
          <span className="font-semibold">CVSS {cve.score}</span>
        )}
      </div>
    </motion.button>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <div
          key={i}
          className="h-[140px] animate-pulse rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-200 dark:bg-gray-800 dark:ring-gray-700"
        >
          <div className="flex items-center justify-between">
            <div className="h-3 w-24 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-6 w-16 rounded-full bg-gray-200 dark:bg-gray-700" />
          </div>
          <div className="mt-4 h-4 w-3/5 rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-2 h-4 w-4/5 rounded bg-gray-200 dark:bg-gray-700" />
          <div className="mt-6 flex justify-between">
            <div className="h-3 w-28 rounded bg-gray-200 dark:bg-gray-700" />
            <div className="h-3 w-10 rounded bg-gray-200 dark:bg-gray-700" />
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function normalizeCve(raw) {
  if (!raw) return null;
  const id = raw.cve_id || raw.cveId || raw.id || raw.CVE_ID || raw.cve || null;
  const severity = (
    raw.severity ||
    raw.cvss_severity ||
    raw.cvss?.severity ||
    raw.cvss?.baseSeverity ||
    raw.baseSeverity ||
    ""
  ).toString();
  const score =
    raw.cvss_score ??
    raw.cvss?.score ??
    raw.cvss?.baseScore ??
    raw.baseScore ??
    raw.score ??
    null;
  const published =
    raw.published ||
    raw.published_at ||
    raw.date ||
    raw.datePublished ||
    raw.created_at ||
    null;
  const title = raw.title || raw.summary || raw.short_description || null;
  const description = raw.description || raw.details || raw.desc || null;
  const vendor = raw.vendor || raw.source || raw.org || null;

  return {
    id,
    severity,
    score,
    published,
    title,
    description,
    summary: title,
    vendor,
  };
}

function severityStyle(sev) {
  switch (sev) {
    case "CRITICAL":
      return {
        badge:
          "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
        dot: "bg-rose-600",
      };
    case "HIGH":
      return {
        badge:
          "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300",
        dot: "bg-orange-500",
      };
    case "MEDIUM":
      return {
        badge:
          "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
        dot: "bg-amber-500",
      };
    case "LOW":
      return {
        badge:
          "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
        dot: "bg-emerald-500",
      };
    default:
      return {
        badge:
          "bg-gray-100 text-gray-700 dark:bg-gray-700/40 dark:text-gray-300",
        dot: "bg-gray-400",
      };
  }
}

function formatDate(x) {
  if (!x) return "—";
  try {
    const d = new Date(x);
    if (Number.isNaN(d.getTime())) return String(x);
    return d.toLocaleDateString();
  } catch {
    return String(x);
  }
}

// ---------------- Query Classification + Suggestions ------------------------
function buildSuggestions(raw) {
  if (!raw) return [];
  const q = raw.trim();

  // Detection helpers (no regex to keep it tool-safe)
  const isDigits = (s) => s && [...s].every((c) => c >= "0" && c <= "9");
  const isHexLen = (s, n) =>
    s.length === n && [...s].every((c) => "0123456789abcdefABCDEF".includes(c));

  const isCVE = (() => {
    const u = q.toUpperCase();
    if (!u.startsWith("CVE-")) return false;
    const parts = u.split("-");
    if (parts.length !== 3) return false;
    return (
      parts[1].length === 4 &&
      isDigits(parts[1]) &&
      parts[2].length >= 4 &&
      isDigits(parts[2])
    );
  })();

  const isIPv4 = (() => {
    const parts = q.split(".");
    if (parts.length !== 4) return false;
    return parts.every(
      (p) => p !== "" && isDigits(p) && Number(p) >= 0 && Number(p) <= 255
    );
  })();

  const isIPv6 = (() => {
    if (!q.includes(":")) return false;
    const parts = q.split(":");
    if (parts.length < 2 || parts.length > 8) return false;
    // allow empty parts for :: shorthand
    return parts.every(
      (p) =>
        p === "" ||
        (p.length <= 4 &&
          [...p].every((c) => "0123456789abcdefABCDEF".includes(c)))
    );
  })();

  const isURL = (() => {
    try {
      const u = new URL(q);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  })();

  const extractHostname = (val) => {
    try {
      const u = new URL(val);
      return u.hostname || val;
    } catch {
      return val;
    }
  };

  const isDomain = (() => {
    const s = isURL ? extractHostname(q) : q;
    if (!s.includes(".")) return false;
    const labels = s.split(".");
    if (labels.some((l) => l.length === 0 || l.length > 63)) return false;
    if (labels.some((l) => l.startsWith("-") || l.endsWith("-"))) return false;
    const allowed =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-";
    if (labels.some((l) => ![...l].every((c) => allowed.includes(c))))
      return false;
    const tld = labels[labels.length - 1];
    return tld.length >= 2 && [...tld].every((c) => /[A-Za-z]/.test(c));
  })();

  const isEmail = (() => {
    const at = q.indexOf("@");
    if (at <= 0 || at === q.length - 1) return false;
    const local = q.slice(0, at);
    const dom = q.slice(at + 1);
    return local.length > 0 && isDomainString(dom);
  })();

  function isDomainString(s) {
    if (!s.includes(".")) return false;
    const labels = s.split(".");
    if (labels.some((l) => l.length === 0 || l.length > 63)) return false;
    if (labels.some((l) => l.startsWith("-") || l.endsWith("-"))) return false;
    const allowed =
      "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-";
    if (labels.some((l) => ![...l].every((c) => allowed.includes(c))))
      return false;
    const tld = labels[labels.length - 1];
    return tld.length >= 2 && [...tld].every((c) => /[A-Za-z]/.test(c));
  }

  const isHash = isHexLen(q, 32) || isHexLen(q, 40) || isHexLen(q, 64);

  // Extract host from URL for better routing
  const host = isURL ? extractHostname(q) : q;

  // Suggestion factory
  const S = [];
  const push = (to, label, desc, icon) => S.push({ to, label, desc, icon });

  if (isCVE) {
    push(
      `/cves/search?q=${encodeURIComponent(q)}&auto=1`,
      q.toUpperCase(),
      "Open CVE details & references",
      LinkIcon
    );
    return S;
  }

  if (isIPv4 || isIPv6 || isDomain || isURL || isHash) {
    push(
      `/reputation?q=${encodeURIComponent(host)}&auto=1`,
      `Reputation: ${host}`,
      "IP/Domain/URL/Hash investigation",
      ShieldCheckIcon
    );
    if (isDomain || isURL) {
      const dom = isURL ? host : q;
      push(
        `/osint/leaks?q=${encodeURIComponent(dom)}&auto=1`,
        `OSINT Leaks: ${dom}`,
        "Search exposures, credentials, mentions",
        GlobeAltIcon
      );
    }
    return S;
  }

  if (isEmail) {
    push(
      `/osint/leaks?q=${encodeURIComponent(q)}&auto=1`,
      `OSINT Leaks: ${q}`,
      "Breaches & public exposures lookup",
      EnvelopeIcon
    );
    return S;
  }

  // Default → treat as keywords
  push(
    `/cves/search?q=${encodeURIComponent(q)}`,
    `Search CVEs for "${q}"`,
    "Advisories, CVSS, affected products",
    MagnifyingGlassIcon
  );
  return S;
}
