// ================================
// src/components/TimeRangeKit.jsx
// Global time range context + picker button (single-file)
// - Tailwind-only (no extra deps)
// - Works across all pages via <TimeRangeProvider>
// - URL sync (?start=YYYY-MM-DD&end=YYYY-MM-DD) optional
// - LocalStorage persistence (key: cti:globalTimeRange)
// - Presets: Today, Yesterday, Last 7/30, This/Last Month, YTD, Custom
// - Public API:
//     export { TimeRangeProvider, useTimeRange, TimeRangeButton }
// - Usage:
//     1) Wrap your app in <TimeRangeProvider>
//     2) Put <TimeRangeButton /> in your TopBar (or anywhere)
//     3) In any page, call const { start, end } = useTimeRange()
// =================================

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

// ---------- Utilities (no external deps) ----------
const STORAGE_KEY_DEFAULT = "cti:globalTimeRange";

const fmtDate = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const fmtMonth = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
});

function pad2(n) {
  return String(n).padStart(2, "0");
}
function toISODate(d) {
  // YYYY-MM-DD in local time
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function parseISODate(s) {
  if (!s) return null;
  const [y, m, d] = s.split("-").map((x) => parseInt(x, 10));
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
function clampRange(start, end) {
  if (start && end && start > end) {
    return { start: end, end: start };
  }
  return { start, end };
}

// date math helpers (local time)
function today() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d, n) {
  const t = new Date(d);
  t.setDate(t.getDate() + n);
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}
function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function endOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}
function startOfYear(d) {
  return new Date(d.getFullYear(), 0, 1);
}

function prettyRangeLabel(s, e) {
  if (!s || !e) return "Select dates";
  if (s.getTime() === e.getTime()) return fmtDate.format(s);
  // Same month/year → use short
  if (s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth()) {
    return `${new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
    }).format(s)} – ${fmtDate.format(e)}`;
  }
  return `${fmtDate.format(s)} – ${fmtDate.format(e)}`;
}

// ---------- Presets ----------
const PRESETS = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 Days" },
  { key: "last30", label: "Last 30 Days" },
  { key: "thisMonth", label: "This Month" },
  { key: "lastMonth", label: "Last Month" },
  { key: "ytd", label: "Year to Date" },
  { key: "custom", label: "Custom" },
];

function computePresetRange(key) {
  const t = today();
  switch (key) {
    case "today":
      return { start: t, end: t };
    case "yesterday": {
      const y = addDays(t, -1);
      return { start: y, end: y };
    }
    case "last7": {
      return { start: addDays(t, -6), end: t };
    }
    case "last30": {
      return { start: addDays(t, -29), end: t };
    }
    case "thisMonth": {
      return { start: startOfMonth(t), end: endOfMonth(t) };
    }
    case "lastMonth": {
      const firstThis = startOfMonth(t);
      const lastPrev = addDays(firstThis, -1);
      return { start: startOfMonth(lastPrev), end: lastPrev };
    }
    case "ytd": {
      return { start: startOfYear(t), end: t };
    }
    default:
      return { start: null, end: null };
  }
}

// ---------- Context ----------
const TimeRangeCtx = createContext(null);

