// cti-frontend/src/App.js
import React, { useEffect } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useSearchParams,
} from "react-router-dom";

import MainLayout from "./layouts/MainLayout";
import OsintDraftManagement from "./pages/OsintDraftManagement";
import Home from "./pages/home.jsx"; // pastikan nama file sesuai (home.jsx)
import Ransomware from "./pages/Ransomware.jsx";
import { LoadingProvider } from "./context/LoadingContext";
import { RBACProvider, useRBAC } from "./context/RBACContext";

import Dashboard from "./pages/Dashboard";
import AssetManagement from "./pages/AssetManagement";
import Agents from "./pages/Agents";
import AgentDetail from "./pages/AgentDetail";
import Report from "./pages/report";
import RecapTicket from "./pages/RecapTicket.jsx"; // ✅ NEW
import PreSignup from "./pages/PreSignup";
import OsintLeaks from "./pages/OsintLeaks";
import Login from "./pages/login";
import Logout from "./pages/Logout";
import Unauthorized from "./pages/Unauthorized";
import UserManagement from "./pages/UserManagement.jsx";
import PartnerApiManager from "./pages/PartnerApiManager";
import Register from "./pages/register";
import Reputation from "./pages/Reputation";
import CveUpdates from "./pages/CveUpdates";
import patchFetch from "./lib/patchFetch";
import RouteMonitor from "./pages/RouteMonitor";
import { isAuthed } from "./services/auth";
import PrivateRoute from "./components/PrivateRoute";
import Notifications from "./pages/Notifications";
import Settings from "./pages/Settings";
import DocumentationHub from "./pages/DocumentationHub";

// Global Time Range Provider
import { TimeRangeProvider } from "./components/TimeRangeKit";

// 🆕 OSINT Reader & Detail
import OsintReader from "./pages/OsintReader";
import OsintArticleDetail from "./pages/OsintArticleDetail";

const TEMP_DISABLED_PAGES = {
  osintArticles: true,
  osintDrafts: true,
  documentation: true,
  partnerApi: true,
};

// -----------------------------
// Auth Gate — tahan UI sampai RBAC siap
// -----------------------------
function AuthGate({ children }) {
  const { loading } = useRBAC();
  const authed = isAuthed();

  if (authed && loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950">
        <div className="flex items-center gap-3">
          <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-green-400" />
          <span className="text-green-400 text-lg font-semibold">
            Loading permissions...
          </span>
        </div>
      </div>
    );
  }
  return children;
}

// -----------------------------
// Unauthorized page
// -----------------------------
// -----------------------------

