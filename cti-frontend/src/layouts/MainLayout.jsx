// src/layouts/MainLayout.jsx
import React, { useEffect, useMemo, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";

import Sidebar from "../components/Sidebar";
// ❌ Hapus gating RBAC & skeleton untuk menghindari flicker
// import { useRBAC } from "../context/RBACContext";
// import PageSkeleton from "../components/PageSkeleton";
import TopBar from "../components/TopBar";
import LoadingOverlay from "../context/LoadingOverlay";
import { useLoading } from "../context/LoadingContext";
import { loadingBridge } from "../lib/http";
import { isAuthed as checkAuthed } from "../services/auth";

// ✅ Global Time Range Provider
import { TimeRangeProvider } from "../components/TimeRangeKit";

export default function MainLayout() {
  const location = useLocation();
  const authed = checkAuthed();
  // const { loading: rbacLoading } = useRBAC(); // ❌ tidak dipakai lagi

  const isMarketingRoute =
    /^\/(pre-signup|login|logout|register|demo)(\/|$)?/i.test(
      location.pathname
    );
  const showAppChrome = authed && !isMarketingRoute;

  const [isOpen, setIsOpen] = useState(() => {
    const saved =
      typeof window !== "undefined"
        ? localStorage.getItem("sidebarOpen")
        : null;
    return saved ? saved === "1" : true;
  });
  const toggleSidebar = () => setIsOpen((v) => !v);
  useEffect(() => {
    localStorage.setItem("sidebarOpen", isOpen ? "1" : "0");
  }, [isOpen]);

  useEffect(() => {
    if (
      showAppChrome &&
      typeof window !== "undefined" &&
      window.innerWidth < 1024
    ) {
      setIsOpen(false);
    }
  }, [location.pathname, showAppChrome]);

  const loading = useLoading();
  useEffect(() => {
    loadingBridge.bind(loading);
  }, [loading]);

  const hideTopBar = /^\/reputation(\/|$)/i.test(location.pathname);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    if (typeof window === "undefined") return false;
    const saved = localStorage.getItem("theme");
    if (saved === "dark") return true;
    if (saved === "light") return false;
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) root.classList.add("dark");
    else root.classList.remove("dark");
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  // Konfigurasi TopBar yang bisa diregister dari tiap halaman
  const [topBarCfg, setTopBarCfg] = useState({
    title: "Dashboard",
    timeRange: "today",
    setTimeRange: null,
    setCustomStartDate: null,
    setCustomEndDate: null,
    onOpenCalendarDropdown: null,
    onOpenTimeRangeDropdown: null,
    fetchAllData: null,
    onAdd: null,
    searchValue: undefined,
    onSearchChange: null,
    onSearchSubmit: null,
    getSearchSuggestions: null,
    onSuggestionSelect: null,
  });
  const registerTopBar = (cfg = {}) =>
    setTopBarCfg((prev) => ({ ...prev, ...cfg }));

  const outletContext = useMemo(
    () => ({ registerTopBar, isDarkMode, setIsDarkMode }),
    [isDarkMode]
  );

  const badgeCounts = { assets: 5, leaksHigh: 3, notifications: 1 };

  return (
    <TimeRangeProvider>
      <div
        className={
          showAppChrome
            ? "min-h-screen w-full bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 flex"
            : "min-h-screen w-full bg-white text-gray-900"
        }
      >
        {showAppChrome && (
          <Sidebar
            isSidebarOpen={isOpen}
            onToggle={toggleSidebar}
            badgeCounts={badgeCounts}
          />
        )}

        <div className={showAppChrome ? "flex-1 min-w-0 flex flex-col" : ""}>
          {showAppChrome && !hideTopBar && (
            <TopBar
              toggleSidebar={toggleSidebar}
              title={topBarCfg.title}
              showTitle={false}
              isDarkMode={isDarkMode}
              setIsDarkMode={setIsDarkMode}
              searchValue={topBarCfg.searchValue}
              onSearchChange={topBarCfg.onSearchChange}
              onSearchSubmit={topBarCfg.onSearchSubmit}
              timeRange={topBarCfg.timeRange}
              setTimeRange={topBarCfg.setTimeRange}
              setCustomStartDate={topBarCfg.setCustomStartDate}
              setCustomEndDate={topBarCfg.setCustomEndDate}
              getSearchSuggestions={topBarCfg.getSearchSuggestions}
              onSuggestionSelect={topBarCfg.onSuggestionSelect}
              onOpenCalendarDropdown={topBarCfg.onOpenCalendarDropdown}
              onOpenTimeRangeDropdown={topBarCfg.onOpenTimeRangeDropdown}
              fetchAllData={topBarCfg.fetchAllData}
              onAdd={topBarCfg.onAdd}
            />
          )}

          <motion.main
            className={showAppChrome ? "flex-1" : ""}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            key={location.pathname}
          >
            {showAppChrome ? (
              <div className="max-w-[88rem] mx-auto px-6 sm:px-8 lg:px-12">
                <Outlet context={outletContext} />
              </div>
            ) : (
              <Outlet context={outletContext} />
            )}
          </motion.main>
        </div>

        {showAppChrome && <LoadingOverlay />}

        {showAppChrome && (
          <AnimatePresence>
            {isOpen && (
              <motion.div
                key="sidebar-backdrop"
                onClick={() => setIsOpen(false)}
                className="fixed inset-0 bg-black/40 lg:hidden"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
            )}
          </AnimatePresence>
        )}
      </div>
    </TimeRangeProvider>
  );
}
