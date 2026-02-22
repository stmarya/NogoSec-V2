// =====================================================
// src/components/reports/ReportDetailDrawer.jsx (FINAL)
// =====================================================
import React, { useEffect } from "react";

export default function ReportDetailDrawer({
  open,
  data,
  onClose,
  onRerun,
  onResend,
}) {
  useEffect(() => {
    const onEsc = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    if (open) window.addEventListener("keydown", onEsc);
    else window.removeEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [open, onClose]);

  return (
    <div className={`fixed inset-0 z-50 ${open ? "" : "pointer-events-none"}`}>
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity ${
          open ? "opacity-100" : "opacity-0"
        }`}
        onClick={onClose}
      />
      <div
        className={`absolute right-0 top-0 h-full w-full sm:w-[560px] bg-white dark:bg-neutral-950 shadow-xl transition-transform ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="p-4 border-b border-gray-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <div className="text-xs opacity-60">Report Detail</div>
            <div className="font-semibold">
              {data?.client} ·{" "}
              <span className="opacity-70">{data?.category}</span>
            </div>
          </div>
          <button className="px-2 py-1 rounded-md border" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto h-[calc(100%-56px)]">
          {data?._loading && (
            <div className="text-sm opacity-60">Loading details...</div>
          )}
          {data?._error && (
            <div className="text-sm text-red-500">{data._error}</div>
          )}

          <Section title="Overview">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <KV k="Report Date" v={fmtDate(data?.reportDate)} />
              <KV k="Status" v={data?.status} />
              <KV k="Action" v={data?.action} />
              <KV k="Severity" v={data?.severity} badge />
              <KV k="Provider" v={data?.provider || "-"} />
              <KV k="Country" v={data?.country || "-"} />
            </div>
            <div className="mt-2 text-xs opacity-80 whitespace-pre-wrap">
              {data?.comment}
            </div>
          </Section>

          <Section title="Indicators">
            <div className="grid grid-cols-3 gap-2 text-sm">
              <KV k="IP" v={data?.ip || "-"} mono />
              <KV k="URL" v={data?.url || "-"} mono />
              <KV k="Hash" v={data?.hash || "-"} mono />
            </div>
            {!!data?.detail?.destinationIps?.length && (
              <div className="mt-2">
                <div className="text-xs opacity-60 mb-1">Destination IPs</div>
                <div className="flex flex-wrap gap-1">
                  {data.detail.destinationIps.map((x, i) => (
                    <code
                      key={i}
                      className="px-2 py-0.5 rounded bg-gray-100 dark:bg-neutral-900 text-xs"
                    >
                      {x}
                    </code>
                  ))}
                </div>
              </div>
            )}
            {data?.detail?.urlRequest && (
              <div className="mt-2 text-xs">
                <div className="opacity-60 mb-1">URL Request</div>
                <code className="px-2 py-1 rounded bg-gray-100 dark:bg-neutral-900">
                  {data.detail.urlRequest}
                </code>
              </div>
            )}
          </Section>

          <Section title="Reputation">
            {Array.isArray(data?.reputation?.checks) &&
            data.reputation.checks.length > 0 ? (
              <div className="space-y-2">
                {data.reputation.checks.map((c, i) => (
                  <div
                    key={i}
                    className="text-xs flex items-center justify-between p-2 rounded border border-gray-200 dark:border-neutral-800"
                  >
                    <div>
                      <div className="font-medium">{c.tool}</div>
                      <div className="opacity-60">
                        {c.status} · {c.result || "-"}
                      </div>
                    </div>
                    <div className="opacity-60">{fmtDate(c.timestamp)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs opacity-60">
                No reputation checks yet.
              </div>
            )}
            <div className="flex items-center gap-2 mt-2">
              <button
                className="text-xs px-2 py-1 rounded-md border"
                onClick={onRerun}
              >
                Re-check All
              </button>
            </div>
          </Section>

          <Section title="Notifications">
            {Array.isArray(data?.notifications?.items) &&
            data.notifications.items.length > 0 ? (
              <div className="space-y-2">
                {data.notifications.items.map((n, i) => (
                  <div
                    key={i}
                    className="text-xs flex items-center justify-between p-2 rounded border border-gray-200 dark:border-neutral-800"
                  >
                    <div>
                      <div className="font-medium">{n.channel}</div>
                      <div className="opacity-60">
                        {n.status} · {n.messageId || "-"}
                      </div>
                    </div>
                    <div className="opacity-60">{fmtDate(n.timestamp)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs opacity-60">No notifications yet.</div>
            )}
            <div className="flex items-center gap-2 mt-2">
              <button
                className="text-xs px-2 py-1 rounded-md border"
                onClick={onResend}
              >
                Re-send
              </button>
            </div>
          </Section>

          {!!data?.detail && (
            <Section title="Raw JSON">
              <pre className="bg-gray-50 dark:bg-neutral-900 p-2 rounded text-xs overflow-x-auto">
                {JSON.stringify(data.detail, null, 2)}
              </pre>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <div>
      <div className="font-semibold mb-2">{title}</div>
      {children}
    </div>
  );
}

function KV({ k, v, mono, badge }) {
  const content = badge ? (
    <Severity v={v} />
  ) : mono ? (
    <code className="px-2 py-0.5 rounded bg-gray-100 dark:bg-neutral-900">
      {v || "-"}
    </code>
  ) : (
    v || "-"
  );
  return (
    <div>
      <div className="text-[11px] opacity-60">{k}</div>
      <div className="text-sm">{content}</div>
    </div>
  );
}

function Severity({ v }) {
  return (
    <span className={`token-pill ${sevClass(v)}`}>
      {String(v || "-").toUpperCase()}
    </span>
  );
}
function sevClass(m) {
  m = String(m || "").toUpperCase();
  return m === "CRITICAL"
    ? "sev-critical"
    : m === "HIGH"
    ? "sev-high"
    : m === "MEDIUM"
    ? "sev-medium"
    : m === "LOW"
    ? "sev-low"
    : "sev-info";
}
function fmtDate(v) {
  if (!v) return "-";
  try {
    const d = new Date(v);
    return d.toLocaleString();
  } catch {
    return String(v);
  }
}
