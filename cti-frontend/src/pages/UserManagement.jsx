// src/pages/UserManagement.jsx
import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { request, toUserMessage } from "../services/api";

/**
 * UserManagement.jsx — FULL FINAL (Refactor + Safe Error Handling)
 * - Uses centralized request() + toUserMessage() from services/api.js
 * - Avoids leaking backend error details (Improper Error Handling mitigation)
 * - Debounced search auto reload
 * - Abort stale requests (users + memberships + activity)
 * - Fallback endpoints (/api/* preferred, legacy fallback optional)
 * - Tenant column read-only badges
 * - Add/Edit user includes tenant assignment (typeahead)
 * - Unlock user (reset failed attempts) when locked
 * - Show login activity (success/failed) + Clear Login History button
 */

// =====================
// Constants / Helpers
// =====================
const ROLE_OPTIONS = ["admin", "manager", "analyst", "viewer"];
const TENANT_ROLES = ["owner", "admin", "manager", "analyst", "viewer"];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "pending", label: "Pending" },
  { value: "locked", label: "Locked" },
];

function clsx(...xs) {
  return xs.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "—";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString();
  } catch {
    return String(value);
  }
}

function userIsLocked(u) {
  return u?.status === "locked";
}

function activityStatusOf(a) {
  const s = String(a?.status || "").toLowerCase();
  if (s === "success") return "success";
  if (s === "failed") return "failed";
  return "unknown";
}

function activityTimeOf(a) {
  return a?.ts || a?.time || a?.created_at || a?.at || null;
}

function activityIpOf(a) {
  return a?.ip || a?.remote_ip || a?.last_login_ip || "—";
}

function activityUaOf(a) {
  return a?.device_ua || a?.ua || a?.user_agent || "—";
}

/**
 * Try multiple candidate paths.
 * - STRICT /api first, then fallback legacy.
 * - Always throws the last error (safe) if all fail.
 */
async function tryRequest(paths, opts) {
  let lastErr;
  for (const p of paths) {
    try {
      return await request(p, opts);
    } catch (e) {
      lastErr = e;
      // If it's not a 404/405, usually no reason to try other candidates.
      // But keep permissive to not break deployments.
      if (e?.status && ![404, 405].includes(e.status)) break;
    }
  }
  throw lastErr || new Error("Request failed");
}

