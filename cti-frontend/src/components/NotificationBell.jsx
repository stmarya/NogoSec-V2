// src/components/NotificationBell.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  connectNotificationStream,
  getCounts,
  listRecent,
  markRead,
} from "../services/notifications";

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState({ total: 0, unread: 0 });
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const popRef = useRef(null);
  const streamCloseRef = useRef(null);
  const pollRef = useRef(null);

  // ---------- helpers ----------
  async function refreshCounts() {
    try {
      const c = await getCounts();
      setCounts({ total: c?.total || 0, unread: c?.unread || 0 });
    } catch {
      /* noop */
    }
  }

  async function refreshRecent() {
    try {
      setLoading(true);
      const data = await listRecent(10);
      setItems(Array.isArray(data) ? data : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }

  function startPolling() {
    if (pollRef.current) return;
    pollRef.current = setInterval(refreshCounts, 30000);
  }

  function stopPolling() {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  // ---------- SSE ----------
  useEffect(() => {
    // always have polling as baseline (safe)
    refreshCounts();
    startPolling();

    // close old stream instance
    if (streamCloseRef.current) {
      try {
        streamCloseRef.current();
      } catch {
        /* noop */
      }
      streamCloseRef.current = null;
    }
    streamCloseRef.current = connectNotificationStream({
      onEvent: (data) => {
        if (!data || typeof data !== "object") return;

        if (data.type === "hello") {
          if (data.counts) setCounts(data.counts);
          if (Array.isArray(data.recent)) setItems(data.recent);
          return;
        }

        if (data.type === "new" && data.item) {
          setItems((prev) =>
            [data.item, ...(Array.isArray(prev) ? prev : [])].slice(0, 10),
          );
          setCounts((c) => ({
            ...c,
            unread: Math.max(0, (c.unread || 0) + 1),
            total: (c.total || 0) + 1,
          }));
          return;
        }

        if (data.type === "counts") {
          refreshCounts();
          return;
        }

        if (data.type === "read_update" && Array.isArray(data.ids)) {
          setItems((prev) =>
            (Array.isArray(prev) ? prev : []).map((x) =>
              data.ids.includes(x.id)
                ? { ...x, read_at: new Date().toISOString() }
                : x,
            ),
          );
          refreshCounts();
          return;
        }

        if (data.type === "read_all") {
          setItems((prev) =>
            (Array.isArray(prev) ? prev : []).map((x) =>
              x.read_at ? x : { ...x, read_at: new Date().toISOString() },
            ),
          );
          refreshCounts();
        }
      },
      onError: () => {
        // keep polling as baseline fallback
      },
    });

    return () => {
      try {
        streamCloseRef.current?.();
      } catch {
        /* noop */
      }
      streamCloseRef.current = null;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // close panel saat klik di luar
  useEffect(() => {
    function onDocClick(e) {
      if (!open) return;
      if (popRef.current && !popRef.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const badge = useMemo(() => {
    const n = counts.unread || 0;
    if (n <= 0) return null;
    return (
      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center">
        {n > 99 ? "99+" : n}
      </span>
    );
  }, [counts]);

  return (
    <div className="relative" ref={popRef}>
      <button
        type="button"
        onClick={async () => {
          setOpen((v) => !v);
          if (!open) await refreshRecent();
        }}
        className="relative inline-flex items-center justify-center w-10 h-10 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition"
        title="Notifications"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="w-5 h-5 text-zinc-700 dark:text-zinc-200"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
        >
          <path
            strokeWidth="1.5"
            d="M14 17h-8a2 2 0 0 1-2-2v-3a6 6 0 0 1 12 0v3a2 2 0 0 1-2 2z"
          />
          <path strokeWidth="1.5" d="M6 17v1a3 3 0 0 0 6 0v-1" />
        </svg>
        {badge}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[420px] max-w-[90vw] rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xl p-2">
          <div className="px-2 py-1.5 flex items-center justify-between">
            <div className="text-sm font-semibold">Notifications</div>
            <a
              href="/notifications"
              className="text-xs text-blue-600 hover:underline"
            >
              View all
            </a>
          </div>

          <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
            {loading ? (
              <div className="p-4 text-sm text-zinc-500">Loading…</div>
            ) : items.length === 0 ? (
              <div className="p-4 text-sm text-zinc-500">No notifications.</div>
            ) : (
              items.map((n) => (
                <div key={n.id} className="p-3 flex items-start gap-3">
                  <div className="mt-1">
                    {!n.read_at ? (
                      <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    ) : (
                      <span className="inline-block h-2.5 w-2.5 rounded-full bg-zinc-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">
                      {n.title}
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5 truncate">
                      {n.message}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {new Date(n.created_at).toUTCString()}
                    </div>
                  </div>
                  {!n.read_at && (
                    <button
                      className="text-xs px-2 py-1 rounded bg-zinc-100 dark:bg-zinc-800"
                      onClick={async () => {
                        try {
                          await markRead([n.id]);
                        } catch {}
                      }}
                    >
                      Mark
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
