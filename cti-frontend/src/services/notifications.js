// =======================================
// File: src/services/notifications.js
// FINAL — Notifications API + SSE Client (auto-refresh, auto-reconnect)
// - Uses GET/POST from ./api (auth + X-Tenant).
// - SSE: credentials-based EventSource (no token in URL).
//   refresh with cookie-based refreshAccessToken() on disconnect.
// =======================================

import { GET, POST, API_BASE as _API_BASE, AUTH_SHUTDOWN_EVENT } from "./api";
import { refreshAccessToken } from "./auth";

// ---------- REST helpers ----------
export function listNotifications({
  status = "unread",
  limit = 50,
  offset = 0,
} = {}) {
  return GET("/api/notifications", { status, limit, offset });
}
export function getCounts() {
  return GET("/api/notifications/counts");
}
export function listRecent(limit = 10) {
  return GET("/api/notifications/recent", { limit });
}
export function markRead(ids) {
  return POST("/api/notifications/mark-read", { ids });
}
export function markAllRead() {
  return POST("/api/notifications/mark-all-read");
}
export function createTestNotification(payload = {}) {
  return POST("/api/notifications/test", payload);
}
export function sendTestEmail() {
  return POST("/api/notifications/email/test");
}

// ---------- SSE helpers ----------
function _baseURL() {
  return String(_API_BASE || "").replace(/\/+$/, "");
}

function _joinBase(path) {
  const b = _baseURL();
  let p = String(path || "");
  if (!p.startsWith("/")) p = `/${p}`;

  if (!b) return p;

  // Deduplicate if base ends with "/api" and path begins with "/api"
  if (b.endsWith("/api") && p.startsWith("/api/")) p = p.slice(4);
  return `${b}${p}`;
}

/**
 * Open SSE stream untuk user sekarang.
 * onEvent(payload) menerima:
 *  - server default events (JSON)
 *  - { type: 'counts', ... } dari named event "counts"
 */
export function connectNotificationStream({ onEvent, onError } = {}) {
  let es = null;
  let closed = false;
  let reconnectTimer = null;

  let backoff = 1000;
  const backoffMax = 15000;

  const notifyError = (err) => {
    try {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    } catch {
      /* noop */
    }
  };

  const connect = async () => {
    if (closed) return;

    const url = _joinBase("/api/notifications/stream");

    try {
      es?.close?.();
    } catch {
      /* noop */
    }

    try {
      es = new EventSource(url, { withCredentials: true });
    } catch (e) {
      notifyError(e);
      if (!closed) {
        reconnectTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, backoffMax);
      }
      return;
    }

    es.onopen = () => {
      backoff = 1000;
    };

    es.onmessage = (e) => {
      if (!e?.data) return;
      try {
        const payload = JSON.parse(e.data);
        onEvent?.(payload);
      } catch {
        /* ignore invalid JSON */
      }
    };

    es.addEventListener("counts", (e) => {
      try {
        const cnt = JSON.parse(e.data || "{}");
        onEvent?.({ type: "counts", ...cnt });
      } catch {
        /* ignore */
      }
    });

    es.onerror = async (err) => {
      try {
        es?.close?.();
      } catch {
        /* noop */
      }

      // refresh token once per disconnect wave
      if (!closed) {
        try {
          await refreshAccessToken();
        } catch {
          /* ignore */
        }
      }

      if (!closed) {
        reconnectTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, backoffMax);
      }

      notifyError(err || "SSE disconnected; reconnecting...");
    };
  };

  const onAuthShutdown = () => {
    closed = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      es?.close?.();
    } catch {
      /* noop */
    }
  };

  try {
    if (typeof window !== "undefined") {
      window.addEventListener(AUTH_SHUTDOWN_EVENT, onAuthShutdown);
    }
  } catch {
    /* noop */
  }

  connect();

  return () => {
    closed = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      if (typeof window !== "undefined") {
        window.removeEventListener(AUTH_SHUTDOWN_EVENT, onAuthShutdown);
      }
    } catch {
      /* noop */
    }
    try {
      es?.close?.();
    } catch {
      /* noop */
    }
  };
}

const notifications = {
  list: listNotifications,
  counts: getCounts,
  recent: listRecent,
  markRead,
  markAllRead,
  createTest: createTestNotification,
  sendTestEmail,
  connectStream: connectNotificationStream,
};

export default notifications;
