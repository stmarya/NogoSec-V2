// cti-frontend/src/components/Sidebar.jsx
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  HomeIcon,
  CubeIcon,
  Squares2X2Icon,
  GlobeAltIcon,
  BellIcon,
  ChartBarIcon,
  ArrowLeftOnRectangleIcon,
  MagnifyingGlassCircleIcon,
  DocumentChartBarIcon,
  BugAntIcon,
  Cog6ToothIcon,
  UsersIcon,
  ShieldCheckIcon,
  PencilSquareIcon,
  ClipboardDocumentListIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ServerIcon,
} from "@heroicons/react/24/outline";
import { motion, AnimatePresence } from "framer-motion";
import { useRBAC } from "../context/RBACContext";
import logoFallback from "../logo.svg";

const TEMP_DISABLED_PAGES = {
  osintArticles: true,
  osintDrafts: true,
  documentation: true,
  partnerApi: true,
};

// -----------------------------
// Lightweight dev logger (log once)
// -----------------------------
const __LOG_ONCE_KEYS__ = new Set();
const DEBUG_SIDEBAR_LOGS =
  typeof process !== "undefined" &&
  String(process.env?.REACT_APP_DEBUG_SIDEBAR || "")
    .trim()
    .toLowerCase() === "true";

function logOnce(level, key, ...args) {
  if (!DEBUG_SIDEBAR_LOGS) return;
  if (typeof process !== "undefined" && process.env?.NODE_ENV === "production")
    return;
  if (__LOG_ONCE_KEYS__.has(key)) return;
  __LOG_ONCE_KEYS__.add(key);

  const fn =
    level === "error"
      ? console.error
      : level === "warn"
        ? console.warn
        : console.log;
  fn("[Sidebar]", ...args);
}

// -----------------------------
// RBAC helpers
// -----------------------------
const toPermSet = (arr) => new Set(Array.isArray(arr) ? arr : []);

/**
 * Return TRUE (member), FALSE (known non-member), or NULL (unknown).
 *
 * IMPORTANT:
 * - Do NOT infer membership from selected tenant / localStorage.
 * - Membership must come from backend RBAC payload.
 */
function computeTenantMembershipTriState(rbac) {
  if (typeof rbac?.is_tenant_member === "boolean") return rbac.is_tenant_member;
  if (typeof rbac?.tenant_member === "boolean") return rbac.tenant_member;

  if (Array.isArray(rbac?.tenants)) return rbac.tenants.length > 0;
  if (Array.isArray(rbac?.memberships)) return rbac.memberships.length > 0;

  return null; // unknown
}

function visibleByRule(item, ctx) {
  const { role, permissions, membership } = ctx;

  // Role allow/deny
  if (Array.isArray(item.denyRoles) && item.denyRoles.includes(role))
    return false;
  if (
    Array.isArray(item.allowRoles) &&
    item.allowRoles.length > 0 &&
    !item.allowRoles.includes(role)
  )
    return false;

  // Tenant membership checks (tri-state aware)
  // - requireTenantMember: default behavior only blocks when we KNOW it's false
  // - For strict show-only-when-true, use item.blockIf with membership !== true.
  if (item.requireTenantMember && membership === false) return false;
  if (item.forbidTenantMember && membership === true) return false;

  // Permission checks
  if (Array.isArray(item.requireAny) && item.requireAny.length > 0) {
    const okAny = item.requireAny.some((p) => permissions.has(p));
    if (!okAny) return false;
  }
  if (Array.isArray(item.requireAll) && item.requireAll.length > 0) {
    const okAll = item.requireAll.every((p) => permissions.has(p));
    if (!okAll) return false;
  }

  // Custom predicate
  if (typeof item.blockIf === "function") {
    if (item.blockIf(ctx)) return false;
  }

  return true;
}

