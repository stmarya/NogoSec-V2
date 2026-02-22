// src/pages/Notifications.jsx
import React, { useEffect, useMemo, useState } from "react";
import {
  listNotifications,
  markRead,
  markAllRead,
  createTestNotification,
} from "../services/notifications";

function dedupeNotifications(items) {
  if (!Array.isArray(items)) return [];
  const byId = new Map();
  for (const item of items) {
    const idKey = item?.id != null ? String(item.id) : "";
    const fallbackKey = `${item?.created_at || ""}|${item?.title || ""}|${item?.message || ""}`;
    const key = idKey || fallbackKey;
    if (!key) continue;

    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, item);
      continue;
    }

    const existingTs = Date.parse(existing?.created_at || "") || 0;
    const currentTs = Date.parse(item?.created_at || "") || 0;
    if (currentTs >= existingTs) byId.set(key, item);
  }
  return Array.from(byId.values());
}

function Badge({ children }) {
  return (
    <span className="inline-block px-2 py-0.5 text-xs rounded-full bg-gray-100 dark:bg-gray-800">
      {children}
    </span>
  );
}

function LevelPill({ level }) {
  const cls =
    level === "error"
      ? "bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
      : level === "warning"
        ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
        : "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300";
  return (
    <span className={`inline-block px-2 py-0.5 text-xs rounded-full ${cls}`}>
      {level}
    </span>
  );
}

function Toolbar({
  status,
  setStatus,
  selectedIds,
  onMarkSelected,
  onMarkAll,
  onSendTest,
  loading,
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-center gap-2">
        <button
          className={`px-3 py-1.5 rounded-lg text-sm ${
            status === "unread"
              ? "bg-gray-800 text-white dark:bg-white dark:text-gray-800"
              : "bg-gray-100 dark:bg-gray-800"
          }`}
          onClick={() => setStatus("unread")}
          disabled={loading}
        >
          Unread
        </button>
        <button
          className={`px-3 py-1.5 rounded-lg text-sm ${
            status === "all"
              ? "bg-gray-800 text-white dark:bg-white dark:text-gray-800"
              : "bg-gray-100 dark:bg-gray-800"
          }`}
          onClick={() => setStatus("all")}
          disabled={loading}
        >
          All
        </button>
      </div>
      <div className="flex items-center gap-2">
        <button
          className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm disabled:opacity-50"
          onClick={onMarkSelected}
          disabled={!selectedIds.length || loading}
          title={
            selectedIds.length
              ? "Mark selected as read"
              : "Select notifications first"
          }
        >
          Mark selected read
        </button>
        <button
          className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm disabled:opacity-50"
          onClick={onMarkAll}
          disabled={loading}
          title="Mark all unread as read"
        >
          Mark all read
        </button>
        <button
          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-sm disabled:opacity-50"
          onClick={onSendTest}
          disabled={loading}
          title="Send a test notification"
        >
          Send test
        </button>
      </div>
    </div>
  );
}

export default function NotificationsPage() {
  const [status, setStatus] = useState("unread");
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState(false);

  const selectedIds = useMemo(
    () =>
      Object.entries(selected)
        .filter(([, v]) => !!v)
        .map(([k]) => Number(k)),
    [selected],
  );

  async function load() {
    setLoading(true);
    try {
      const data = await listNotifications({ status, limit: 100 });
      const normalized = dedupeNotifications(data || []);
      setItems(normalized);
      // bersihkan pilihan yang tidak ada
      setSelected((prev) => {
        const next = { ...prev };
        for (const k of Object.keys(next)) {
          if (!normalized.find((d) => String(d.id) === String(k))) {
            delete next[k];
          }
        }
        return next;
      });
    } catch (e) {
      console.error(e);
      alert(e.message || "Failed to load notifications");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const toggleSel = (id) =>
    setSelected((prev) => ({ ...prev, [id]: !prev[id] }));

  async function onMarkSelected() {
    try {
      setLoading(true);
      await markRead(selectedIds);
      setSelected({});
      await load();
    } catch (e) {
      alert(e.message || "Failed to mark read");
    } finally {
      setLoading(false);
    }
  }

  async function onMarkAll() {
    try {
      setLoading(true);
      await markAllRead();
      await load();
    } catch (e) {
      alert(e.message || "Failed to mark all read");
    } finally {
      setLoading(false);
    }
  }

  async function onSendTest() {
    try {
      setLoading(true);
      await createTestNotification({
        category: "security",
        level: "info",
        title: "Welcome to Notifications",
        message: "This is a test in-app notification. 🎉",
        meta: { source: "manual-test" },
      });
      // auto switch ke Unread agar kelihatan
      setStatus("unread");
      await load();
    } catch (e) {
      alert(e.message || "Failed to send test notification");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="px-4 sm:px-6 lg:px-8 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-gray-800 dark:text-gray-100">
          Notifications
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Lihat notifikasi in-app Anda, tandai sudah dibaca, dan kirim
          notifikasi uji.
        </p>
      </div>

      <Toolbar
        status={status}
        setStatus={setStatus}
        selectedIds={selectedIds}
        onMarkSelected={onMarkSelected}
        onMarkAll={onMarkAll}
        onSendTest={onSendTest}
        loading={loading}
      />

      <div className="rounded-2xl border border-gray-200/70 dark:border-gray-800 overflow-hidden">
        {items.length === 0 ? (
          <div className="p-6 text-sm text-gray-500">No notifications.</div>
        ) : (
          <ul className="divide-y divide-gray-200/70 dark:divide-gray-800">
            {items.map((n, idx) => (
              <li
                key={`${n.id ?? "n"}-${n.created_at ?? ""}-${idx}`}
                className="p-4"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={!!selected[n.id]}
                    onChange={() => toggleSel(n.id)}
                    className="mt-1 h-4 w-4"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="text-sm font-semibold truncate">
                        {n.title}
                      </div>
                      <Badge>{n.category}</Badge>
                      <LevelPill level={n.level} />
                      {!n.read_at && <Badge>unread</Badge>}
                    </div>
                    <div className="text-sm text-gray-700 dark:text-gray-300 mt-1">
                      {n.message}
                    </div>
                    <div className="text-xs text-gray-500 mt-1">
                      {new Date(n.created_at).toUTCString()}
                    </div>
                  </div>
                  {!n.read_at && (
                    <button
                      className="px-2 py-1 rounded bg-gray-100 dark:bg-gray-800 text-xs"
                      onClick={async () => {
                        try {
                          await markRead([n.id]);
                          await load();
                        } catch (e) {
                          alert(e.message || "Failed to mark read");
                        }
                      }}
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
