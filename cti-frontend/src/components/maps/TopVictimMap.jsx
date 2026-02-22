// src/components/maps/TopVictimMap.jsx
import React, { useMemo, useState } from "react";
import {
  ComposableMap,
  Geographies,
  Geography,
  ZoomableGroup,
} from "react-simple-maps";

// ====== Konfigurasi warna (teal / pink / gold) ======
const COLORS = {
  bg: "#F8FAFC", // panel bg light
  stroke: "#E2E8F0",
  base: "#E6F7FA",
  mid: "#22D3EE", // teal
  high: "#EC4899", // pink
  text: "#0F172A",
  pillBg: "#F1F5F9",
  pillBorder: "#E2E8F0",
  pillText: "#0F172A",
};

const WORLD_GEO_URL = "/data/world-110m.json";

// ISO2 -> 🇫🇷 emoji
function iso2ToFlag(code) {
  if (!code || code.length !== 2) return "🏳️";
  const A = 127397;
  const up = code.toUpperCase();
  return String.fromCodePoint(up.charCodeAt(0) + A, up.charCodeAt(1) + A);
}

// format 785900 -> "785.9K"
const nfCompact = new Intl.NumberFormat("en", { notation: "compact" });
const fmt = (n) => nfCompact.format(n || 0);

// Ambil ISO2 dari feature (kompatibel beberapa varian properti)
function getISO2(geo) {
  const p = geo?.properties || {};
  return (
    p.ISO_A2 ||
    p.iso_a2 ||
    p.ISO2 ||
    p.ISO_A2_EH || // world-atlas varian
    ""
  );
}

// Skala warna sederhana berbasis kuantil
function makeColorScale(max) {
  if (!max || max <= 1) {
    return (v) => (v ? COLORS.mid : COLORS.base);
  }
  const q1 = max * 0.15;
  const q2 = max * 0.35;
  const q3 = max * 0.6;
  return (v) => {
    if (!v) return COLORS.base;
    if (v < q1) return "#CFFAFE"; // teal 100
    if (v < q2) return "#A5F3FC"; // teal 200
    if (v < q3) return "#67E8F9"; // teal 300
    return COLORS.mid; // teal 400 (peak)
  };
}

/**
 * props:
 *  - countryCounts: Array<{ code: 'US', count: number }>
 *  - title?: string
 */
export default function TopVictimMap({
  countryCounts = [],
  title = "Top Victim Countries",
}) {
  // buat lookup cepat
  const { byISO2, topList, maxCount } = useMemo(() => {
    const m = new Map();
    for (const { code, count } of countryCounts) {
      const k = String(code || "").toUpperCase();
      if (!k || k === "UNKNOWN" || k === "-") continue;
      m.set(k, (m.get(k) || 0) + (count || 0));
    }
    const arr = Array.from(m.entries())
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count);
    const max = arr.length ? arr[0].count : 0;
    return { byISO2: m, topList: arr.slice(0, 10), maxCount: max };
  }, [countryCounts]);

  const colorOf = useMemo(() => makeColorScale(maxCount), [maxCount]);

  // zoom & center
  const [zoom, setZoom] = useState(1.05);
  const handleZoomIn = () => setZoom((z) => Math.min(6, z * 1.25));
  const handleZoomOut = () => setZoom((z) => Math.max(0.9, z / 1.25));

  return (
    <div className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-sm overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-50">
          {title}
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleZoomIn}
            className="h-7 w-7 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            className="h-7 w-7 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
            title="Zoom out"
          >
            −
          </button>
        </div>
      </div>

      {/* Body: grid => map (left) + list (right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 lg:gap-4 items-stretch">
        {/* Map area */}
        <div className="lg:col-span-8 p-2">
          <div className="w-full h-[320px] md:h-[360px] lg:h-[380px] rounded-xl overflow-hidden ring-1 ring-inset ring-gray-200 dark:ring-gray-700">
            <ComposableMap
              projectionConfig={{ scale: 145 }}
              style={{ width: "100%", height: "100%", background: COLORS.bg }}
            >
              <ZoomableGroup center={[0, 20]} zoom={zoom}>
                <Geographies geography={WORLD_GEO_URL}>
                  {({ geographies }) =>
                    geographies.map((geo) => {
                      const iso2 = getISO2(geo);
                      const val = byISO2.get(iso2) || 0;
                      return (
                        <Geography
                          key={geo.rsmKey}
                          geography={geo}
                          fill={colorOf(val)}
                          stroke={COLORS.stroke}
                          strokeWidth={0.5}
                          style={{
                            default: { outline: "none" },
                            hover: {
                              outline: "none",
                              filter: "brightness(0.95)",
                            },
                            pressed: { outline: "none" },
                          }}
                        />
                      );
                    })
                  }
                </Geographies>
              </ZoomableGroup>
            </ComposableMap>
          </div>
        </div>

        {/* Right list (two columns responsive) */}
        <div className="lg:col-span-4 px-4 pb-4 lg:pl-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 lg:gap-3 content-start max-h-[380px] overflow-y-auto pr-1">
            {topList.map((it, idx) => (
              <div
                key={it.code}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border"
                style={{
                  background: COLORS.pillBg,
                  borderColor: COLORS.pillBorder,
                }}
                title={`${it.code} • ${it.count} victims`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-base leading-none">
                    {iso2ToFlag(it.code)}
                  </span>
                  <span className="text-xs font-medium text-gray-800 dark:text-gray-100 truncate">
                    {it.code}
                  </span>
                </div>
                <span
                  className={`text-xs font-semibold tabular-nums ${
                    idx === 0
                      ? "text-cyan-600"
                      : idx === 1
                      ? "text-pink-600"
                      : idx === 2
                      ? "text-amber-600"
                      : "text-slate-700 dark:text-slate-200"
                  }`}
                >
                  {fmt(it.count)}
                </span>
              </div>
            ))}
            {topList.length === 0 && (
              <div className="text-xs text-gray-500 col-span-full">
                No country data in current filter.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
