// cti-frontend/src/components/TenantSwitcher.jsx
import React, { useEffect, useRef, useState } from "react";
import {
  meTenants,
  getSelectedTenant,
  setSelectedTenant,
} from "../services/auth";
import { fetchRBAC } from "../services/rbac";
import { request } from "../services/api";

export default function TenantSwitcher({ className = "" }) {
  const [allowed, setAllowed] = useState(false); // hide by default until we verify admin role
  const [tenants, setTenants] = useState([]); // [{id,slug,name,role}]
  const [value, setValue] = useState(
    getSelectedTenant()?.slug || getSelectedTenant() || "",
  );
  const [loading, setLoading] = useState(false);

  const persistDefaultTenant = async (slug, tenantList) => {
    const s = String(slug || "").trim();
    if (!s) return;
    try {
      const selected = Array.isArray(tenantList)
        ? tenantList.find((t) => String(t?.slug || "") === s)
        : null;

      if (selected?.uuid) {
        await request(
          `/api/tenants/by-uuid/${encodeURIComponent(selected.uuid)}/set-default/me`,
          {
            method: "POST",
          },
        );
      } else if (selected?.id) {
        await request(
          `/api/tenants/${encodeURIComponent(selected.id)}/set-default/me`,
          {
            method: "POST",
          },
        );
      } else {
        await request("/api/users/me/settings", {
          method: "PATCH",
          body: { default_tenant_slug: s },
        });
      }

      try {
        const settings = await request("/api/users/me/settings", {
          method: "GET",
        });
        if (
          settings?.default_tenant_slug &&
          String(settings.default_tenant_slug).toLowerCase() !== s.toLowerCase()
        ) {
          await request("/api/users/me/settings", {
            method: "PATCH",
            body: { default_tenant_slug: s },
          });
        }
      } catch {}
    } catch (error) {
      if (process.env.NODE_ENV !== "production") {
        console.debug(
          "[TenantSwitcher] failed to persist default tenant",
          error,
        );
      }
    }
  };

  // Keep last announced tenant to avoid duplicate "tenant:changed"
  const lastSlugRef = useRef(value);

  // Privilege check - only allow admin users to see tenant switcher
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rbacData = await fetchRBAC();
        // Allow both admin and superuser to see TenantSwitcher
        const role = (rbacData?.role || "").toLowerCase();
        const isAllowed = ["admin", "superuser"].includes(role);
        if (alive) {
          setAllowed(isAllowed);
        }
      } catch {
        // On error, hide the switcher (fail-closed security)
        if (alive) {
          setAllowed(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Fetch memberships once (when allowed)
  useEffect(() => {
    if (!allowed) return;
    const ctrl = new AbortController();
    let alive = true;

    (async () => {
      setLoading(true);
      try {
        // meTenants use request() which has timeout but not abort signal pass-through unless passed?
        // request() signature: request(path, { ..., signal })
        // meTenants() definition: return request("/api/auth/me-tenants", { method: "GET" });
        // It doesn't accept opts currently. We can accept race condition or update service.
        // For now, simple await is fine.
        const data = await meTenants().catch(() => ({}));
        if (!alive) return;

        const list = Array.isArray(data?.memberships) ? data.memberships : [];
        setTenants(list);

        // Decide chosen slug: storage → default_tenant_id → first → ""
        let current = getSelectedTenant();
        // handle object vs string legacy
        if (typeof current === "object" && current?.slug)
          current = current.slug;

        const hasCurrent = list.some((t) => String(t.slug) === String(current));

        let chosen = hasCurrent ? current : "";

        if (!chosen && data?.default_tenant_id) {
          const def = list.find(
            (t) => Number(t.id) === Number(data.default_tenant_id),
          );
          if (def?.slug) chosen = String(def.slug);
        }
        if (!chosen && list[0]?.slug) chosen = String(list[0].slug);

        // Set state + persist
        setValue(chosen || "");
        if (chosen) {
          setSelectedTenant(chosen);
          await persistDefaultTenant(chosen, list);
        }

        // Only announce if the slug really changes
        if (chosen && chosen !== lastSlugRef.current) {
          lastSlugRef.current = chosen;
          try {
            window.dispatchEvent(
              new CustomEvent("tenant:changed", { detail: { slug: chosen } }),
            );
          } catch {}
        }
      } catch {
        if (alive) {
          setTenants([]);
          // keep whatever is already selected to avoid churn
          setValue(getSelectedTenant() || "");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [allowed]);

  const onChange = async (e) => {
    const slug = e.target.value || "";
    setValue(slug);
    setSelectedTenant(slug);
    await persistDefaultTenant(slug, tenants);

    // Only fire event when it actually changes
    if (slug && slug !== lastSlugRef.current) {
      lastSlugRef.current = slug;
      try {
        window.dispatchEvent(
          new CustomEvent("tenant:changed", { detail: { slug } }),
        );
      } catch {}
    }
  };

  if (!allowed) return null;

  // First load
  if (loading && tenants.length === 0) {
    return (
      <div className={`text-xs px-2 py-1 opacity-70 ${className}`}>
        Loading tenants…
      </div>
    );
  }
  if (!tenants.length) return null;

  const disabled = tenants.length <= 1;

  return (
    <select
      className={`px-2 py-2 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-sm ${className}`}
      value={value}
      onChange={onChange}
      title="Active tenant"
      aria-label="Active tenant"
      disabled={disabled}
    >
      {tenants.map((t) => (
        <option key={t.id || t.slug} value={t.slug}>
          {t.name || t.slug} {t.role ? `(${t.role})` : ""}
        </option>
      ))}
    </select>
  );
}