export function TimeRangeProvider({
  children,
  storageKey = STORAGE_KEY_DEFAULT,
  initialPreset = "last7",
  syncToUrl = true,
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  // initialize from URL → storage → preset
  const urlStart = searchParams.get("start");
  const urlEnd = searchParams.get("end");

  const storage = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || "null");
    } catch {
      return null;
    }
  })();

  const presetInit = computePresetRange(initialPreset);
  const [start, setStart] = useState(
    urlStart
      ? parseISODate(urlStart)
      : storage?.start
      ? parseISODate(storage.start)
      : presetInit.start
  );
  const [end, setEnd] = useState(
    urlEnd
      ? parseISODate(urlEnd)
      : storage?.end
      ? parseISODate(storage.end)
      : presetInit.end
  );
  const [activePreset, setActivePreset] = useState(() => {
    if (urlStart || urlEnd) return "custom";
    if (storage?.preset) return storage.preset;
    return initialPreset;
  });

  const value = useMemo(
    () => ({
      start,
      end,
      activePreset,
      setRange: (s, e, preset = "custom") => {
        const clamped = clampRange(s, e);
        setStart(clamped.start);
        setEnd(clamped.end);
        setActivePreset(preset);
      },
      resetToPreset: (presetKey) => {
        const r = computePresetRange(presetKey);
        setStart(r.start);
        setEnd(r.end);
        setActivePreset(presetKey);
      },
    }),
    [start, end, activePreset]
  );

  // persist + URL sync + broadcast
  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({
          start: start ? toISODate(start) : null,
          end: end ? toISODate(end) : null,
          preset: activePreset,
        })
      );
    } catch {}

    if (syncToUrl) {
      const params = new URLSearchParams(location.search);
      if (start) params.set("start", toISODate(start));
      else params.delete("start");
      if (end) params.set("end", toISODate(end));
      else params.delete("end");
      // Don't rerender if same
      const newSearch = params.toString();
      const oldSearch = location.search.startsWith("?")
        ? location.search.slice(1)
        : location.search;
      if (newSearch !== oldSearch) {
        navigate(
          { pathname: location.pathname, search: newSearch },
          { replace: true }
        );
      }
    }

    // Custom browser event for listeners outside React
    const ev = new CustomEvent("globalTimeRangeChange", {
      detail: {
        start: start ? toISODate(start) : null,
        end: end ? toISODate(end) : null,
        preset: activePreset,
      },
    });
    window.dispatchEvent(ev);
  }, [start, end, activePreset, storageKey, syncToUrl, location.pathname]);

  return (
    <TimeRangeCtx.Provider value={value}>{children}</TimeRangeCtx.Provider>
  );
}

export function useTimeRange() {
  const ctx = useContext(TimeRangeCtx);
  if (!ctx)
    throw new Error("useTimeRange must be used within <TimeRangeProvider>");
  return ctx;
}