// =====================
// API layer (safe)
// =====================
const API = {
  // Users
  listUsers: ({ page, size, q, sort, role, status }, { signal } = {}) => {
    const qs = new URLSearchParams({
      page: String(page),
      size: String(size),
      sort: String(sort || "-created_at"),
    });
    if (q) qs.set("q", q);
    if (role) qs.set("role", role);
    if (status) qs.set("status", status);

    return tryRequest(
      [`/api/users?${qs.toString()}`, `/users?${qs.toString()}`],
      { method: "GET", signal, expectJson: true },
    );
  },

  createUser: (payload, { signal } = {}) => {
    const username =
      (payload.username && payload.username.trim()) ||
      (payload.email ? payload.email.split("@")[0] : "user");
    const safePassword =
      typeof payload.password === "string" ? payload.password.trim() : "";

    const body = {
      username,
      email: payload.email,
      name: payload.full_name || payload.name || "",
      password: safePassword || undefined,
      is_active: payload.is_active ?? true,
      is_superuser: payload.role === "admin",
      role: payload.role || undefined,
      provider: payload.provider || "password",
    };

    return tryRequest([`/api/users`, `/users`], {
      method: "POST",
      body,
      signal,
      expectJson: true,
    });
  },

  updateUser: (id, payload, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}`,
        `/users/${encodeURIComponent(id)}`,
      ],
      {
        method: "PATCH",
        body: payload,
        signal,
        expectJson: true,
      },
    ),

  deleteUser: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}`,
        `/users/${encodeURIComponent(id)}`,
      ],
      {
        method: "DELETE",
        signal,
        expectJson: true,
      },
    ),

  resetPassword: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/reset-password`,
        `/users/${encodeURIComponent(id)}/reset-password`,
      ],
      { method: "POST", signal, expectJson: true },
    ),

  resetTOTP: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/reset-totp`,
        `/users/${encodeURIComponent(id)}/reset-totp`,
      ],
      {
        method: "POST",
        signal,
        expectJson: true,
      },
    ),

  resendInvite: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/resend-invite`,
        `/users/${encodeURIComponent(id)}/resend-invite`,
      ],
      { method: "POST", signal, expectJson: true },
    ),

  unlockUser: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/unlock`,
        `/users/${encodeURIComponent(id)}/unlock`,
      ],
      {
        method: "POST",
        signal,
        expectJson: true,
      },
    ),

  bulkAction: (payload, { signal } = {}) =>
    tryRequest([`/api/users/bulk`, `/users/bulk`], {
      method: "POST",
      body: payload,
      signal,
      expectJson: true,
    }),

  // Activity
  getUserActivity: (id, { limit = 50 } = {}, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/activity?limit=${encodeURIComponent(String(limit))}`,
        `/users/${encodeURIComponent(id)}/activity?limit=${encodeURIComponent(String(limit))}`,
      ],
      { method: "GET", signal, expectJson: true },
    ),

  clearUserActivity: (id, { signal } = {}) =>
    tryRequest(
      [
        `/api/users/${encodeURIComponent(id)}/activity`,
        `/users/${encodeURIComponent(id)}/activity`,
      ],
      {
        method: "DELETE",
        signal,
        expectJson: true,
      },
    ),

  // Tenants
  listTenants: ({ q = "", page = 1, size = 200 } = {}, { signal } = {}) =>
    tryRequest(
      [
        `/api/tenants?q=${encodeURIComponent(q)}&page=${page}&size=${size}`,
        `/tenants?q=${encodeURIComponent(q)}&page=${page}&size=${size}`,
      ],
      { method: "GET", signal, expectJson: true },
    ),

  createTenant: ({ name, slug, set_as_default = false }, { signal } = {}) =>
    tryRequest([`/api/tenants`, `/tenants`], {
      method: "POST",
      body: { name, slug, set_as_default },
      signal,
      expectJson: true,
    }),

  addMember: ({ user_id, role }, { signal } = {}) =>
    tryRequest([`/api/tenants/members`, `/tenants/members`], {
      method: "POST",
      body: { user_id, role },
      signal,
      expectJson: true,
    }),

  membershipsByUser: (userId, { signal } = {}) =>
    tryRequest(
      [
        `/api/tenants/memberships?user_id=${encodeURIComponent(
          String(userId),
        )}`,
        `/tenants/memberships?user_id=${encodeURIComponent(String(userId))}`,
      ],
      { method: "GET", signal, expectJson: true },
    ),
};

// =====================
// UI Atoms
// =====================
function Badge({ children, tone = "gray", className = "" }) {
  const tones = {
    gray: "bg-gray-100 text-gray-800",
    green: "bg-green-100 text-green-700",
    red: "bg-red-100 text-red-700",
    yellow: "bg-yellow-100 text-yellow-700",
    blue: "bg-blue-100 text-blue-700",
    violet: "bg-violet-100 text-violet-700",
  };
  return (
    <span
      className={clsx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        tones[tone] || tones.gray,
        className,
      )}
    >
      {children}
    </span>
  );
}

function Button({ children, variant = "primary", className = "", ...props }) {
  const styles = {
    primary:
      "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-50",
    secondary:
      "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium bg-white text-gray-900 ring-1 ring-gray-300 hover:bg-gray-50 disabled:opacity-50",
    danger:
      "inline-flex items-center justify-center rounded-xl px-3 py-2 text-sm font-medium bg-red-600 text-white hover:bg-red-500 disabled:opacity-50",
    ghost:
      "inline-flex items-center justify-center rounded-xl px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50",
  };
  return (
    <button className={clsx(styles[variant], className)} {...props}>
      {children}
    </button>
  );
}

function Input({ className = "", ...props }) {
  return (
    <input
      className={clsx(
        "block w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 placeholder-gray-400 shadow-sm",
        "focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-400",
        className,
      )}
      {...props}
    />
  );
}

function Select({ className = "", children, ...props }) {
  return (
    <select
      className={clsx(
        "block w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm",
        "focus:outline-none focus:ring-2 focus:ring-gray-900/20 focus:border-gray-400",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

function Toggle({ checked, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={clsx(
        "relative inline-flex h-5 w-9 items-center rounded-full transition-colors",
        checked ? "bg-gray-900" : "bg-gray-200",
      )}
    >
      <span
        className={clsx(
          "inline-block h-4 w-4 transform rounded-full bg-white transition-transform",
          checked ? "translate-x-4" : "translate-x-1",
        )}
      />
    </button>
  );
}

function EmptyState({
  title = "No data",
  description = "Try adjusting your filters.",
}) {
  return (
    <div className="rounded-2xl border border-dashed border-gray-300 p-10 text-center">
      <div className="text-base font-semibold text-gray-900">{title}</div>
      <p className="mt-1 text-sm text-gray-500">{description}</p>
    </div>
  );
}

function Divider() {
  return <div className="h-px w-full bg-gray-200" />;
}

// =====================
// Small hooks
// =====================
function useOnClickOutside(ref, handler) {
  useEffect(() => {
    const listener = (e) => {
      if (!ref.current || ref.current.contains(e.target)) return;
      handler(e);
    };
    document.addEventListener("mousedown", listener);
    return () => document.removeEventListener("mousedown", listener);
  }, [ref, handler]);
}

// =====================
// Tenant Suggest (typeahead)
// =====================
function TenantSuggest({
  tenants,
  value,
  onChange,
  placeholder = "Select tenant...",
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef(null);
  useOnClickOutside(ref, () => setOpen(false));

  const sel = tenants.find((t) => String(t.id) === String(value)) || null;

  const list = useMemo(() => {
    const src = tenants || [];
    if (!q) return src.slice(0, 10);
    const qq = q.toLowerCase();
    return src
      .filter(
        (t) =>
          t.name?.toLowerCase().includes(qq) ||
          t.slug?.toLowerCase().includes(qq),
      )
      .slice(0, 20);
  }, [tenants, q]);

  return (
    <div className="relative" ref={ref}>
      <div
        className={clsx(
          "flex items-center justify-between rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm cursor-text",
          "focus-within:ring-2 focus-within:ring-gray-900/20 focus-within:border-gray-400",
        )}
        onClick={() => setOpen(true)}
      >
        <input
          className="flex-1 outline-none"
          placeholder={sel ? `${sel.name} (${sel.slug})` : placeholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setOpen(true)}
        />
        <span className="ml-2 text-gray-500">▾</span>
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-xl border border-gray-200 bg-white shadow-lg">
          {list.length === 0 ? (
            <div className="p-2 text-sm text-gray-500">No tenants</div>
          ) : (
            <ul className="max-h-60 overflow-auto py-1">
              {list.map((t) => (
                <li
                  key={t.id}
                  className={clsx(
                    "px-3 py-2 text-sm hover:bg-gray-50 cursor-pointer",
                    String(t.id) === String(value) ? "bg-gray-50" : "",
                  )}
                  onClick={() => {
                    onChange?.(String(t.id));
                    setOpen(false);
                    setQ("");
                  }}
                >
                  <div className="font-medium text-gray-900">{t.name}</div>
                  <div className="text-xs text-gray-500">{t.slug}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// =====================
// Modal
// =====================
function Modal({ open, onClose, title, children, footer }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          <button
            className="text-gray-500 hover:text-gray-700"
            onClick={onClose}
            aria-label="Close"
          >
            &times;
          </button>
        </div>
        <div className="space-y-3">{children}</div>
        {footer ? (
          <div className="mt-6 flex items-center justify-end gap-2">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// =====================
// Forms
// =====================
function AddOrEditUserForm({
  mode = "add",
  initial,
  onSubmit,
  busy,
  tenants = [],
}) {
  const [email, setEmail] = useState(initial?.email || "");
  const [fullName, setFullName] = useState(initial?.full_name || "");
  const [role, setRole] = useState(initial?.role || "analyst");
  const [provider, setProvider] = useState(initial?.provider || "password");
  const [password, setPassword] = useState("");
  const [active, setActive] = useState(initial?.is_active ?? true);

  const [tenantRole, setTenantRole] = useState("analyst");

  useEffect(() => {
    setEmail(initial?.email || "");
    setFullName(initial?.full_name || "");
    setRole(initial?.role || "analyst");
    setProvider(initial?.provider || "password");
    setPassword("");
    setActive(initial?.is_active ?? true);
    setTenantRole("analyst");
  }, [initial]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit?.({
          email,
          full_name: fullName,
          role,
          provider,
          password: password || undefined,
          is_active: active,
          tenant_role: tenantRole,
        });
      }}
      className="space-y-3"
    >
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-700">
          Email
        </label>
        <Input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="user@example.com"
          disabled={busy}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Full Name
          </label>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Jane Doe"
            disabled={busy}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            App Role
          </label>
          <Select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            disabled={busy}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Tenant Role
          </label>
          <Select
            value={tenantRole}
            onChange={(e) => setTenantRole(e.target.value)}
            disabled={busy}
          >
            {TENANT_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>
        <div className="text-xs text-gray-500 self-end pb-2">
          Tenant assignment uses active tenant context.
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Auth Provider
          </label>
          <Select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            disabled={busy}
          >
            <option value="password">Password</option>
            <option value="google">Google</option>
          </Select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Active
          </label>
          <div className="flex items-center gap-3">
            <Toggle checked={!!active} onChange={setActive} />
            <span className="text-sm text-gray-700">
              {active ? "Active" : "Inactive"}
            </span>
          </div>
        </div>
      </div>

      {provider === "password" && (
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Temporary Password (optional)
          </label>
          <Input
            type="text"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Leave empty to let server policy handle credentials"
            disabled={busy}
          />
        </div>
      )}

      <div className="pt-1">
        <Button disabled={busy} type="submit">
          {busy ? "Saving..." : mode === "add" ? "Create User" : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

function Confirm({
  description,
  confirmText = "Confirm",
  tone = "danger",
  onConfirm,
  onCancel,
  busy,
}) {
  return (
    <div>
      <div className="text-sm text-gray-700">{description}</div>
      <div className="mt-4 flex items-center justify-end gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant={tone === "danger" ? "danger" : "primary"}
          onClick={onConfirm}
          disabled={busy}
        >
          {busy ? "Working..." : confirmText}
        </Button>
      </div>
    </div>
  );
}

// =====================
// Row Actions menu
// =====================
function MenuItem({ label, tone = "default", onClick }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-gray-50",
        tone === "danger" ? "text-red-600 hover:text-red-700" : "text-gray-700",
      )}
    >
      {label}
    </button>
  );
}

function RowActions({ user, onAction }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function onDoc(e) {
      if (ref.current && !ref.current.contains(e.target)) setMenuOpen(false);
    }
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  const locked = userIsLocked(user);

  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" onClick={() => setMenuOpen((s) => !s)}>
        Actions ▾
      </Button>
      {menuOpen && (
        <div className="absolute right-0 z-50 mt-1 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
          <MenuItem label="Edit" onClick={() => onAction("edit", user)} />
          <MenuItem
            label="Reset Password"
            onClick={() => onAction("reset_pw", user)}
          />
          <MenuItem
            label="Reset 2FA / TOTP"
            onClick={() => onAction("reset_totp", user)}
          />
          {locked && (
            <MenuItem label="Unlock" onClick={() => onAction("unlock", user)} />
          )}
          {user.is_active ? (
            <MenuItem
              label="Deactivate"
              onClick={() => onAction("deactivate", user)}
            />
          ) : (
            <MenuItem
              label="Activate"
              onClick={() => onAction("activate", user)}
            />
          )}
          <MenuItem
            label="Resend Invite"
            onClick={() => onAction("resend_invite", user)}
          />
          <MenuItem
            label="Delete"
            tone="danger"
            onClick={() => onAction("delete", user)}
          />
        </div>
      )}
    </div>
  );
}

// =====================
// Drawer & Detail components
// =====================
function Drawer({ open, onClose, title, children }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex">
      <div className="flex-1 bg-black/30" onClick={onClose} />
      <div className="h-full w-full max-w-md bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 p-4">
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          <button
            className="text-gray-500 hover:text-gray-700"
            onClick={onClose}
            aria-label="Close"
          >
            &times;
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

function KeyVal({ k, v }) {
  return (
    <div className="grid grid-cols-3 gap-2 text-sm py-1">
      <div className="text-gray-500">{k}</div>
      <div className="col-span-2 text-gray-900 break-all">{v ?? "—"}</div>
    </div>
  );
}

function ActivityStatusBadge({ status }) {
  if (status === "success") return <Badge tone="green">Success</Badge>;
  if (status === "failed") return <Badge tone="red">Failed</Badge>;
  return <Badge tone="gray">Unknown</Badge>;
}

function UserDetail({ user, onAction, onClearHistory }) {
  const locked = userIsLocked(user);
  const isTemp = user.locked_until && new Date(user.locked_until) > new Date();

  let statusText = user.is_active ? "Active" : "Inactive";
  if (locked) statusText = "Locked (Perm)";
  if (isTemp) statusText = "Locked (Temp)";

  const [activity, setActivity] = useState([]);
  const [actLoading, setActLoading] = useState(false);
  const [actErr, setActErr] = useState("");
  const [limit, setLimit] = useState(50);
  const actAbortRef = useRef(null);

  const loadActivity = useCallback(async () => {
    try {
      actAbortRef.current?.abort?.();
    } catch {}
    const ctrl = new AbortController();
    actAbortRef.current = ctrl;

    setActLoading(true);
    setActErr("");
    try {
      const data = await API.getUserActivity(
        user.id,
        { limit },
        { signal: ctrl.signal },
      );
      const items = Array.isArray(data) ? data : data?.items || [];
      setActivity(items);
    } catch (e) {
      if (e?.name === "AbortError") return;
      setActErr(toUserMessage(e, "Failed to load activity."));
      setActivity([]);
    } finally {
      if (!ctrl.signal.aborted) setActLoading(false);
    }
  }, [user?.id, limit]);

  useEffect(() => {
    loadActivity();
    return () => {
      try {
        actAbortRef.current?.abort?.();
      } catch {}
    };
  }, [loadActivity]);

  return (
    <div className="space-y-4">
      <div>
        <div className="text-lg font-semibold text-gray-900">
          {user.full_name || "(no name)"}
        </div>
        <div className="text-sm text-gray-600">{user.email}</div>
      </div>

      <Divider />

      <div>
        <KeyVal k="Role" v={user.role} />
        <KeyVal k="Status" v={statusText} />
        {isTemp && (
          <KeyVal k="Locked Until" v={formatDate(user.locked_until)} />
        )}
        <KeyVal k="Failed attempts" v={user.failed_login_attempts ?? "—"} />
        <KeyVal k="2FA" v={user.is_totp_enabled ? "Enabled" : "Disabled"} />
        <KeyVal k="Provider" v={user.provider || "password"} />
        <KeyVal k="Last login" v={formatDate(user.last_login_at)} />
        <KeyVal k="Created" v={formatDate(user.created_at)} />
      </div>

      <Divider />

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-gray-900">
            Login Activity
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={String(limit)}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="w-28"
            >
              {[20, 50, 100, 200].map((n) => (
                <option key={n} value={String(n)}>
                  Last {n}
                </option>
              ))}
            </Select>

            <Button
              variant="secondary"
              onClick={loadActivity}
              disabled={actLoading}
            >
              {actLoading ? "Refreshing..." : "Refresh"}
            </Button>

            <Button
              variant="danger"
              onClick={onClearHistory}
              disabled={actLoading}
              title="Clear login history"
            >
              Clear
            </Button>
          </div>
        </div>

        {actErr ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {actErr}
          </div>
        ) : null}

        <div className="overflow-x-auto rounded-2xl border border-gray-200">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Time
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  IP
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Device
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 bg-white">
              {!actLoading && activity.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-4 text-sm text-gray-600">
                    No activity found.
                  </td>
                </tr>
              ) : null}

              {activity.map((a, idx) => {
                const s = activityStatusOf(a);
                return (
                  <tr key={idx} className="hover:bg-gray-50">
                    <td className="px-3 py-2 text-sm text-gray-700">
                      {formatDate(activityTimeOf(a))}
                    </td>
                    <td className="px-3 py-2">
                      <ActivityStatusBadge status={s} />
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-700">
                      {activityIpOf(a)}
                    </td>
                    <td className="px-3 py-2 text-sm text-gray-700">
                      <span className="line-clamp-2 break-all">
                        {activityUaOf(a)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="text-xs text-gray-500">
          Tip: Banyak “Failed” dari IP berbeda bisa jadi indikasi brute force.
        </div>
      </div>

      <Divider />

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => onAction("edit", user)}>
          Edit
        </Button>

        {locked ? (
          <Button variant="secondary" onClick={() => onAction("unlock", user)}>
            Unlock
          </Button>
        ) : user.is_active ? (
          <Button
            variant="secondary"
            onClick={() => onAction("deactivate", user)}
          >
            Deactivate
          </Button>
        ) : (
          <Button
            variant="secondary"
            onClick={() => onAction("activate", user)}
          >
            Activate
          </Button>
        )}

        <Button variant="secondary" onClick={() => onAction("reset_pw", user)}>
          Reset Password
        </Button>
        <Button
          variant="secondary"
          onClick={() => onAction("reset_totp", user)}
        >
          Reset 2FA
        </Button>
        <Button
          variant="secondary"
          onClick={() => onAction("resend_invite", user)}
        >
          Resend Invite
        </Button>
        <Button variant="danger" onClick={() => onAction("delete", user)}>
          Delete
        </Button>
      </div>
    </div>
  );
}

// =====================
// Add Tenant Modal
// =====================
function AddTenantModal({ open, onClose, onCreated }) {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) {
      setName("");
      setSlug("");
      setBusy(false);
      setErr("");
    }
  }, [open]);

  useEffect(() => {
    if (open && name && !slug) {
      const s = name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
      setSlug(s);
    }
  }, [open, name, slug]);

  if (!open) return null;

  async function doCreate(e) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await API.createTenant({ name: name.trim(), slug: slug.trim() });
      onCreated?.();
      onClose?.();
    } catch (e2) {
      setErr(toUserMessage(e2, "Failed to create tenant."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Add Tenant">
      <form onSubmit={doCreate} className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Name
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Taspen"
            required
            disabled={busy}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-gray-700">
            Slug (optional)
          </label>
          <Input
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="e.g. taspen"
            disabled={busy}
          />
          <div className="mt-1 text-xs text-gray-500">
            Lowercase, numbers and dashes only.
          </div>
        </div>
        {err && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-700">
            {err}
          </div>
        )}
        <div className="pt-1 flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            type="button"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Creating..." : "Create Tenant"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// =====================
// Main Page
// =====================
export default function UserManagement() {
  // Filters
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("-created_at");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);

  // Data
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [memberships, setMemberships] = useState({});

  // UI
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]);

  const [addOpen, setAddOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [activeUser, setActiveUser] = useState(null);
  const [editingUser, setEditingUser] = useState(null);

  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const [toast, setToast] = useState(null);

  const [tenants, setTenants] = useState([]);
  const [tenantsLoading, setTenantsLoading] = useState(false);
  const [addTenantOpen, setAddTenantOpen] = useState(false);

  // Abort controllers
  const listAbortRef = useRef(null);
  const membersAbortRef = useRef(null);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / size)),
    [total, size],
  );

  const showToast = useCallback((title, desc = "", tone = "success") => {
    setToast({ title, desc, tone });
    window.clearTimeout(showToast._t);
    showToast._t = window.setTimeout(() => setToast(null), 3000);
  }, []);
  // eslint-disable-next-line
  showToast._t = showToast._t || null;

  const loadTenants = useCallback(async () => {
    setTenantsLoading(true);
    try {
      const data = await API.listTenants({ page: 1, size: 500 });
      setTenants(data?.items || data?.data || []);
    } catch {
      // ignore (don’t block main UI)
    } finally {
      setTenantsLoading(false);
    }
  }, []);

  const loadUsers = useCallback(
    async (signal) => {
      const data = await API.listUsers(
        { page, size, q, sort, role, status },
        { signal },
      );
      const items = data?.items || data?.data || data?.rows || [];
      const totalCount = data?.total ?? data?.count ?? items.length ?? 0;
      return { items, totalCount };
    },
    [page, size, q, sort, role, status],
  );

  const loadMemberships = useCallback(async (users, signal) => {
    // Abortable, but we keep it tolerant (don’t fail whole page)
    const map = {};
    await Promise.all(
      (users || []).map(async (u) => {
        try {
          const ms = await API.membershipsByUser(u.id, { signal });
          map[u.id] = (ms?.items || ms || []).map((m) => ({
            name: m.tenant_name || m.name || m.tenant_slug,
            role: m.role,
          }));
        } catch {
          map[u.id] = null;
        }
      }),
    );
    return map;
  }, []);

  const load = useCallback(async () => {
    // Abort previous list request
    try {
      listAbortRef.current?.abort?.();
    } catch {}

    const ctrl = new AbortController();
    listAbortRef.current = ctrl;

    setLoading(true);
    setError("");

    try {
      const { items, totalCount } = await loadUsers(ctrl.signal);
      setRows(items);
      setTotal(totalCount);

      // memberships fetch (heavy) — abortable
      try {
        membersAbortRef.current?.abort?.();
      } catch {}
      const ctrl2 = new AbortController();
      membersAbortRef.current = ctrl2;

      const map = await loadMemberships(items, ctrl2.signal);
      setMemberships(map);
    } catch (e) {
      if (e?.name === "AbortError") return;
      setError(toUserMessage(e, "Gagal memuat users."));
    } finally {
      if (!ctrl.signal.aborted) setLoading(false);
    }
  }, [loadUsers, loadMemberships]);

  // Load tenants on mount
  useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  // Load on param changes EXCEPT q (debounced below)
  useEffect(() => {
    load();
    return () => {
      try {
        listAbortRef.current?.abort?.();
      } catch {}
      try {
        membersAbortRef.current?.abort?.();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, size, sort, role, status]);

  // Debounced search: auto reload when q changes
  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      load();
    }, 450);
    return () => clearTimeout(t);
  }, [q, load]);

  // Selection helpers
  const selectAllChecked = useCallback(
    () => selected.length > 0 && selected.length === rows.length,
    [selected, rows],
  );

  const toggleSelectAll = useCallback(() => {
    if (selectAllChecked()) setSelected([]);
    else setSelected(rows.map((r) => r.id));
  }, [rows, selectAllChecked]);

  const toggleSelect = useCallback((id) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  // Confirm runner
  const runConfirm = useCallback(async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      await confirm.action();
      setConfirm(null);
      await load();
    } catch (e) {
      showToast("Action failed", toUserMessage(e, "Aksi gagal."), "danger");
    } finally {
      setBusy(false);
    }
  }, [confirm, load, showToast]);

  // Bulk runner
  const runBulk = useCallback(
    async (action) => {
      if (selected.length === 0) return;
      setBusy(true);
      try {
        await API.bulkAction({ action, ids: selected });
        showToast(
          "Bulk action applied",
          `${action} to ${selected.length} user(s).`,
        );
        setSelected([]);
        await load();
      } catch (e) {
        showToast(
          "Bulk action failed",
          toUserMessage(e, "Bulk action gagal."),
          "danger",
        );
      } finally {
        setBusy(false);
      }
    },
    [selected, load, showToast],
  );

  // Status badge
  const renderStatusBadge = useCallback((u) => {
    if (userIsLocked(u)) return <Badge tone="yellow">Locked</Badge>;
    if (u.is_active) return <Badge tone="green">Active</Badge>;
    return <Badge tone="gray">Inactive</Badge>;
  }, []);

  // Row action dispatcher
  const handleRowAction = useCallback(
    async (type, user) => {
      if (type === "open") {
        setActiveUser(user);
        setDrawerOpen(true);
        return;
      }
      if (type === "edit") {
        setEditingUser(user);
        setEditOpen(true);
        return;
      }

      const setConfirmCommon = (cfg) =>
        setConfirm({
          title: cfg.title,
          description: cfg.description,
          confirmText: cfg.confirmText,
          tone: cfg.tone,
          action: cfg.action,
        });

      if (type === "reset_pw") {
        setConfirmCommon({
          title: "Reset password?",
          description: `We will generate a new temporary password for ${user.email}.`,
          confirmText: "Reset",
          tone: "danger",
          action: async () => {
            await API.resetPassword(user.id);
            showToast(
              "Password reset",
              `${user.email} will receive instructions.`,
            );
          },
        });
        return;
      }

      if (type === "reset_totp") {
        setConfirmCommon({
          title: "Reset 2FA / TOTP?",
          description: `This will invalidate the current TOTP secret for ${user.email}.`,
          confirmText: "Reset 2FA",
          tone: "danger",
          action: async () => {
            await API.resetTOTP(user.id);
            showToast(
              "2FA reset",
              `${user.email} must re-enroll on next login.`,
            );
          },
        });
        return;
      }

      if (type === "unlock") {
        setConfirmCommon({
          title: "Unlock user?",
          description: `This will reset failed login attempts for ${user.email}.`,
          confirmText: "Unlock",
          tone: "primary",
          action: async () => {
            await API.unlockUser(user.id);
            showToast("User unlocked", `${user.email} is unlocked.`);
          },
        });
        return;
      }

      if (type === "deactivate" || type === "activate") {
        const toActive = type === "activate";
        setConfirmCommon({
          title: `${toActive ? "Activate" : "Deactivate"} user?`,
          description: `${user.email} will be ${
            toActive ? "able" : "unable"
          } to sign in.`,
          confirmText: toActive ? "Activate" : "Deactivate",
          tone: "danger",
          action: async () => {
            await API.updateUser(user.id, { is_active: toActive });
            showToast(
              "User updated",
              `${user.email} is now ${toActive ? "active" : "inactive"}.`,
            );
          },
        });
        return;
      }

      if (type === "resend_invite") {
        setConfirmCommon({
          title: "Resend invite email?",
          description: `We will resend the invite email to ${user.email}.`,
          confirmText: "Resend",
          tone: "primary",
          action: async () => {
            await API.resendInvite(user.id);
            showToast("Invite sent", `${user.email} has been invited.`);
          },
        });
        return;
      }

      if (type === "delete") {
        setConfirmCommon({
          title: "Delete user?",
          description: `This will permanently remove ${user.email}. This cannot be undone.`,
          confirmText: "Delete",
          tone: "danger",
          action: async () => {
            await API.deleteUser(user.id);
            showToast("User deleted", `${user.email} removed.`);
          },
        });
        return;
      }
    },
    [showToast],
  );

  // Create / Edit handlers
  const onCreateUser = useCallback(
    async (payload) => {
      setBusy(true);
      try {
        const created = await API.createUser(payload);
        const newId = created?.id;

        if (newId) {
          try {
            await API.addMember({
              user_id: newId,
              role: payload.tenant_role || "analyst",
            });
          } catch (e) {
            showToast("User created, tenant assign failed", "", "danger");
          }
        }

        setAddOpen(false);
        showToast("User created", `${payload.email} added.`);
        setPage(1);
        await load();
      } catch (e) {
        showToast(
          "Failed to create user",
          toUserMessage(e, "Gagal membuat user."),
          "danger",
        );
      } finally {
        setBusy(false);
      }
    },
    [load, showToast],
  );

  const onEditUser = useCallback(
    async (payload) => {
      if (!editingUser) return;
      setBusy(true);
      try {
        await API.updateUser(editingUser.id, payload);

        try {
          await API.addMember({
            user_id: editingUser.id,
            role: payload.tenant_role || "analyst",
          });
        } catch (e) {
          showToast("Saved, but tenant assign failed", "", "danger");
        }

        setEditOpen(false);
        setEditingUser(null);
        showToast("User updated", `${payload.email || editingUser.email}`);
        await load();
      } catch (e) {
        showToast(
          "Failed to update user",
          toUserMessage(e, "Gagal update user."),
          "danger",
        );
      } finally {
        setBusy(false);
      }
    },
    [editingUser, load, showToast],
  );

  return (
    <div className="mx-auto max-w-7xl p-4 md:p-6">
      <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            User Management
          </h1>
          <p className="text-sm text-gray-500">
            Add, edit, and manage access for your workspace users.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setAddOpen(true)}>+ Add User</Button>
          <Button variant="secondary" onClick={() => setAddTenantOpen(true)}>
            + Add Tenant
          </Button>

          <Button
            variant="secondary"
            onClick={() => runBulk("deactivate")}
            disabled={selected.length === 0 || busy}
          >
            Deactivate Selected
          </Button>
          <Button
            variant="secondary"
            onClick={() => runBulk("activate")}
            disabled={selected.length === 0 || busy}
          >
            Activate Selected
          </Button>
          <Button
            variant="secondary"
            onClick={() => runBulk("unlock")}
            disabled={selected.length === 0 || busy}
          >
            Unlock Selected
          </Button>
          <Button
            variant="danger"
            onClick={() => runBulk("delete")}
            disabled={selected.length === 0 || busy}
          >
            Delete Selected
          </Button>
        </div>
      </header>

      {/* Filters */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <Input
            placeholder="Search by email or name..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        <Select
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All roles</option>
          {ROLE_OPTIONS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>

        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All status</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>

      {/* Table */}
      <div className="rounded-2xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 p-3">
          <div className="text-sm text-gray-700">
            {loading ? "Loading..." : `${total} user${total !== 1 ? "s" : ""}`}{" "}
            found
          </div>
          <div className="flex items-center gap-2">
            <Select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              <option value="-created_at">Newest</option>
              <option value="created_at">Oldest</option>
              <option value="email">Email A→Z</option>
              <option value="-email">Email Z→A</option>
              <option value="-last_login_at">Last login (desc)</option>
              <option value="last_login_at">Last login (asc)</option>
            </Select>

            <Select
              value={size}
              onChange={(e) => {
                setSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-3 py-2">
                  <input
                    type="checkbox"
                    checked={selectAllChecked()}
                    onChange={toggleSelectAll}
                  />
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  User
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Tenant
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Role
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Status
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  2FA
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Last Login
                </th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase tracking-wider">
                  Created
                </th>
                <th className="px-3 py-2" />
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-100 bg-white">
              {!loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-6">
                    <EmptyState
                      title="No users found"
                      description="Try changing your filters or add a new user."
                    />
                  </td>
                </tr>
              ) : null}

              {rows.map((u) => {
                const mem = memberships[u.id];
                return (
                  <tr
                    key={u.id}
                    className="hover:bg-gray-50/60 cursor-pointer"
                    onClick={() => handleRowAction("open", u)}
                  >
                    <td
                      className="px-3 py-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(u.id)}
                        onChange={() => toggleSelect(u.id)}
                      />
                    </td>

                    <td className="px-3 py-2">
                      <div className="flex flex-col">
                        <span className="text-sm font-medium text-gray-900">
                          {u.full_name || "(no name)"}
                        </span>
                        <span className="text-xs text-gray-600">{u.email}</span>
                      </div>
                    </td>

                    <td className="px-3 py-2">
                      {!mem || mem.length === 0 ? (
                        <span className="text-sm text-gray-500">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {mem.map((m, i) => (
                            <Badge
                              key={i}
                              tone="blue"
                              className="whitespace-nowrap"
                            >
                              {m.name}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-2">
                      <Badge tone="blue">{u.role || "viewer"}</Badge>
                    </td>

                    <td className="px-3 py-2">{renderStatusBadge(u)}</td>

                    <td className="px-3 py-2">
                      {u.is_totp_enabled ? (
                        <Badge tone="violet">Enabled</Badge>
                      ) : (
                        <Badge tone="gray">Disabled</Badge>
                      )}
                    </td>

                    <td className="px-3 py-2 text-sm text-gray-700">
                      {formatDate(u.last_login_at)}
                    </td>

                    <td className="px-3 py-2 text-sm text-gray-700">
                      {formatDate(u.created_at)}
                    </td>

                    <td
                      className="px-3 py-2 text-right"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <RowActions user={u} onAction={handleRowAction} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-gray-200 px-3 py-2 text-sm">
          <div className="text-gray-600">
            Page {page} of {totalPages}
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>

            <Button
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </Button>

            <div className="hidden items-center gap-1 sm:flex">
              <span className="text-gray-500">Jump:</span>
              <Input
                type="number"
                min={1}
                max={totalPages}
                className="w-20"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const n = Number(e.currentTarget.value);
                    if (!Number.isNaN(n))
                      setPage(Math.min(Math.max(1, n), totalPages));
                  }
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {error ? (
        <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      {/* Modals */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add User">
        <AddOrEditUserForm
          mode="add"
          onSubmit={onCreateUser}
          busy={busy}
          tenants={tenants}
        />
      </Modal>

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit User"
      >
        <AddOrEditUserForm
          mode="edit"
          initial={editingUser || {}}
          onSubmit={onEditUser}
          busy={busy}
          tenants={tenants}
        />
      </Modal>

      <AddTenantModal
        open={addTenantOpen}
        onClose={() => setAddTenantOpen(false)}
        onCreated={() => {
          loadTenants();
          showToast("Tenant created", "", "success");
        }}
      />

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="User Details"
      >
        {activeUser ? (
          <UserDetail
            user={activeUser}
            onAction={(t) => handleRowAction(t, activeUser)}
            onClearHistory={() => {
              setConfirm({
                title: "Clear login history?",
                description: `This will clear login history for ${activeUser.email}.`,
                confirmText: "Clear",
                tone: "danger",
                action: async () => {
                  await API.clearUserActivity(activeUser.id);
                  showToast(
                    "Login history cleared",
                    `${activeUser.email} history removed.`,
                  );
                },
              });
            }}
          />
        ) : (
          <div className="text-sm text-gray-600">No user selected.</div>
        )}
      </Drawer>

      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.title || "Confirm"}
      >
        <Confirm
          description={confirm?.description}
          confirmText={confirm?.confirmText || "Confirm"}
          tone={confirm?.tone || "danger"}
          onCancel={() => setConfirm(null)}
          onConfirm={runConfirm}
          busy={busy}
        />
      </Modal>

      {toast && (
        <div
          className={clsx(
            "fixed bottom-4 right-4 z-50 w-80 rounded-2xl p-4 shadow-xl",
            toast.tone === "danger"
              ? "bg-red-600 text-white"
              : "bg-gray-900 text-white",
          )}
        >
          <div className="text-sm font-semibold">{toast.title}</div>
          {toast.desc ? (
            <div className="mt-0.5 text-xs opacity-90">{toast.desc}</div>
          ) : null}
        </div>
      )}

      {tenantsLoading ? (
        <div className="mt-3 text-xs text-gray-500">Loading tenants…</div>
      ) : null}
    </div>
  );
}