// -----------------------------
// NAV config (organized into collapsible groups)
// -----------------------------
const NAV_GROUPS = [
  {
    key: "core",
    label: "Core",
    icon: Squares2X2Icon,
    defaultOpen: true,
    items: [
      // Home → contoh rule kamu sebelumnya: analyst + member tenant -> hide Home
      // (biarkan sesuai behavior kamu)
      {
        to: "/",
        end: true,
        label: "Home",
        icon: HomeIcon,
        blockIf: ({ role, membership }) =>
          role === "analyst" && membership === true,
      },

      /**
       * Dashboard — STRICT:
       * - harus punya permission dashboard.read
       * - harus membership === true (bukan false / bukan null)
       */
      {
        to: "/dashboard",
        label: "Dashboard",
        icon: Squares2X2Icon,
        requireAny: ["dashboard.read"],
        requireTenantMember: true,
        // STRICT visibility: hanya tampil kalau membership benar-benar TRUE
        blockIf: ({ membership }) => membership !== true,
      },

      /**
       * Assets (Legacy)
       * - butuh asset.read
       * - kalau kamu ingin strict seperti Dashboard, aktifkan blockIf membership !== true
       *   (saat ini tetap mengikuti behavior lama: hide hanya saat analyst non-member)
       */
      {
        to: "/assets",
        label: "Assets (Legacy)",
        icon: CubeIcon,
        badgeKey: "assets",
        requireAny: ["asset.read"],
        blockIf: ({ role, membership }) =>
          role === "analyst" && membership === false,
      },
      {
        to: "/agents",
        label: "Agents",
        icon: ServerIcon,
        blockIf: ({ role, membership }) =>
          !(role === "admin" || membership === true),
      },
    ],
  },

  {
    key: "osint",
    label: "OSINT",
    icon: GlobeAltIcon,
    defaultOpen: true,
    items: [
      {
        to: "/osint",
        end: true,
        label: "OSINT Articles",
        icon: DocumentChartBarIcon,
        badgeKey: "articles",
        allowRoles: ["admin"],
        blockIf: () => TEMP_DISABLED_PAGES.osintArticles,
      },
      {
        to: "/osint/leaks",
        label: "OSINT Leaks",
        icon: GlobeAltIcon,
        badgeKey: "leaksHigh",
        allowRoles: ["admin"],
      },
      {
        to: "/osint/drafts",
        label: "OSINT Drafts",
        icon: PencilSquareIcon,
        badgeKey: "drafts",
        allowRoles: ["admin"],
        blockIf: () => TEMP_DISABLED_PAGES.osintDrafts,
      },
    ],
  },

  {
    key: "intel",
    label: "Intel",
    icon: ShieldCheckIcon,
    defaultOpen: true,
    items: [
      {
        to: "/report",
        label: "Report",
        icon: ClipboardDocumentListIcon,
        badgeKey: "report",
        requireAny: ["report.read"],
      },
      {
        to: "/recap-ticket",
        label: "Recap Ticket",
        icon: DocumentChartBarIcon,
        badgeKey: "recapTicket",
        requireAny: ["report.read"],
      },
      { to: "/cves/search", label: "CVE Update", icon: BugAntIcon },
      {
        to: "/reputation",
        label: "Reputation",
        icon: MagnifyingGlassCircleIcon,
        badgeKey: "reputation",
      },
      {
        to: "/ransomware",
        label: "Ransomware",
        icon: ShieldCheckIcon,
      },
      {
        to: "/route-monitor",
        label: "Route Monitor",
        icon: ChartBarIcon,
        allowRoles: ["admin"],
      },
      {
        to: "/notifications",
        label: "Notifications",
        icon: BellIcon,
        badgeKey: "notifications",
      },
    ],
  },

  {
    key: "settings",
    label: "Settings",
    icon: Cog6ToothIcon,
    defaultOpen: false,
    items: [
      {
        to: "/users",
        label: "User Management",
        icon: UsersIcon,
        badgeKey: "users",
        requireAny: ["user.write", "role.write"],
      },
      {
        to: "/partner-api",
        label: "Partner API",
        icon: ShieldCheckIcon,
        allowRoles: ["admin"],
        blockIf: () => TEMP_DISABLED_PAGES.partnerApi,
      },
      {
        to: "/documentation",
        label: "Documentation",
        icon: DocumentChartBarIcon,
        blockIf: () => TEMP_DISABLED_PAGES.documentation,
      },
      { to: "/settings", label: "Settings", icon: Cog6ToothIcon },
    ],
  },
];

// -----------------------------
// UI helpers
// -----------------------------
function safeCount(badgeCounts, badgeKey) {
  if (!badgeKey) return 0;
  const raw = badgeCounts?.[badgeKey];
  const num = Number(raw || 0);
  if (!Number.isFinite(num)) {
    logOnce(
      "warn",
      `badge_non_numeric:${badgeKey}`,
      `Badge count for "${badgeKey}" is not numeric:`,
      raw,
    );
    return 0;
  }
  return Math.max(0, num);
}

function sumGroupBadges(groupItems, badgeCounts) {
  return (groupItems || []).reduce((acc, it) => {
    const c = safeCount(badgeCounts, it.badgeKey);
    return acc + (c > 0 ? c : 0);
  }, 0);
}

const STORAGE_KEY = "cti.sidebar.groups.v1";

