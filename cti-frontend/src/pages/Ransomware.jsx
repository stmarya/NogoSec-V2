// src/pages/Ransomware.jsx — FULL FINAL VERSION (FIXED)
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { useSearchParams } from "react-router-dom";
import { request } from "../services/api";

// Recharts
import {
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip as RTooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from "recharts";

// Map
import {
  ComposableMap,
  Geographies,
  Geography,
  ZoomableGroup,
} from "react-simple-maps";

// ==== UI Const ====
const CARD_CLASS =
  "rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden";
const SECTION_PAD = "p-4 sm:p-5";
const TABLE_PAGE_SIZE = 20;
const ANALYTICS_LIMIT = 200;

// TopoJSON di public/geo/world-countries.json
const GEO_URL = "/geo/world-countries.json";

// ==== Utils ====

const COLORS = {
  teal: "#06b6d4",
  tealLight: "#a5f3fc",
  pink: "#ec4899",
  gold: "#f59e0b",
};

const PIE_COLORS = [
  "#06b6d4",
  "#ec4899",
  "#f59e0b",
  "#22c55e",
  "#a855f7",
  "#0ea5e9",
  "#84cc16",
  "#ef4444",
  "#14b8a6",
  "#eab308",
];

function formatDateTime(value) {
  if (!value) return "-";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleString();
  } catch {
    return value;
  }
}
function formatDate(value) {
  if (!value) return "-";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleDateString();
  } catch {
    return value;
  }
}
function toDateOnly(iso) {
  if (!iso) return null;
  const s = String(iso);
  const t = s.indexOf("T");
  return t > 0 ? s.slice(0, t) : s.slice(0, 10);
}
function downloadText(filename, text) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
function toCSV(rows, headers) {
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
    return s;
  };
  const headLine = headers.map((h) => esc(h.label)).join(",");
  const body = rows
    .map((r) => headers.map((h) => esc(r[h.key])).join(","))
    .join("\n");
  return headLine + "\n" + body;
}
const compactNum = (n) =>
  typeof n === "number"
    ? Intl.NumberFormat(undefined, { notation: "compact" }).format(n)
    : (n ?? "-");

/** Fallback konversi kode negara agar tooltip selalu punya ISO2 */
const ISO3_TO_2 = {
  USA: "US",
  BRA: "BR",
  CAN: "CA",
  SWE: "SE",
  CHE: "CH",
  IND: "IN",
  MEX: "MX",
  PHL: "PH",
  PAK: "PK",
  TUR: "TR",
  EGY: "EG",
  IDN: "ID",
  ARG: "AR",
  GBR: "GB",
  FRA: "FR",
  DEU: "DE",
  ESP: "ES",
  ITA: "IT",
  AUS: "AU",
  ZAF: "ZA",
  RUS: "RU",
  CHN: "CN",
  JPN: "JP",
  KOR: "KR",
};
const NAME_TO_2 = {
  "United States of America": "US",
  "United States": "US",
  Brazil: "BR",
  Canada: "CA",
  Sweden: "SE",
  Switzerland: "CH",
  India: "IN",
  Mexico: "MX",
  Philippines: "PH",
  Pakistan: "PK",
  Turkey: "TR",
  Egypt: "EG",
  Indonesia: "ID",
  Argentina: "AR",
  Germany: "DE",
  Spain: "ES",
  Italy: "IT",
  Australia: "AU",
  Japan: "JP",
  "South Korea": "KR",
  "United Kingdom": "GB",
  Russia: "RU",
  China: "CN",
};

// ======================================
// Flag pill (panel kanan) — ukuran stabil
// ======================================
function FlagPill({ iso2, count, active, onClick, onDoubleClick }) {
  const code = String(iso2 || "").toUpperCase();
  const src = `https://flagcdn.com/24x18/${code.toLowerCase()}.png`;
  return (
    <button
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      className={`w-full flex items-center justify-between rounded-xl border px-2.5 py-1.5 text-xs transition select-none
        ${
          active
            ? "border-pink-400 bg-pink-50 text-pink-700 dark:bg-pink-500/10 dark:border-pink-600"
            : "border-gray-200 bg-gray-50 text-gray-700 hover:bg-white dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700 hover:dark:bg-gray-800/60"
        }`}
      style={{ minHeight: 34 }}
    >
      <span className="flex items-center gap-1.5 min-w-0">
        <img
          src={src}
          alt={code}
          className="w-3.5 h-3 rounded-sm border border-gray-200 object-cover"
          onError={(e) => {
            e.currentTarget.style.visibility = "hidden";
          }}
        />
        <span className="font-medium">{code || "??"}</span>
      </span>
      <span className="font-semibold tabular-nums">{compactNum(count)}</span>
    </button>
  );
}

