// src/components/PrivateRoute.jsx
import React, { useEffect, useMemo, useState } from "react";
import {
  Navigate,
  Outlet,
  useLocation,
  useOutletContext,
} from "react-router-dom";
import { isAuthed, refreshAccessToken } from "../services/auth";
import { useRBAC } from "../context/RBACContext";

/**
 * PrivateRoute — Guard untuk route berdasarkan:
 * - Login status
 * - Permissions (requireAny / requireAll)
 * - Role allow/deny
 * - Tenant membership (require / forbid)
 * - Custom predicate via blockIf(ctx)
 *
 * Props:
 * - requireAny?: string[]         → butuh salah satu permission
 * - requireAll?: string[]         → butuh semua permission
 * - allowRoles?: string[]         → hanya role-role ini yang diizinkan (opsional)
 * - denyRoles?: string[]          → tolak jika role termasuk daftar ini (opsional)
 * - requireTenantMember?: boolean → wajib merupakan member tenant aktif
 * - forbidTenantMember?: boolean  → harus BUKAN member tenant
 * - blockIf?: (ctx) => boolean    → aturan custom berbasis { role, permissions:Set, isTenantMember, rbac }
 * - redirectTo?: string           → lokasi redirect bila BELUM login (default: "/login")
 * - unauthorizedTo?: string       → lokasi redirect bila TIDAK diizinkan (default: "/unauthorized")
 * - children?: ReactNode          → jika diisi, render children; kalau tidak, render <Outlet />
 */
export default function PrivateRoute({
  requireAny = [],
  requireAll = [],
  allowRoles,
  denyRoles,
  requireTenantMember = false,
  forbidTenantMember = false,
  blockIf,
  redirectTo = "/login",
  unauthorizedTo = "/unauthorized",
  children,
}) {
  const { rbac, loading } = useRBAC();
  const loc = useLocation();
  const parentContext = useOutletContext();

  // --- helper: robust infer tenant membership dari RBAC payload yang bervariasi ---
  const isTenantMember = useMemo(() => {
    if (typeof rbac?.is_tenant_member === "boolean")
      return rbac.is_tenant_member;
    if (typeof rbac?.tenant_member === "boolean") return rbac.tenant_member;
    if (Array.isArray(rbac?.tenants)) return rbac.tenants.length > 0;
    if (Array.isArray(rbac?.memberships)) return rbac.memberships.length > 0;
    return false;
  }, [rbac]);

  const role = rbac?.role || "";
  const perms = useMemo(() => new Set(rbac?.permissions || []), [rbac]);

  const authed = isAuthed();

  // In-memory token mode: on full reload, access token is empty but refresh cookie may still be valid.
  // Attempt one bootstrap refresh before redirecting to /login.
  const [bootstrapping, setBootstrapping] = useState(false);
  const [bootstrapTried, setBootstrapTried] = useState(false);

  useEffect(() => {
    if (authed) return;
    if (bootstrapTried) return;

    let alive = true;
    setBootstrapping(true);
    setBootstrapTried(true);

    (async () => {
      try {
        await refreshAccessToken();
      } catch {
        // ignore
      } finally {
        if (!alive) return;
        setBootstrapping(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [authed, bootstrapTried]);

  // --- fallback loading (aman walau ada AuthGate di luar) ---
  if ((authed && loading) || bootstrapping) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-green-400" />
      </div>
    );
  }

  // --- Belum login → redirect ke login dengan next=path ---
  if (!authed) {
    const q = new URLSearchParams({
      redirect: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${redirectTo}?${q}`} replace />;
  }

  // --- Role allow/deny ---
  if (Array.isArray(denyRoles) && denyRoles.includes(role)) {
    const q = new URLSearchParams({
      from: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
  }
  if (
    Array.isArray(allowRoles) &&
    allowRoles.length > 0 &&
    !allowRoles.includes(role)
  ) {
    const q = new URLSearchParams({
      from: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
  }

  // --- Tenant membership checks ---
  if (requireTenantMember && !isTenantMember) {
    const q = new URLSearchParams({
      from: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
  }
  if (forbidTenantMember && isTenantMember) {
    const q = new URLSearchParams({
      from: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
  }

  // --- Permission checks ---
  const okAny = requireAny.length === 0 || requireAny.some((p) => perms.has(p));
  const okAll =
    requireAll.length === 0 || requireAll.every((p) => perms.has(p));
  if (!(okAny && okAll)) {
    const q = new URLSearchParams({
      from: loc.pathname + loc.search,
    }).toString();
    return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
  }

  // --- Custom predicate ---
  if (typeof blockIf === "function") {
    const ctx = { role, permissions: perms, isTenantMember, rbac };
    if (blockIf(ctx)) {
      const q = new URLSearchParams({
        from: loc.pathname + loc.search,
      }).toString();
      return <Navigate to={`${unauthorizedTo}?${q}`} replace />;
    }
  }

  // --- Allowed → render children atau Outlet (mewariskan parent outlet context) ---
  return children ?? <Outlet context={parentContext} />;
}
