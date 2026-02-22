// cti-frontend/src/components/TopBar.jsx (FULL FINAL)
// - Time range global + search dengan suggestions
// - TenantSwitcher selalu terlihat (desktop & mobile)
// - Hide TopBar entirely on /reputation, /notifications, /notification, /settings

import ProfileMenu from "./ProfileMenu.jsx";
import NotificationBell from "../components/NotificationBell.jsx";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { FaSun, FaMoon, FaSearch, FaSlidersH, FaTimes } from "react-icons/fa";
import TenantSwitcher from "./TenantSwitcher.jsx";
import { TimeRangeButton } from "./TimeRangeKit";

export default function TopBar({
  toggleSidebar,
  title,
  showTitle = false,

  // Theme
  isDarkMode,
  setIsDarkMode,

  // Search (controlled/uncontrolled)
  searchValue,
  onSearchChange,
  onSearchSubmit,

  // NEW: suggestions
  getSearchSuggestions, // async (q) => Promise<Suggestion[]>
  onSuggestionSelect, // (suggestion) => void

  // Action
  onAdd,

  // Generic filters (chips/dropdowns)
  filtersConfig = [],
}) {
  const { pathname } = useLocation();
  const isAssets = pathname.startsWith("/assets");
  const isDashboard = pathname === "/" || pathname.startsWith("/dashboard");

  // Which routes should HIDE the TopBar entirely
  const HIDE_PREFIXES = [
    "/reputation",
    "/notifications",
    "/notification",
    "/settings",
  ];
  const hideTopBar = useMemo(
    () =>
      HIDE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/")),
    [pathname]
  );

  // ----------------------- Search state + suggestions -----------------------
  const [localSearch, setLocalSearch] = useState(searchValue ?? "");
  useEffect(() => setLocalSearch(searchValue ?? ""), [searchValue]);

  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestions, setSuggestions] = useState([]); // [{id,title,subtitle,section,path,params}]
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const abortRef = useRef();

  const canSuggest = typeof getSearchSuggestions === "function";

  // Helper: kirim pencarian ke halaman tujuan
  const bubbleSearch = (q) => {
    const keyword = String(q ?? "").trim();
    if (!keyword) return;

    if (isAssets) {
      window.dispatchEvent(
        new CustomEvent("assets:search", { detail: { q: keyword } })
      );
    } else if (typeof onSearchSubmit === "function") {
      onSearchSubmit(keyword);
    } else {
      window.dispatchEvent(
        new CustomEvent("global:search", { detail: { q: keyword } })
      );
    }
  };

  // debounce fetch suggestions
  useEffect(() => {
    if (!canSuggest) return;
    const q = (localSearch || "").trim();
    if (q.length < 2) {
      setSuggestions([]);
      setSuggestOpen(false);
      setActiveIndex(-1);
      return;
    }
    setSuggestLoading(true);
    setSuggestOpen(true);
    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const t = setTimeout(async () => {
      try {
        const result = await getSearchSuggestions(q, { signal: ctrl.signal });
        if (!ctrl.signal.aborted) {
          const arr = Array.isArray(result) ? result : [];
          setSuggestions(arr);
          setActiveIndex(arr.length ? 0 : -1);
        }
      } catch {
        if (!ctrl.signal.aborted) setSuggestions([]);
      } finally {
        if (!ctrl.signal.aborted) setSuggestLoading(false);
      }
    }, 300);

    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [localSearch, canSuggest, getSearchSuggestions]);

  const selectSuggestion = (item) => {
    if (!item) return;
    setSuggestOpen(false);
    setActiveIndex(-1);

    const path = item.path || "";
    if (path.startsWith("/assets")) {
      bubbleSearch(item.query ?? localSearch);
      return;
    }

    if (typeof onSuggestionSelect === "function") {
      onSuggestionSelect(item);
      return;
    }

    bubbleSearch(item.query ?? localSearch);
  };

  const handleSearchEnter = (e) => {
    if (e.key === "Enter") {
      if (activeIndex >= 0 && suggestOpen && suggestions[activeIndex]) {
        e.preventDefault();
        selectSuggestion(suggestions[activeIndex]);
        return;
      }
      bubbleSearch(localSearch);
      setSuggestOpen(false);
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSuggestOpen(true);
      setActiveIndex((i) =>
        Math.min((i < 0 ? -1 : i) + 1, suggestions.length - 1)
      );
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    }
    if (e.key === "Escape") {
      setSuggestOpen(false);
      setActiveIndex(-1);
    }
  };

  // Mobile sheet
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const hasFilters = Array.isArray(filtersConfig) && filtersConfig.length > 0;

  // group suggestions by section
  const grouped = useMemo(() => {
    const map = new Map();
    for (const s of suggestions) {
      const sec = s.section || "Results";
      if (!map.has(sec)) map.set(sec, []);
      map.get(sec).push(s);
    }
    return Array.from(map.entries());
  }, [suggestions]);

  // ---- FINAL: Hide TopBar after hooks to keep rules-of-hooks stable ----
  if (hideTopBar) return null;

  return (
    <div className="sticky top-0 z-50 border-b bg-white/80 dark:bg-gray-900/80 backdrop-blur supports-[backdrop-filter]:bg-white/60 supports-[backdrop-filter]:dark:bg-gray-900/60">
      <div className="h-14 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-3">
        {/* Left */}
        <div className="flex items-center gap-2">
          {/* Tenant switcher SELALU tampil */}
          <TenantSwitcher />

          <button
            onClick={toggleSidebar}
            className="inline-flex items-center justify-center w-9 h-9 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            aria-label="Toggle sidebar"
            title="Toggle sidebar"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              className="text-gray-700 dark:text-gray-200"
            >
              <path
                fill="currentColor"
                d="M3 6h18v2H3zM3 11h18v2H3zM3 16h12v2H3z"
              />
            </svg>
          </button>
          {showTitle && (
            <span className="hidden md:inline text-base font-semibold">
              {title ?? "Dashboard"}
            </span>
          )}
        </div>

        {/* Center: Search (desktop) */}
        <div className="flex-1 flex items-center justify-center">
          <div className="relative w-full max-w-2xl hidden sm:block">
            <input
              type="text"
              value={localSearch}
              onChange={(e) => {
                setLocalSearch(e.target.value);
                if (typeof onSearchChange === "function")
                  onSearchChange(e.target.value);
              }}
              onKeyDown={handleSearchEnter}
              placeholder="Search across leaks, assets, CVEs…"
              className="w-full pl-10 pr-4 py-2 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 focus:outline-none"
              onFocus={() => {
                if (canSuggest && (localSearch || "").trim().length >= 2)
                  setSuggestOpen(true);
              }}
            />
            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />

            {canSuggest && suggestOpen && (
              <div className="absolute mt-2 left-0 right-0 max-h-[60vh] overflow-auto rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg">
                {suggestLoading && (
                  <div className="px-3 py-2 text-sm text-gray-500">
                    Searching…
                  </div>
                )}
                {!suggestLoading && suggestions.length === 0 && (
                  <div className="px-3 py-2 text-sm text-gray-500">
                    No suggestions
                  </div>
                )}
                {!suggestLoading &&
                  grouped.map(([section, items]) => (
                    <div key={section} className="py-1">
                      <div className="px-3 py-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                        {section}
                      </div>
                      {items.map((it, idxFlat) => {
                        const idx = suggestions.indexOf(it);
                        const active = idx === activeIndex;
                        return (
                          <button
                            key={it.id || `${section}-${idxFlat}`}
                            className={`w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 ${
                              active ? "bg-gray-50 dark:bg-gray-700" : ""
                            }`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => selectSuggestion(it)}
                            onMouseEnter={() => setActiveIndex(idx)}
                            title={it.subtitle || it.title}
                          >
                            <div className="font-medium">{it.title}</div>
                            {it.subtitle && (
                              <div className="text-xs opacity-70">
                                {it.subtitle}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        {/* Right cluster — order (right→left): Dark/Light, User, Notification, Time Range */}
        <div className="flex items-center gap-2">
          {/* Mobile sheet */}
          <button
            className="sm:hidden inline-flex items-center justify-center w-9 h-9 rounded-md border border-gray-300 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
            title="Filters"
            onClick={() => setMobileSheetOpen(true)}
          >
            <FaSlidersH />
          </button>

          {/* Time Range (desktop) — leftmost in cluster */}
          <div className="hidden md:block">
            <TimeRangeButton />
          </div>

          {/* Notification */}
          <NotificationBell />

          {/* User Icon / Profile */}
          <ProfileMenu />

          {/* Dark/Light toggle — rightmost */}
          <button
            onClick={() =>
              typeof setIsDarkMode === "function" && setIsDarkMode((p) => !p)
            }
            className="inline-flex items-center justify-center w-9 h-9 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800"
            title="Toggle Dark Mode"
          >
            {isDarkMode ? <FaSun /> : <FaMoon />}
          </button>

          {/* +Add (tidak tampil di /assets & /dashboard) */}
          {typeof onAdd === "function" && !isAssets && !isDashboard && (
            <button
              onClick={onAdd}
              className="hidden sm:inline-flex items-center px-3 py-2 border rounded-md bg-white dark:bg-gray-800 border-gray-300 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-750"
              title="Add"
            >
              Add
            </button>
          )}
        </div>
      </div>

      {/* Mobile sheet: Tenant + Search + time range + filters */}
      {mobileSheetOpen && (
        <div className="fixed inset-0 z-50">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMobileSheetOpen(false)}
          />
          <div className="absolute top-0 right-0 bottom-0 w-[84vw] max-w-[420px] bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-800 p-4 overflow-y-auto">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-base font-semibold">Filters</h4>
              <button
                className="w-9 h-9 inline-flex items-center justify-center rounded-md border border-gray-300 dark:border-gray-700"
                onClick={() => setMobileSheetOpen(false)}
                title="Close"
              >
                <FaTimes />
              </button>
            </div>

            {/* Tenant switcher (mobile) */}
            <div className="mb-3">
              <label className="text-sm mb-1 block">Tenant</label>
              <TenantSwitcher className="w-full" />
            </div>

            <div className="mb-3">
              <label className="text-sm mb-1 block">Search</label>
              <div className="relative">
                <input
                  value={localSearch}
                  onChange={(e) => {
                    setLocalSearch(e.target.value);
                    if (typeof onSearchChange === "function")
                      onSearchChange(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      bubbleSearch(localSearch);
                      setMobileSheetOpen(false);
                    }
                  }}
                  className="w-full pl-10 pr-3 py-2 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800"
                  placeholder="Search…"
                />
                <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              </div>
            </div>

            {/* Global Time Range (mobile) */}
            <div className="mb-6">
              <div className="text-sm mb-1">Time Range</div>
              <TimeRangeButton buttonVariant="ghost" />
            </div>

            {Array.isArray(filtersConfig) && filtersConfig.length > 0 && (
              <div className="space-y-3 mb-6">
                {filtersConfig.map((f) =>
                  f.type === "select" ? (
                    <div key={f.id}>
                      <label className="text-sm mb-1 block capitalize">
                        {f.id}
                      </label>
                      <select
                        value={f.value}
                        onChange={(e) => f.onChange?.(e.target.value)}
                        className="w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800"
                      >
                        {(f.options || []).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div key={f.id}>
                      <label className="text-sm mb-1 block capitalize">
                        {f.id}
                      </label>
                      <input
                        value={f.value}
                        onChange={(e) => f.onChange?.(e.target.value)}
                        placeholder={f.placeholder || f.id}
                        className="w-full px-3 py-2 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800"
                      />
                    </div>
                  )
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                className="px-4 py-2 rounded-md border border-gray-300 dark:border-gray-700"
                onClick={() => setMobileSheetOpen(false)}
              >
                Close
              </button>
              <button
                className="px-4 py-2 rounded-md bg-blue-600 text-white"
                onClick={() => {
                  bubbleSearch(localSearch);
                  setMobileSheetOpen(false);
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