// ======================================
// World Map interaktif
// ======================================
function VictimWorldMap({
  countsMap,
  topCountriesPanel,
  selectedCountries,
  onToggleCountry,
  onForceUnselect,
}) {
  const SCALE = [
    "#E8F1FE",
    "#D5E6FD",
    "#BBD6FB",
    "#93C5FD",
    "#60A5FA",
    "#3B82F6",
  ];
  const STROKE = "#CBD5E1";
  const SELECTED = "#ec4899";

  const allValues = useMemo(
    () => Array.from(countsMap.values()).filter(Boolean),
    [countsMap],
  );
  const max = useMemo(
    () => (allValues.length ? Math.max(...allValues) : 1),
    [allValues],
  );

  const getFill = (count, iso2) => {
    if (selectedCountries?.has(iso2)) return SELECTED;
    if (!count) return "#F3F4F6";
    const idx = Math.min(
      SCALE.length - 1,
      Math.floor((count / max) * (SCALE.length - 1)),
    );
    return SCALE[idx];
  };

  const [tip, setTip] = useState(null);
  const [zoom, setZoom] = useState(1);
  const zoomIn = () => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(1)));
  const zoomOut = () => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)));

  const extractISO2 = (geo) => {
    const p = geo.properties || {};
    const iso2 = (p.iso_a2 || p.ISO_A2 || p.wb_a2 || "")
      .toString()
      .toUpperCase();
    if (iso2 && iso2 !== "-99") return iso2;

    const iso3 = (p.iso_a3 || p.ISO_A3 || p.ADM0_A3 || "")
      .toString()
      .toUpperCase();
    if (iso3 && ISO3_TO_2[iso3]) return ISO3_TO_2[iso3];

    const name = (p.name || p.NAME || p.ADMIN || "").toString();
    if (name && NAME_TO_2[name]) return NAME_TO_2[name];

    return "";
  };

  const countryName = (geo) =>
    geo.properties?.name ||
    geo.properties?.NAME ||
    geo.properties?.ADMIN ||
    "Unknown";

  return (
    <div className={`${CARD_CLASS}`}>
      <div className={`${SECTION_PAD} pb-3 flex items-center justify-between`}>
        <div className="text-sm font-semibold">Top Stealer Countries</div>
        <div className="flex gap-2">
          <button
            onClick={zoomIn}
            className="h-7 w-7 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-800"
            title="Zoom in"
          >
            +
          </button>
          <button
            onClick={zoomOut}
            className="h-7 w-7 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-800"
            title="Zoom out"
          >
            −
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 px-3 pb-4">
        {/* Map */}
        <div className="xl:col-span-2 relative rounded-xl border border-gray-100 dark:border-gray-800 overflow-hidden h-[300px] sm:h-[340px]">
          <ComposableMap
            projection="geoNaturalEarth1"
            projectionConfig={{ scale: 160, center: [0, 20] }}
            style={{ width: "100%", height: "100%" }}
          >
            <ZoomableGroup zoom={zoom}>
              <Geographies geography={GEO_URL}>
                {({ geographies }) =>
                  geographies.map((geo) => {
                    const iso2 = extractISO2(geo);
                    const name = countryName(geo);
                    const count = iso2 ? countsMap.get(iso2) || 0 : 0;
                    return (
                      <Geography
                        key={geo.rsmKey}
                        geography={geo}
                        onMouseEnter={(e) =>
                          setTip({
                            x: e.clientX + 12,
                            y: e.clientY + 12,
                            name,
                            iso2,
                            count,
                          })
                        }
                        onMouseMove={(e) =>
                          setTip((t) =>
                            t
                              ? { ...t, x: e.clientX + 12, y: e.clientY + 12 }
                              : t,
                          )
                        }
                        onMouseLeave={() => setTip(null)}
                        onClick={() => iso2 && onToggleCountry?.(iso2)}
                        onDoubleClick={() => iso2 && onForceUnselect?.(iso2)}
                        style={{
                          default: {
                            fill: getFill(count, iso2),
                            outline: "none",
                            stroke: STROKE,
                            strokeWidth: 0.5,
                          },
                          hover: {
                            fill: selectedCountries?.has(iso2)
                              ? SELECTED
                              : "#93C5FD",
                            outline: "none",
                            stroke: "#60A5FA",
                            strokeWidth: 0.7,
                          },
                          pressed: { fill: SELECTED, outline: "none" },
                        }}
                      />
                    );
                  })
                }
              </Geographies>
            </ZoomableGroup>
          </ComposableMap>

          {tip && (
            <div
              className="pointer-events-none fixed z-50 rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-2.5 py-1.5 text-xs shadow"
              style={{ left: tip.x, top: tip.y }}
            >
              <div className="font-medium">
                {tip.name}{" "}
                <span className="opacity-60">({tip.iso2 || "-"})</span>
              </div>
              <div className="text-[11px] text-gray-500">
                Victims:{" "}
                <span className="font-semibold text-sky-600">
                  {compactNum(tip.count)}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Right list */}
        <div className="grid grid-cols-3 auto-rows-min place-content-start gap-2 overflow-hidden">
          {topCountriesPanel.slice(0, 20).map((c) => {
            const code = String(c.name || "").toUpperCase();
            const active = selectedCountries?.has(code);
            return (
              <FlagPill
                key={code}
                iso2={code}
                count={c.count}
                active={active}
                onClick={() => onToggleCountry?.(code)}
                onDoubleClick={() => onForceUnselect?.(code)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ======================================
// Halaman utama
// ======================================
export default function Ransomware() {
  const [searchParams] = useSearchParams();
  const start = searchParams.get("start") || "";
  const end = searchParams.get("end") || "";

  // KPI
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState(null);

  // Filters
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [countryText, setCountryText] = useState("");
  const [activity, setActivity] = useState("");

  // Multi-select negara via panel / map
  const [selectedCountries, setSelectedCountries] = useState(() => new Set());

  // Table
  const [victims, setVictims] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [victimsLoading, setVictimsLoading] = useState(false);
  const [victimsError, setVictimsError] = useState(null);
  const totalPages = useMemo(
    () => (total > 0 ? Math.ceil(total / TABLE_PAGE_SIZE) : 1),
    [total],
  );

  // Analytics batch (mengikuti filter aktif SEPENUHNYA)
  const [batch, setBatch] = useState([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState(null);

  // Analytics batch untuk PANEL/MAP (abaikan filter negara)
  const [batchPanel, setBatchPanel] = useState([]);
  const [batchPanelLoading, setBatchPanelLoading] = useState(false);

  // Helpers: negara efektif untuk query
  const countriesParam = useMemo(() => {
    if (selectedCountries.size > 0)
      return Array.from(selectedCountries).join(",");
    return (countryText || "").toUpperCase();
  }, [selectedCountries, countryText]);

  const toggleCountry = useCallback((iso2) => {
    setSelectedCountries((prev) => {
      const next = new Set(prev);
      const code = String(iso2 || "").toUpperCase();
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }, []);

  const forceUnselect = useCallback((iso2) => {
    setSelectedCountries((prev) => {
      const next = new Set(prev);
      next.delete(String(iso2 || "").toUpperCase());
      return next;
    });
  }, []);

  // ========= Filter signature: untuk cegah double-fetch =========
  const filterKey = useMemo(() => {
    return [
      q || "",
      group || "",
      countriesParam || "",
      activity || "",
      start || "",
      end || "",
    ].join("||");
  }, [q, group, countriesParam, activity, start, end]);

  const prevFilterKeyRef = useRef(filterKey);

  // Stats
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setStatsLoading(true);
      setStatsError(null);
      try {
        const data = await request("/api/ransomware/stats/latest", {
          signal: controller.signal,
          expectJson: true,
        });
        setStats(data || null);
      } catch (err) {
        if (err?.name !== "AbortError") {
          setStatsError(
            err instanceof Error ? err.message : "Failed to load stats.",
          );
          console.error(err);
        }
      } finally {
        setStatsLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  // Victims (paginated) — FIX: jika filter berubah & page bukan 1 → reset dulu, skip fetch
  useEffect(() => {
    const controller = new AbortController();

    const prevKey = prevFilterKeyRef.current;
    const keyChanged = prevKey !== filterKey;

    if (keyChanged && page !== 1) {
      prevFilterKeyRef.current = filterKey;
      setPage(1);
      return () => controller.abort();
    }
    if (keyChanged) {
      prevFilterKeyRef.current = filterKey;
    }

    (async () => {
      setVictimsLoading(true);
      setVictimsError(null);
      try {
        const offset = (page - 1) * TABLE_PAGE_SIZE;

        const params = {
          limit: TABLE_PAGE_SIZE,
          offset,
          ...(q ? { search: q } : {}),
          ...(group ? { group } : {}),
          ...(countriesParam ? { country: countriesParam } : {}),
          ...(activity ? { activity } : {}),
          ...(start ? { discovered_from: start } : {}),
          ...(end ? { discovered_to: end } : {}),
        };

        const data = await request("/api/ransomware/victims", {
          params,
          signal: controller.signal,
          expectJson: true,
        });

        setVictims(Array.isArray(data?.items) ? data.items : []);
        setTotal(typeof data?.total === "number" ? data.total : 0);
      } catch (err) {
        if (err?.name !== "AbortError") {
          setVictimsError(
            err instanceof Error ? err.message : "Failed to load victims.",
          );
          console.error(err);
        }
      } finally {
        setVictimsLoading(false);
      }
    })();

    return () => controller.abort();
  }, [filterKey, page]);

  // Analytics batch (mengikuti SEMUA filter)
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      setBatchLoading(true);
      setBatchError(null);
      try {
        const params = {
          limit: ANALYTICS_LIMIT,
          offset: 0,
          ...(q ? { search: q } : {}),
          ...(group ? { group } : {}),
          ...(countriesParam ? { country: countriesParam } : {}),
          ...(activity ? { activity } : {}),
          ...(start ? { discovered_from: start } : {}),
          ...(end ? { discovered_to: end } : {}),
        };

        const data = await request("/api/ransomware/victims", {
          params,
          signal: controller.signal,
          expectJson: true,
        });
        setBatch(Array.isArray(data?.items) ? data.items : []);
      } catch (err) {
        if (err?.name !== "AbortError") {
          setBatchError(
            err instanceof Error
              ? err.message
              : "Failed to load analytics data.",
          );
          console.error(err);
        }
      } finally {
        setBatchLoading(false);
      }
    })();
    return () => controller.abort();
  }, [filterKey]);

  // Analytics batch PANEL (abaikan filter negara)
  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    (async () => {
      if (alive) setBatchPanelLoading(true);
      try {
        const params = {
          limit: ANALYTICS_LIMIT,
          offset: 0,
          ...(q ? { search: q } : {}),
          ...(group ? { group } : {}),
          ...(activity ? { activity } : {}),
          ...(start ? { discovered_from: start } : {}),
          ...(end ? { discovered_to: end } : {}),
        };

        const data = await request("/api/ransomware/victims", {
          params,
          signal: controller.signal,
          expectJson: true,
        });
        if (alive) {
          setBatchPanel(Array.isArray(data?.items) ? data.items : []);
        }
      } catch (err) {
        if (err?.name !== "AbortError" && !controller.signal.aborted && alive) {
          if (process.env.NODE_ENV !== "production") {
            console.debug("[Ransomware] analytics panel load error:", err);
          }
        }
      } finally {
        if (alive) setBatchPanelLoading(false);
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [q, group, activity, start, end]);

  // Derive analytics (mengikuti filter aktif)
  const { trendDaily, topGroups, topCountriesFiltered, activityPie } =
    useMemo(() => {
      const byDate = new Map();
      const byGroup = new Map();
      const byCountry = new Map();
      const byActivity = new Map();

      for (const v of batch) {
        const d = toDateOnly(v.discovered_at);
        if (d) byDate.set(d, (byDate.get(d) || 0) + 1);

        const g = (v.group_name || "Unknown").trim();
        byGroup.set(g, (byGroup.get(g) || 0) + 1);

        const c = (v.country || "Unknown").trim().toUpperCase();
        byCountry.set(c, (byCountry.get(c) || 0) + 1);

        const a = (v.activity || "Unknown").trim();
        byActivity.set(a, (byActivity.get(a) || 0) + 1);
      }

      const trendDaily = Array.from(byDate.entries())
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
        .map(([date, count]) => ({ date, count }));

      const topGroups = Array.from(byGroup.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([name, count]) => ({ name, count }));

      const topCountriesFiltered = Array.from(byCountry.entries())
        .filter(([name]) => name && name !== "UNKNOWN" && name !== "-")
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .map(([name, count]) => ({ name, count }));

      const pie = Array.from(byActivity.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([name, value]) => ({ name, value }));

      return { trendDaily, topGroups, topCountriesFiltered, activityPie: pie };
    }, [batch]);

  // FIX: jangan pakai useMemo di JSX
  const topGroups10 = useMemo(() => topGroups.slice(0, 10), [topGroups]);
  const topCountries10 = useMemo(
    () => topCountriesFiltered.slice(0, 10),
    [topCountriesFiltered],
  );

  // Derive untuk PANEL/MAP (tanpa filter negara)
  const { topCountriesPanel, countryCountsPanel } = useMemo(() => {
    const byCountry = new Map();
    for (const v of batchPanel) {
      const c = (v.country || "Unknown").trim().toUpperCase();
      byCountry.set(c, (byCountry.get(c) || 0) + 1);
    }

    const panel = Array.from(byCountry.entries())
      .filter(([name]) => name && name !== "UNKNOWN" && name !== "-")
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20)
      .map(([name, count]) => ({ name, count }));

    const countsMap = new Map();
    for (const [code, val] of byCountry.entries()) {
      if (!code || code === "UNKNOWN" || code === "-") continue;
      if (code.length !== 2) continue; // asumsi ISO2 dari backend
      countsMap.set(code, val);
    }
    return { topCountriesPanel: panel, countryCountsPanel: countsMap };
  }, [batchPanel]);

  // CSV
  const handleExportCSV = () => {
    const headers = [
      { key: "discovered_at", label: "Discovered At" },
      { key: "group_name", label: "Group" },
      { key: "victim_name", label: "Victim" },
      { key: "country", label: "Country" },
      { key: "activity", label: "Activity" },
      { key: "website", label: "Website" },
      { key: "post_url", label: "Leak URL" },
      { key: "screenshot_url", label: "Screenshot URL" },
    ];
    const rows = batch.map((v) => ({
      discovered_at: v.discovered_at,
      group_name: v.group_name || "",
      victim_name: v.victim_name || v.victim_id || "",
      country: v.country || "",
      activity: v.activity || "",
      website: v.website || "",
      post_url: v.post_url || "",
      screenshot_url: v.screenshot_url || "",
    }));
    downloadText(
      `ransomware_${start || "all"}_${end || "all"}.csv`,
      toCSV(rows, headers),
    );
  };

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-gray-900 dark:text-gray-50">
          Ransomware Monitor
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Live intelligence from{" "}
          <span className="font-semibold">Ransomware.live</span> synced into
          your CTI platform.
        </p>
        {(start || end) && (
          <p className="text-xs text-gray-500 dark:text-gray-500">
            Date filter from URL:{" "}
            <span className="font-mono">
              {start || "…"} → {end || "…"}
            </span>
          </p>
        )}
        {statsError && (
          <div className="text-xs text-red-500">Stats error: {statsError}</div>
        )}
      </div>

      {/* KPI */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-[11px] uppercase tracking-wide text-gray-500 mb-1">
            Total victims
          </div>
          <div className="text-2xl font-semibold text-gray-900 dark:text-gray-50">
            {statsLoading ? "…" : (stats?.victims_total ?? "-")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            Last update:{" "}
            {stats?.last_update ? formatDateTime(stats.last_update) : "-"}
          </div>
          <div className="mt-3 h-10 w-full overflow-hidden">
            <svg
              className="h-full w-full"
              viewBox="0 0 100 20"
              preserveAspectRatio="none"
            >
              <path
                d="M0,15 C15,12 25,17 40,10 C55,6 70,8 100,14"
                fill="none"
                stroke={COLORS.teal}
                strokeWidth="2"
                opacity="0.9"
              />
            </svg>
          </div>
        </div>

        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-[11px] uppercase tracking-wide text-gray-500 mb-1">
            Ransomware groups
          </div>
          <div className="text-2xl font-semibold text-gray-900 dark:text-gray-50">
            {statsLoading ? "…" : (stats?.groups_total ?? "-")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            As of {stats?.as_of_date ? formatDate(stats.as_of_date) : "-"}
          </div>
          <div className="mt-3 h-10 w-full overflow-hidden">
            <svg
              className="h-full w-full"
              viewBox="0 0 100 20"
              preserveAspectRatio="none"
            >
              <path
                d="M0,14 C20,10 40,12 60,15 C80,16 90,12 100,14"
                fill="none"
                stroke={COLORS.pink}
                strokeWidth="2"
                opacity="0.9"
              />
            </svg>
          </div>
        </div>

        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-[11px] uppercase tracking-wide text-gray-500 mb-1">
            Press coverage
          </div>
          <div className="text-2xl font-semibold text-gray-900 dark:text-gray-50">
            {statsLoading ? "…" : (stats?.press_total ?? "-")}
          </div>
          <div className="text-xs text-gray-500 mt-1">
            Data source: ransomware.live
          </div>
          <div className="mt-3 h-10 w-full overflow-hidden">
            <svg
              className="h-full w-full"
              viewBox="0 0 100 20"
              preserveAspectRatio="none"
            >
              <path
                d="M0,13 C25,8 35,17 60,12 C80,10 85,16 100,12"
                fill="none"
                stroke={COLORS.gold}
                strokeWidth="2"
                opacity="0.9"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Filter bar */}
      <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs text-gray-500 mb-1">Search</label>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search victim, website, description…"
              className="w-full px-3 py-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Group</label>
            <input
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              placeholder="e.g. lockbit"
              className="w-full px-3 py-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Country</label>
            <input
              value={countryText}
              onChange={(e) => setCountryText(e.target.value.toUpperCase())}
              placeholder="ISO2 e.g. US (optional — panel bisa klik multi)"
              className="w-full px-3 py-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Activity</label>
            <input
              value={activity}
              onChange={(e) => setActivity(e.target.value)}
              placeholder="e.g. Healthcare"
              className="w-full px-3 py-2 rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800"
            />
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between">
          <div className="text-xs text-gray-500">
            Showing analytics from first{" "}
            {Math.min(batch.length, ANALYTICS_LIMIT)} items (filtered).
          </div>
          <button
            onClick={handleExportCSV}
            className="text-xs px-3 py-2 rounded bg-cyan-600 text-white hover:bg-cyan-700"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-sm font-semibold mb-2">Daily victims</div>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trendDaily}
                margin={{ top: 8, right: 16, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} width={28} />
                <RTooltip />
                <Line
                  type="monotone"
                  dataKey="count"
                  stroke={COLORS.teal}
                  fill={COLORS.tealLight}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-sm font-semibold mb-2">Top 10 Groups</div>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topGroups10}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 70, bottom: 0 }}
                barSize={14}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" />
                <YAxis
                  dataKey="name"
                  type="category"
                  tick={{ fontSize: 11 }}
                  width={70}
                />
                <RTooltip />
                <Bar dataKey="count" fill={COLORS.teal} radius={[4, 4, 4, 4]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-sm font-semibold mb-2">Top 10 Countries</div>
          <div className="h-[220px] sm:h-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topCountries10}
                layout="vertical"
                margin={{ top: 8, right: 16, left: 70, bottom: 0 }}
                barSize={14}
              >
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" />
                <YAxis
                  dataKey="name"
                  type="category"
                  tick={{ fontSize: 11 }}
                  width={70}
                />
                <RTooltip />
                <Bar dataKey="count" fill={COLORS.pink} radius={[4, 4, 4, 4]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${CARD_CLASS} ${SECTION_PAD}`}>
          <div className="text-sm font-semibold mb-2">
            Activity / Sector (Top 10)
          </div>
          <div className="flex gap-3 h-[220px] sm:h-[240px]">
            <div className="flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activityPie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={1}
                  >
                    {activityPie.map((_, idx) => (
                      <Cell
                        key={idx}
                        fill={PIE_COLORS[idx % PIE_COLORS.length]}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-1/2 max-w-[280px] overflow-auto pr-1">
              <div className="space-y-1">
                {activityPie.map((d, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-xs">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: PIE_COLORS[idx % PIE_COLORS.length],
                      }}
                    />
                    <span className="truncate">{d.name}</span>
                    <span className="ml-auto font-medium">{d.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* World Map + Panel Countries */}
      <VictimWorldMap
        countsMap={countryCountsPanel}
        topCountriesPanel={topCountriesPanel}
        selectedCountries={selectedCountries}
        onToggleCountry={toggleCountry}
        onForceUnselect={forceUnselect}
      />

      {/* Tabel */}
      <div id="rw-table" className={`${CARD_CLASS}`}>
        <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
              Latest victims
            </h2>
            <p className="text-xs text-gray-500">
              Showing recent leaks from ransomware groups
              {start || end ? " within selected date range." : "."}
            </p>
          </div>
          {(victimsLoading || batchLoading || batchPanelLoading) && (
            <span className="text-xs text-gray-500">Loading…</span>
          )}
        </div>

        {victimsError && (
          <div className="px-4 py-3 text-sm text-red-500">{victimsError}</div>
        )}
        {batchError && (
          <div className="px-4 py-3 text-sm text-red-500">{batchError}</div>
        )}

        {!victimsLoading && victims.length === 0 && !victimsError && (
          <div className="px-4 py-6 text-sm text-gray-500">
            No victims found for this range.
          </div>
        )}

        {victims.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-800/70 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-4 py-2 text-left">Discovered</th>
                  <th className="px-4 py-2 text-left">Group</th>
                  <th className="px-4 py-2 text-left">Victim</th>
                  <th className="px-4 py-2 text-left">Country</th>
                  <th className="px-4 py-2 text-left">Sector / Activity</th>
                  <th className="px-4 py-2 text-left">Website</th>
                  <th className="px-4 py-2 text-left">Leak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                {victims.map((v) => (
                  <tr key={v.id}>
                    <td className="px-4 py-2 align-top text-xs text-gray-500">
                      {formatDateTime(v.discovered_at)}
                    </td>
                    <td className="px-4 py-2 align-top font-medium text-gray-900 dark:text-gray-50">
                      {v.group_name || "-"}
                    </td>
                    <td className="px-4 py-2 align-top">
                      <div className="font-medium text-gray-900 dark:text-gray-50">
                        {v.victim_name || v.victim_id || "-"}
                      </div>
                      {v.description && (
                        <div className="text-xs text-gray-500 line-clamp-2">
                          {v.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 align-top text-xs text-gray-600 dark:text-gray-300">
                      {v.country || "-"}
                    </td>
                    <td className="px-4 py-2 align-top text-xs text-gray-600 dark:text-gray-300">
                      {v.activity || "-"}
                    </td>
                    <td className="px-4 py-2 align-top text-xs">
                      {v.website ? (
                        <a
                          href={
                            v.website.startsWith("http")
                              ? v.website
                              : `https://${v.website}`
                          }
                          target="_blank"
                          rel="noreferrer"
                          className="text-cyan-600 hover:underline break-all"
                        >
                          {v.website}
                        </a>
                      ) : (
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-2 align-top text-xs">
                      <div className="flex flex-col gap-1">
                        {v.post_url && (
                          <a
                            href={v.post_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-cyan-600 hover:underline break-all"
                          >
                            Leak post
                          </a>
                        )}
                        {v.screenshot_url && (
                          <a
                            href={v.screenshot_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-cyan-600 hover:underline"
                          >
                            Screenshot
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {victims.length > 0 && (
          <div className="px-4 py-3 border-t border-gray-200 dark:border-gray-700 flex items-center justify-between text-xs text-gray-500">
            <div>
              Showing{" "}
              {total === 0
                ? "0"
                : `${(page - 1) * TABLE_PAGE_SIZE + 1}–${Math.min(
                    page * TABLE_PAGE_SIZE,
                    total,
                  )}`}{" "}
              of {total} victims
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="px-2 py-1 rounded border border-gray-300 dark:border-gray-600 disabled:opacity-40"
              >
                Prev
              </button>
              <span>
                Page {page} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage((p) => (p < totalPages ? p + 1 : p))}
                disabled={page >= totalPages}
                className="px-2 py-1 rounded border border-gray-300 dark:border-gray-600 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
