// ============================================
// src/components/reports/KPIRow.jsx (FULL FINAL VERSION)
// ============================================
import React, { memo } from "react";

function formatDelta(n) {
  if (n == null) return null;
  const v = Number(n) || 0;
  const sign = v > 0 ? "+" : v < 0 ? "−" : "±";
  const arrow = v > 0 ? "▲" : v < 0 ? "▼" : "•";
  return `${arrow} ${sign}${Math.abs(v)}`;
}

const Item = memo(function Item({ title, value, sub, loading }) {
  return (
    <div className="card" aria-live="polite">
      <div className="card-body">
        <div className="text-xs opacity-60">{title}</div>
        <div className="text-2xl font-semibold min-h-[28px]">
          {loading ? (
            <span className="inline-block w-16 h-7 rounded-md animate-pulse bg-gray-200 dark:bg-neutral-800" />
          ) : (
            value ?? 0
          )}
        </div>
        {sub ? (
          <div className="text-xs opacity-70 mt-1 tabular-nums">{sub}</div>
        ) : null}
      </div>
    </div>
  );
});

export default function KPIRow({ data, loading, error }) {
  const k = data || {};
  const total = k.total ?? 0;
  const pendingReputation =
    k.pendingReputation ?? k.pending ?? k.pending_reputation ?? 0;
  const sentToday = k.sentToday ?? k.sent_today ?? 0;
  const failedSends = k.failedSends ?? k.failed ?? k.failed_sends ?? 0;

  const totalDelta =
    k.totalDelta ?? k.delta_total ?? k.total_delta ?? undefined;
  const pendingDelta =
    k.pendingDelta ?? k.delta_pending ?? k.pending_delta ?? undefined;
  const sentDelta = k.sentDelta ?? k.delta_sent ?? k.sent_delta ?? undefined;
  const failedDelta =
    k.failedDelta ?? k.delta_failed ?? k.failed_delta ?? undefined;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Item
          title="Total Reports"
          value={total}
          sub={formatDelta(totalDelta)}
          loading={loading}
        />
        <Item
          title="Pending Reputation"
          value={pendingReputation}
          sub={formatDelta(pendingDelta)}
          loading={loading}
        />
        <Item
          title="Sent Today"
          value={sentToday}
          sub={formatDelta(sentDelta)}
          loading={loading}
        />
        <Item
          title="Failed Sends"
          value={failedSends}
          sub={formatDelta(failedDelta)}
          loading={loading}
        />
      </div>
      {error ? (
        <div className="text-xs text-red-500/90">
          KPI gagal dimuat: <span className="opacity-80">{String(error)}</span>
        </div>
      ) : null}
    </div>
  );
}