// -----------------------------
// Sidebar
// -----------------------------
export default function Sidebar({ isSidebarOpen, onToggle, badgeCounts = {} }) {
  const targetWidth = isSidebarOpen ? 256 : 80;

  const { rbac } = useRBAC();
  const role = rbac?.role || "";
  const permissions = useMemo(() => toPermSet(rbac?.permissions || []), [rbac]);
  const membership = useMemo(
    () => computeTenantMembershipTriState(rbac),
    [rbac],
  );

  const ctx = useMemo(
    () => ({ role, permissions, membership, rbac }),
    [role, permissions, membership, rbac],
  );

  // --- state: open/close group sections (persisted)
  const [openGroups, setOpenGroups] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });

  // Ensure keys exist + apply defaultOpen
  useEffect(() => {
    setOpenGroups((prev) => {
      const next = { ...(prev || {}) };
      let changed = false;

      for (const g of NAV_GROUPS) {
        if (typeof next[g.key] !== "boolean") {
          next[g.key] = !!g.defaultOpen;
          changed = true;
        }
      }

      // prune unknown keys
      for (const k of Object.keys(next)) {
        if (!NAV_GROUPS.some((g) => g.key === k)) {
          delete next[k];
          changed = true;
        }
      }

      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist openGroups
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(openGroups || {}));
    } catch {
      /* ignore */
    }
  }, [openGroups]);

  // Filter items by rules (permission + role + membership)
  const visibleGroups = useMemo(() => {
    const groups = NAV_GROUPS.map((g) => {
      const items = (g.items || []).filter((it) => visibleByRule(it, ctx));
      return { ...g, items };
    }).filter((g) => g.items.length > 0);

    if (!rbac) {
      logOnce("warn", "rbac_missing", "RBAC context is missing/undefined.");
    }

    // helpful dev info
    logOnce(
      "log",
      "sidebar_ctx_once",
      "RBAC sidebar ctx:",
      JSON.stringify(
        {
          role,
          membership,
          permissionsCount: permissions.size,
          hasDashboardRead: permissions.has("dashboard.read"),
        },
        null,
        2,
      ),
    );

    if (groups.length === 0) {
      logOnce(
        "warn",
        "nav_empty",
        "No visible sidebar items after RBAC filtering.",
        { role, membership, permissionsCount: permissions.size },
      );
    }

    return groups;
  }, [ctx, membership, permissions, rbac, role]);

  const toggleGroup = useCallback((key) => {
    setOpenGroups((prev) => ({ ...(prev || {}), [key]: !prev?.[key] }));
  }, []);

  const openGroupAndExpand = useCallback(
    (key) => {
      if (!isSidebarOpen) onToggle?.();
      setOpenGroups((prev) => ({ ...(prev || {}), [key]: true }));
    },
    [isSidebarOpen, onToggle],
  );

  const NavItem = useCallback(
    ({ to, end, label, Icon, badgeKey }) => {
      const count = safeCount(badgeCounts, badgeKey);
      const showBadge = count > 0;

      return (
        <NavLink
          to={to}
          end={!!end}
          title={!isSidebarOpen ? label : undefined}
          className={({ isActive }) =>
            [
              "group relative flex items-center gap-3 px-3 py-2 rounded-md",
              "text-gray-100 hover:bg-white/10 transition-colors duration-300",
              isActive ? "bg-white/10" : "",
            ].join(" ")
          }
        >
          <span className="relative inline-flex">
            <Icon className="h-5 w-5 shrink-0" />
            {showBadge && !isSidebarOpen && (
              <span
                className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-[#1a2233]"
                aria-hidden="true"
              />
            )}
          </span>

          <AnimatePresence initial={false}>
            {isSidebarOpen && (
              <motion.span
                key="label"
                className="flex-1 flex items-center justify-between truncate"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
              >
                <span className="truncate">{label}</span>
                {showBadge && (
                  <motion.span
                    key="badge"
                    className="ml-2 inline-flex min-w-[1.5rem] items-center justify-center rounded-full bg-rose-500 px-2 text-xs font-semibold"
                    initial={{ scale: 0.8, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.8, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                  >
                    {count}
                  </motion.span>
                )}
              </motion.span>
            )}
          </AnimatePresence>
        </NavLink>
      );
    },
    [badgeCounts, isSidebarOpen],
  );

  // Ikon custom brand dari /public
  const BRAND_ICON = "/newlogo.png";
  const handleLogoError = (e) => {
    logOnce(
      "warn",
      "brand_logo_missing",
      "Brand icon not found, using fallback.",
    );
    e.currentTarget.onerror = null;
    e.currentTarget.src = logoFallback;
  };

  return (
    <motion.aside
      initial={false}
      animate={{ width: targetWidth }}
      transition={{ type: "spring", stiffness: 260, damping: 28 }}
      className="hidden lg:flex shrink-0 flex-col h-screen sticky top-0 bg-[#1a2233] dark:bg-[#151a23] border-r border-gray-900/20 p-4"
      style={{ width: targetWidth }}
    >
      {/* header brand + toggle */}
      <div className="mb-6">
        <div className="flex items-center justify-between px-3">
          <AnimatePresence initial={false}>
            {isSidebarOpen ? (
              <motion.h1
                key="wordmark"
                className="font-bold text-green-400 text-xl"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18 }}
              >
                NogoSec
              </motion.h1>
            ) : (
              <motion.button
                key="logomark"
                type="button"
                onClick={onToggle}
                className="inline-flex items-center justify-center w-8 h-8 rounded-md hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-white/20 transition"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.18 }}
                aria-label="Expand sidebar"
                title="Expand"
              >
                <img
                  src={BRAND_ICON}
                  onError={handleLogoError}
                  alt="NogoSec"
                  className="h-12 w-12 object-contain shrink-0"
                />
              </motion.button>
            )}
          </AnimatePresence>

          {isSidebarOpen && (
            <button
              onClick={onToggle}
              className="ml-auto inline-flex items-center justify-center w-8 h-8 rounded-md hover:bg-white/10 transition-colors"
              aria-label="Collapse sidebar"
              title="Collapse"
            >
              <motion.svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                className="text-gray-200"
                animate={{ rotate: 0 }}
                transition={{ type: "spring", stiffness: 260, damping: 20 }}
              >
                <path fill="currentColor" d="M7 12l8-6v12z" />
              </motion.svg>
            </button>
          )}
        </div>
      </div>

      {/* NAV (grouped dropdown) */}
      <nav className="flex flex-col gap-2 flex-1 overflow-y-auto pr-2">
        {visibleGroups.map((group) => {
          const GroupIcon = group.icon;
          const isOpen = !!openGroups?.[group.key];
          const groupBadge = sumGroupBadges(group.items, badgeCounts);
          const showGroupBadge = groupBadge > 0;

          return (
            <div key={group.key} className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() =>
                  isSidebarOpen
                    ? toggleGroup(group.key)
                    : openGroupAndExpand(group.key)
                }
                className={[
                  "group flex items-center gap-3 px-3 py-2 rounded-md",
                  "text-gray-200 hover:bg-white/10 transition-colors duration-300",
                ].join(" ")}
                title={!isSidebarOpen ? group.label : undefined}
                aria-expanded={isSidebarOpen ? isOpen : undefined}
              >
                <span className="relative inline-flex">
                  <GroupIcon className="h-5 w-5 shrink-0" />
                  {showGroupBadge && !isSidebarOpen && (
                    <span
                      className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-[#1a2233]"
                      aria-hidden="true"
                    />
                  )}
                </span>

                <AnimatePresence initial={false}>
                  {isSidebarOpen && (
                    <motion.span
                      key="group-label"
                      className="flex-1 flex items-center justify-between"
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -8 }}
                      transition={{ duration: 0.18, ease: "easeOut" }}
                    >
                      <span className="truncate text-sm font-semibold text-gray-100">
                        {group.label}
                      </span>

                      <span className="flex items-center gap-2">
                        {showGroupBadge && (
                          <span className="inline-flex min-w-[1.5rem] items-center justify-center rounded-full bg-rose-500 px-2 text-xs font-semibold text-white">
                            {groupBadge}
                          </span>
                        )}
                        {isOpen ? (
                          <ChevronDownIcon className="h-4 w-4 text-gray-300" />
                        ) : (
                          <ChevronRightIcon className="h-4 w-4 text-gray-300" />
                        )}
                      </span>
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>

              <AnimatePresence initial={false}>
                {isSidebarOpen && isOpen && (
                  <motion.div
                    key="group-items"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className="overflow-hidden"
                  >
                    <div className="pl-2 pr-0 py-1 flex flex-col gap-1">
                      <div className="pl-2 border-l border-white/10 flex flex-col gap-1">
                        {group.items.map(
                          ({ to, end, label, icon: Icon, badgeKey }) => (
                            <NavItem
                              key={to}
                              to={to}
                              end={end}
                              label={label}
                              Icon={Icon}
                              badgeKey={badgeKey}
                            />
                          ),
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>

      {/* Bottom actions */}
      <div className="mt-auto flex flex-col gap-2">
        <NavLink
          to="/logout"
          title={!isSidebarOpen ? "Logout" : undefined}
          className={({ isActive }) =>
            [
              "group relative flex items-center gap-3 px-3 py-2 rounded-md text-rose-50",
              "hover:bg-white/10 transition-colors duration-300",
              isActive ? "bg-white/10" : "",
            ].join(" ")
          }
        >
          <ArrowLeftOnRectangleIcon className="h-5 w-5" />
          <AnimatePresence initial={false}>
            {isSidebarOpen && (
              <motion.span
                key="logout-label"
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -8 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
              >
                Logout
              </motion.span>
            )}
          </AnimatePresence>
        </NavLink>
      </div>
    </motion.aside>
  );
}