// ---------- Picker Button (Popover) ----------
export function TimeRangeButton({
  className = "",
  buttonVariant = "solid",
  labelPrefix = "Dates:",
}) {
  const { start, end, activePreset, setRange, resetToPreset } = useTimeRange();
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(start);
  const [draftEnd, setDraftEnd] = useState(end);
  const [draftPreset, setDraftPreset] = useState(activePreset);
  const ref = useRef(null);

  // Sync drafts when context changes (external updates)
  useEffect(() => {
    setDraftStart(start);
    setDraftEnd(end);
    setDraftPreset(activePreset);
  }, [start, end, activePreset]);

  // Close on click outside
  useEffect(() => {
    function onDoc(e) {
      if (!ref.current) return;
      if (!ref.current.contains(e.target)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  function apply() {
    setRange(draftStart, draftEnd, draftPreset);
    setOpen(false);
  }
  function clear() {
    setDraftStart(null);
    setDraftEnd(null);
    setDraftPreset("custom");
  }
  function pickPreset(key) {
    setDraftPreset(key);
    const r = computePresetRange(key);
    setDraftStart(r.start);
    setDraftEnd(r.end);
  }

  const labelText =
    draftStart && draftEnd
      ? prettyRangeLabel(draftStart, draftEnd)
      : "Select dates";

  const btnBase =
    "inline-flex items-center gap-2 rounded-2xl px-3 py-2 text-sm shadow-sm transition focus:outline-none focus:ring-2 focus:ring-offset-2";
  const btnVariant =
    buttonVariant === "ghost"
      ? "bg-transparent hover:bg-gray-100 dark:hover:bg-neutral-800 border border-gray-300 dark:border-neutral-700"
      : "bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200";

  return (
    <div className={`relative ${className}`} ref={ref}>
      <button
        className={`${btnBase} ${btnVariant}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="currentColor"
          className="h-4 w-4"
        >
          <path d="M6.75 3a.75.75 0 01.75.75V5h9V3.75a.75.75 0 011.5 0V5h.75A2.25 2.25 0 0121 7.25v11A2.25 2.25 0 0118.75 20.5H5.25A2.25 2.25 0 013 18.25v-11A2.25 2.25 0 015.25 5h.75V3.75A.75.75 0 016.75 3zm-.75 6.5a.75.75 0 000 1.5h12a.75.75 0 000-1.5h-12zm0 4a.75.75 0 000 1.5h7.5a.75.75 0 000-1.5h-7.5z" />
        </svg>
        <span className="font-medium">{labelPrefix}</span>
        <span className="truncate max-w-[220px]">
          {prettyRangeLabel(start, end)}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Select time range"
          className="absolute right-0 z-50 mt-2 w-[560px] max-w-[92vw] rounded-2xl border border-gray-200 bg-white p-4 shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* Presets */}
            <div className="md:col-span-1">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Presets
              </div>
              <div className="flex flex-col gap-1">
                {PRESETS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => pickPreset(p.key)}
                    className={`text-left rounded-xl px-3 py-2 text-sm transition ${
                      draftPreset === p.key
                        ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                        : "hover:bg-gray-100 dark:hover:bg-neutral-800"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="mt-3 text-xs text-gray-500 dark:text-gray-400">
                <div>
                  Active: <span className="font-medium">{draftPreset}</span>
                </div>
                {draftStart && draftEnd && (
                  <div className="mt-1">
                    {prettyRangeLabel(draftStart, draftEnd)}
                  </div>
                )}
              </div>
            </div>

            {/* Custom range */}
            <div className="md:col-span-2">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Custom Range
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">
                    Start date
                  </label>
                  <input
                    type="date"
                    className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none transition focus:ring-2 dark:border-neutral-700 dark:bg-neutral-900"
                    value={draftStart ? toISODate(draftStart) : ""}
                    onChange={(e) =>
                      setDraftStart(parseISODate(e.target.value))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">
                    End date
                  </label>
                  <input
                    type="date"
                    className="w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm outline-none transition focus:ring-2 dark:border-neutral-700 dark:bg-neutral-900"
                    value={draftEnd ? toISODate(draftEnd) : ""}
                    onChange={(e) => setDraftEnd(parseISODate(e.target.value))}
                  />
                </div>
              </div>

              {/* Quick helpers below inputs */}
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-500 dark:text-gray-400">
                <div>
                  <div className="mb-1 font-medium">Shortcuts</div>
                  <div className="flex flex-wrap gap-2">
                    <Chip onClick={() => pickPreset("today")}>Today</Chip>
                    <Chip onClick={() => pickPreset("yesterday")}>
                      Yesterday
                    </Chip>
                    <Chip onClick={() => pickPreset("last7")}>Last 7</Chip>
                    <Chip onClick={() => pickPreset("last30")}>Last 30</Chip>
                  </div>
                </div>
                <div>
                  <div className="mb-1 font-medium">Months</div>
                  <div className="flex flex-wrap gap-2">
                    <Chip onClick={() => pickPreset("thisMonth")}>
                      {fmtMonth.format(today())}
                    </Chip>
                    <Chip onClick={() => pickPreset("lastMonth")}>
                      Prev Month
                    </Chip>
                    <Chip onClick={() => pickPreset("ytd")}>YTD</Chip>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  onClick={() => {
                    setOpen(false);
                    // revert
                    setDraftStart(start);
                    setDraftEnd(end);
                    setDraftPreset(activePreset);
                  }}
                >
                  Cancel
                </button>
                <button
                  className="rounded-xl border border-gray-300 px-3 py-2 text-sm hover:bg-gray-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
                  onClick={clear}
                >
                  Clear
                </button>
                <button
                  className="rounded-xl bg-neutral-900 px-3 py-2 text-sm text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200"
                  onClick={apply}
                  disabled={!draftStart || !draftEnd}
                >
                  Apply
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Chip({ children, onClick }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full border border-gray-300 px-2.5 py-1 text-xs hover:bg-gray-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
    >
      {children}
    </button>
  );
}

// ---------- Convenience hook for building fetch params ----------
// Example:
//   const { start, end } = useTimeRange();
//   api.get(`/api/cves/recent?start=${toStart()}&end=${toEnd()}`)
// You can also import toISODate if needed.
export function useTimeRangeParams() {
  const { start, end } = useTimeRange();
  const startStr = start ? toISODate(start) : null;
  const endStr = end ? toISODate(end) : null;
  return { start, end, startStr, endStr };
}

// (optional) expose date helpers if you want to reuse elsewhere
export const DateHelpers = {
  toISODate,
  parseISODate,
  today,
  addDays,
  startOfMonth,
  endOfMonth,
  startOfYear,
};

export default TimeRangeButton;