// -----------------------------
// Root App
// -----------------------------
export default function App() {
  useEffect(() => {
    patchFetch();
  }, []);

  return (
    <LoadingProvider>
      <RBACProvider>
        <BrowserRouter>
          <TimeRangeProvider>
            <AuthGate>
              <Routes>
                {/* Layout utama untuk semua halaman dengan chrome (Sidebar/Topbar) */}
                <Route element={<MainLayout />}>
                  {/* HOME sebagai index route, dilindungi PrivateRoute */}
                  <Route element={<PrivateRoute />}>
                    <Route index element={<Home />} />
                  </Route>

                  {/* Public */}
                  <Route path="/pre-signup" element={<PreSignup />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/register" element={<Register />} />
                  <Route path="/logout" element={<Logout />} />
                  <Route path="/unauthorized" element={<Unauthorized />} />

                  {/* OSINT — Admin & Analyst (via Permission) */}
                  <Route element={<PrivateRoute requireAny={["osint.read"]} />}>
                    {/* List + Filters */}
                    <Route
                      path="/osint"
                      element={
                        TEMP_DISABLED_PAGES.osintArticles ? (
                          <Navigate to="/osint/leaks" replace />
                        ) : (
                          <OsintReader />
                        )
                      }
                    />
                    <Route
                      path="/osint/articles"
                      element={
                        TEMP_DISABLED_PAGES.osintArticles ? (
                          <Navigate to="/osint/leaks" replace />
                        ) : (
                          <OsintReader />
                        )
                      }
                    />

                    {/* Detail ala blog */}
                    <Route
                      path="/osint/:id"
                      element={
                        TEMP_DISABLED_PAGES.osintArticles ? (
                          <Navigate to="/osint/leaks" replace />
                        ) : (
                          <OsintArticleDetail />
                        )
                      }
                    />
                    <Route
                      path="/osint/articles/:id"
                      element={
                        TEMP_DISABLED_PAGES.osintArticles ? (
                          <Navigate to="/osint/leaks" replace />
                        ) : (
                          <OsintArticleDetail />
                        )
                      }
                    />

                    {/* Leaks & Drafts */}
                    <Route path="/osint/leaks" element={<OsintLeaks />} />
                    <Route
                      path="/osint-leaks"
                      element={<Navigate to="/osint/leaks" replace />}
                    />
                    <Route
                      path="/osint/drafts"
                      element={
                        TEMP_DISABLED_PAGES.osintDrafts ? (
                          <Navigate to="/osint/leaks" replace />
                        ) : (
                          <OsintDraftManagement />
                        )
                      }
                    />
                  </Route>

                  {/* Admin-only: User Management */}
                  <Route element={<PrivateRoute requireAny={["user.write"]} />}>
                    <Route path="/users" element={<UserManagement />} />
                  </Route>

                  {/* Report (require report.read) */}
                  <Route
                    element={<PrivateRoute requireAny={["report.read"]} />}
                  >
                    <Route path="/report" element={<Report />} />

                    {/* ✅ Recap Ticket (require report.read) */}
                    <Route path="/recap-ticket" element={<RecapTicket />} />
                  </Route>

                  <Route element={<PrivateRoute requireAny={["asset.read"]} />}>
                    <Route path="/assets" element={<AssetManagement />} />
                  </Route>

                  {/* Agents — Admin or Tenant Member */}
                  <Route
                    element={
                      <PrivateRoute
                        blockIf={({ role, isTenantMember }) =>
                          !(role === "admin" || isTenantMember === true)
                        }
                      />
                    }
                  >
                    <Route path="/agents" element={<Agents />} />
                    <Route path="/agents/:id" element={<AgentDetail />} />
                  </Route>

                  {/* CVE Update (Accessible to all logged in users) */}
                  <Route element={<PrivateRoute />}>
                    <Route path="/cves/search" element={<CveUpdates />} />
                    <Route
                      path="/cves"
                      element={<Navigate to="/cves/search" replace />}
                    />
                  </Route>

                  {/* Route Monitor — Admin only */}
                  <Route element={<PrivateRoute allowRoles={["admin"]} />}>
                    <Route path="/route-monitor" element={<RouteMonitor />} />
                    <Route
                      path="/partner-api"
                      element={
                        TEMP_DISABLED_PAGES.partnerApi ? (
                          <Navigate to="/" replace />
                        ) : (
                          <PartnerApiManager />
                        )
                      }
                    />
                  </Route>

                  {/* Reputation — untuk semua user login */}
                  <Route element={<PrivateRoute />}>
                    <Route path="/reputation" element={<Reputation />} />
                  </Route>

                  {/* Ransomware Monitor — untuk semua user login */}
                  <Route element={<PrivateRoute />}>
                    <Route path="/ransomware" element={<Ransomware />} />
                  </Route>

                  {/* Notifications — untuk semua user login */}
                  <Route element={<PrivateRoute />}>
                    <Route
                      path="/notifications"
                      element={
                        <React.Suspense fallback={<div>Loading...</div>}>
                          <Notifications />
                        </React.Suspense>
                      }
                    />
                  </Route>

                  {/* Settings page (protected) */}
                  <Route element={<PrivateRoute />}>
                    <Route path="/settings" element={<Settings />} />
                    <Route
                      path="/documentation"
                      element={
                        TEMP_DISABLED_PAGES.documentation ? (
                          <Navigate to="/settings" replace />
                        ) : (
                          <DocumentationHub />
                        )
                      }
                    />
                  </Route>

                  {/* Dashboard (hanya member tenant) */}
                  <Route
                    element={
                      <PrivateRoute
                        requireAny={["dashboard.read"]}
                        requireTenantMember={true}
                      />
                    }
                  >
                    <Route path="/dashboard" element={<Dashboard />} />
                  </Route>

                  {/* Fallback */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </AuthGate>
          </TimeRangeProvider>
        </BrowserRouter>
      </RBACProvider>
    </LoadingProvider>
  );
}
