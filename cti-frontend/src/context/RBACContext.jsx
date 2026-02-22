// cti-frontend/src/context/RBACContext.jsx
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import { fetchRBAC } from "../services/rbac";
import { readToken } from "../services/api";
import { refreshAccessToken } from "../services/auth";

/** Ambil “kunci” tenant aktif untuk cache per-tenant */
function getSelectedTenantKey() {
  try {
    const candidates = ["selectedTenant", "tenantId", "tenant", "X-Tenant"];
    for (const k of candidates) {
      const v = localStorage.getItem(k);
      if (v && String(v).trim().length > 0) return `${k}:${v}`;
    }
  } catch {}
  return "global";
}

function deriveIsTenantMember(rbac) {
  if (!rbac || typeof rbac !== "object") return false;
  if (typeof rbac.is_tenant_member === "boolean") return rbac.is_tenant_member;
  if (typeof rbac.tenant_member === "boolean") return rbac.tenant_member;
  if (rbac.active_tenant && rbac.active_tenant.member === true) return true;
  if (
    rbac.active_tenant &&
    typeof rbac.active_tenant.role === "string" &&
    rbac.active_tenant.role
  )
    return true;
  if (Array.isArray(rbac.tenants) && rbac.tenants.length > 0) return true;
  if (Array.isArray(rbac.memberships) && rbac.memberships.length > 0)
    return true;
  return false;
}

/** Normalisasi bentuk RBAC supaya aman dipakai seluruh FE */
function normalizeRBAC(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const role = typeof r.role === "string" && r.role ? r.role : "viewer";
  const permissions = Array.isArray(r.permissions) ? r.permissions : [];
  const active_tenant =
    r.active_tenant && typeof r.active_tenant === "object"
      ? r.active_tenant
      : null;

  const is_tenant_member =
    typeof r.is_tenant_member === "boolean"
      ? r.is_tenant_member
      : deriveIsTenantMember({ ...r, active_tenant });

  return { ...r, role, permissions, active_tenant, is_tenant_member };
}

const DEFAULT = {
  role: "viewer",
  permissions: [],
  active_tenant: null,
  is_tenant_member: false,
};

const RBACContext = createContext({
  rbac: DEFAULT,
  loading: true,
  refreshRBAC: async () => {},
});

export function RBACProvider({ children }) {
  const [rbac, setRbac] = useState(DEFAULT);
  const [loading, setLoading] = useState(true);

  const cacheKeyRef = useRef(getSelectedTenantKey());

  const loadFromCache = useCallback(() => {
    try {
      const raw = sessionStorage.getItem(`rbac_cache::${cacheKeyRef.current}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return normalizeRBAC(parsed);
    } catch {
      return null;
    }
  }, []);

  const saveToCache = useCallback((data) => {
    try {
      sessionStorage.setItem(
        `rbac_cache::${cacheKeyRef.current}`,
        JSON.stringify(data || {}),
      );
    } catch {}
  }, []);

  const fetchAndSet = useCallback(async () => {
    let token = String(readToken() || "").trim();

    // In-memory token mode: after page reload, token can be empty but refresh cookie still valid.
    // Try a single refresh before declaring the user logged out.
    if (!token) {
      try {
        await refreshAccessToken();
        token = String(readToken() || "").trim();
      } catch {
        // ignore
      }
    }

    if (!token) {
      setRbac(DEFAULT);
      saveToCache(DEFAULT);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const fresh = await fetchRBAC(true);
      const normalized = normalizeRBAC(fresh || {});
      setRbac(normalized);
      saveToCache(normalized);
    } catch {
      setRbac(DEFAULT);
      saveToCache(DEFAULT);
    } finally {
      setLoading(false);
    }
  }, [saveToCache]);

  useEffect(() => {
    cacheKeyRef.current = getSelectedTenantKey();
    const cached = loadFromCache();
    if (cached) setRbac(cached);
    fetchAndSet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshRBAC = useCallback(async () => {
    const token = String(readToken() || "").trim();
    if (!token) {
      setRbac(DEFAULT);
      saveToCache(DEFAULT);
      setLoading(false);
      return;
    }

    const nextKey = getSelectedTenantKey();
    if (nextKey !== cacheKeyRef.current) {
      cacheKeyRef.current = nextKey;
      const cached = loadFromCache();
      if (cached) setRbac(cached);
    }
    await fetchAndSet();
  }, [fetchAndSet, loadFromCache]);

  useEffect(() => {
    const onTenantChanged = () => refreshRBAC();
    window.addEventListener("tenant:changed", onTenantChanged);
    return () => window.removeEventListener("tenant:changed", onTenantChanged);
  }, [refreshRBAC]);

  useEffect(() => {
    const onStorage = (e) => {
      if (!e || !e.key) return;
      const keys = ["selectedTenant", "tenantId", "tenant", "X-Tenant"];
      if (keys.includes(e.key)) refreshRBAC();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refreshRBAC]);

  return (
    <RBACContext.Provider value={{ rbac, loading, refreshRBAC }}>
      {children}
    </RBACContext.Provider>
  );
}

export function useRBAC() {
  return useContext(RBACContext);
}
