// =====================================================
// src/components/reports/ReportDetailDrawer.jsx (FULL FINAL)
// FIX: Drawer scroll works (flex-col + min-h-0 + overflow-y-auto)
// UI/UX improvements:
// - Sticky header: title + key chips + quick actions + Close
// - Summary cards
// - Primary indicator + Other indicators (collapsible)
// - Activity tabs: Reputation / Notifications
// - Advanced (collapsible) for Raw JSON
// - Field resolvers aligned with DB schema
// - Body scroll lock, ESC close, dynamic focus trap, copy toast
// =====================================================
import React, { useEffect, useMemo, useRef, useState } from "react";

export default function ReportDetailDrawer({
  open,
  data,
  onClose,
  onRerun,
  onResend,
}) {
  const titleId = "report-detail-title";

  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);

  const [activeTab, setActiveTab] = useState("reputation"); // "reputation" | "notifications"
  const [showIndicators, setShowIndicators] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const [toast, setToast] = useState({ show: false, msg: "" });
  const toastTimerRef = useRef(null);

  const [busyAction, setBusyAction] = useState(""); // "rerun" | "resend" | ""

  const id = data?.id;

  // Reset UI states when switching report or closing
  useEffect(() => {
    setActiveTab("reputation");
    setShowIndicators(false);
    setShowAdvanced(false);
    setShowRaw(false);
  }, [id, open]);

  // Lock body scroll when drawer open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  // ESC close + dynamic focus trap
  useEffect(() => {
    if (!open) return;

    const getFocusables = () => {
      const root = drawerRef.current;
      if (!root) return [];
      return Array.from(
        root.querySelectorAll(
          'a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => {
        const isDisabled =
          el.hasAttribute("disabled") ||
          el.getAttribute("aria-disabled") === "true";
        return !isDisabled;
      });
    };

    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
        return;
      }
      if (e.key !== "Tab") return;

      const focusables = getFocusables();
      if (!focusables.length) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);

    const focusables = getFocusables();
    (closeBtnRef.current || focusables[0])?.focus?.();

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Toast cleanup
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const disabledActions = data?._loading || !id || !!busyAction;

  // ---------- helpers ----------
  const fmtDate = (v) => {
    if (!v) return "-";
    try {
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) return String(v);
      return d.toLocaleString("id-ID", {
        timeZone: "Asia/Jakarta",
        hour12: false,
      });
    } catch {
      return String(v);
    }
  };

  const sevClass = (m) => {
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
  };

  const showToast = (msg) => {
    setToast({ show: true, msg });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast({ show: false, msg: "" });
    }, 1200);
  };

  const copy = async (txt) => {
    try {
      await navigator.clipboard.writeText(String(txt ?? ""));
      showToast("Copied");
    } catch {
      // no-op
    }
  };

  // ---------- Field resolvers (align with DB schema + possible API shapes) ----------
  const resolved = useMemo(() => {
    const pick = (...vals) => {
      for (const v of vals) {
        if (v == null) continue;
        if (typeof v === "string" && v.trim() === "") continue;
        return v;
      }
      return null;
    };

    const detail = data?.detail || null;

    const reportedAt = pick(
      data?.reportDate,
      data?.report_date,
      data?.reportedAt,
      data?.reported_at,
      data?.reportedDate,
      data?.reported_date,
      detail?.reportedAt,
      detail?.reported_at,
      detail?.reportedDate,
      detail?.reported_date,
      data?.createdAt,
      data?.created_at
    );

    const createdAt = pick(
      data?.createdAt,
      data?.created_at,
      detail?.created_at
    );
    const updatedAt = pick(
      data?.updatedAt,
      data?.updated_at,
      detail?.updated_at
    );

    const category = pick(
      data?.category,
      data?.category_raw,
      data?.categoryRaw,
      detail?.category,
      detail?.category_raw,
      "other"
    );

    const categoryRaw = pick(
      data?.category_raw,
      data?.categoryRaw,
      detail?.category_raw
    );

    const action = pick(
      data?.action,
      data?.action_primary,
      data?.actionPrimary,
      data?.action_raw,
      data?.actionRaw,
      detail?.action_primary,
      detail?.action_raw,
      "other"
    );

    const severity = pick(
      data?.severity,
      data?.severity_raw,
      data?.severityRaw,
      detail?.severity,
      detail?.severity_raw
    );

    const status = pick(
      data?.status,
      data?.status_raw,
      data?.statusRaw,
      detail?.status_raw
    );

    const provider = pick(data?.provider, detail?.provider);
    const country = pick(data?.country, detail?.country);

    const ip = pick(data?.ip, detail?.ip);
    const url = pick(data?.url, detail?.url);

    const hashFile = pick(
      data?.hash_file,
      data?.hashFile,
      data?.hash, // legacy
      detail?.hash_file,
      detail?.hashFile
    );

    const fileName = pick(
      data?.file_name,
      data?.fileName,
      detail?.file_name,
      detail?.fileName
    );

    const malwareName = pick(
      data?.malware_name,
      data?.malwareName,
      detail?.malware_name,
      detail?.malwareName
    );

    const targetHost = pick(
      data?.target_host,
      data?.targetHost,
      detail?.target_host,
      detail?.targetHost
    );

    const destIpRaw = pick(
      data?.dest_ip_raw,
      data?.destIpRaw,
      detail?.dest_ip_raw,
      detail?.destIpRaw
    );

    const urlRequestRaw = pick(
      data?.url_request_raw,
      data?.urlRequestRaw,
      detail?.url_request_raw,
      detail?.urlRequestRaw,
      detail?.urlRequest // legacy
    );

    const totalActivity = pick(
      data?.total_activity,
      data?.totalActivity,
      detail?.total_activity
    );

    const ticketCode = pick(
      data?.ticket_code,
      data?.ticketCode,
      detail?.ticket_code
    );

    const repStatus = pick(
      data?.rep_status,
      data?.repStatus,
      detail?.rep_status
    );
    const repUpdatedAt = pick(
      data?.rep_updated_at,
      data?.repUpdatedAt,
      detail?.rep_updated_at
    );

    // Primary indicator selection (order: IP -> URL -> Hash -> File -> Malware -> Target Host)
    const primaryIndicator = (() => {
      if (ip) return { label: "IP", value: ip };
      if (url) return { label: "URL", value: url };
      if (hashFile) return { label: "File Hash", value: hashFile };
      if (fileName) return { label: "File Name", value: fileName };
      if (malwareName) return { label: "Malware", value: malwareName };
      if (targetHost) return { label: "Target Host", value: targetHost };
      return null;
    })();

    const others = [];
    const pushOther = (label, value) => {
      if (!value) return;
      if (primaryIndicator?.label === label) return;
      if (primaryIndicator?.value === value) return;
      others.push({ label, value });
    };

    pushOther("IP", ip);
    pushOther("URL", url);
    pushOther("File Hash", hashFile);
    pushOther("File Name", fileName);
    pushOther("Malware", malwareName);
    pushOther("Target Host", targetHost);
    pushOther("Dest IP (Raw)", destIpRaw);
    pushOther("Request URL", urlRequestRaw);

    return {
      detail,
      reportedAt,
      createdAt,
      updatedAt,
      category,
      categoryRaw,
      action,
      severity,
      status,
      provider,
      country,
      totalActivity,
      ticketCode,
      repStatus,
      repUpdatedAt,
      primaryIndicator,
      otherIndicators: others,
      rawForDebug: { ...data, detail },
    };
  }, [data]);

  const runRerun = async () => {
    if (disabledActions) return;
    try {
      setBusyAction("rerun");
      await onRerun?.();
      showToast("Re-check started");
    } finally {
      setBusyAction("");
    }
  };

  const runResend = async () => {
    if (disabledActions) return;
    try {
      setBusyAction("resend");
      await onResend?.();
      showToast("Re-send started");
    } finally {
      setBusyAction("");
    }
  };

  const repChecks = Array.isArray(data?.reputation?.checks)
    ? data.reputation.checks
    : [];
  const notifs = Array.isArray(data?.notifications?.items)
    ? data.notifications.items
    : [];

  return (
    <div className={`fixed inset-0 z-50 ${open ? "" : "pointer-events-none"}`}>
      {/* Backdrop */}
      <div
        className={`absolute inset-0 bg-black/50 transition-opacity ${
          open ? "opacity-100" : "opacity-0"
        }`}
        onClick={() => onClose?.()}
      />

      {/* Drawer */}
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`absolute right-0 top-0 h-full w-full sm:w-[560px] bg-white dark:bg-neutral-950 shadow-xl transition-transform ${
          open ? "translate-x-0" : "translate-x-full"
        } flex flex-col`} // ✅ IMPORTANT: flex column for proper scrolling
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky header (shrink-0) */}
        <div className="sticky top-0 z-10 bg-white dark:bg-neutral-950 border-b border-gray-200 dark:border-neutral-800 shrink-0">
          <div className="p-4 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs opacity-60">Report Detail</div>
              <div id={titleId} className="font-semibold break-words">
                {data?.client || "-"} ·{" "}
                <span className="opacity-70">
                  {resolved.category || "other"}
                </span>
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2">
                {resolved.severity ? (
                  <span className={`token-pill ${sevClass(resolved.severity)}`}>
                    {String(resolved.severity).toUpperCase()}
                  </span>
                ) : null}

                {resolved.action ? (
                  <span className="token-pill sev-info">
                    {String(resolved.action)}
                  </span>
                ) : null}

                {resolved.ticketCode ? (
                  <span className="text-xs opacity-70">
                    Ticket:{" "}
                    <span className="font-mono">{resolved.ticketCode}</span>
                  </span>
                ) : null}
              </div>

              <div className="mt-1 text-xs opacity-60">
                Reported:{" "}
                <span className="opacity-80">
                  {fmtDate(resolved.reportedAt)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                className="text-xs px-2 py-1 rounded-md border disabled:opacity-40"
                onClick={runRerun}
                disabled={!!disabledActions}
                title={
                  disabledActions
                    ? "Data belum siap / sedang proses"
                    : "Re-check"
                }
              >
                {busyAction === "rerun" ? "Re-checking..." : "Re-check"}
              </button>

              <button
                type="button"
                className="text-xs px-2 py-1 rounded-md border disabled:opacity-40"
                onClick={runResend}
                disabled={!!disabledActions}
                title={
                  disabledActions
                    ? "Data belum siap / sedang proses"
                    : "Re-send"
                }
              >
                {busyAction === "resend" ? "Re-sending..." : "Re-send"}
              </button>

              <button
                ref={closeBtnRef}
                type="button"
                className="px-2 py-1 rounded-md border"
                onClick={() => onClose?.()}
              >
                Close
              </button>
            </div>
          </div>

          {data?._loading ? (
            <div className="px-4 pb-3 text-xs opacity-60">
              Loading details...
            </div>
          ) : null}
          {data?._error ? (
            <div className="px-4 pb-3 text-xs text-red-500">{data._error}</div>
          ) : null}
        </div>

        {/* ✅ Scrollable content (flex-1 + min-h-0 is the key) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          <Section title="Summary" subtitle="Quick overview for fast scanning">
            <div className="grid grid-cols-2 gap-3">
              <MiniCard
                label="Severity"
                value={
                  resolved.severity
                    ? String(resolved.severity).toUpperCase()
                    : "-"
                }
                pill={!!resolved.severity}
                pillClass={
                  resolved.severity ? sevClass(resolved.severity) : "sev-info"
                }
              />
              <MiniCard label="Action" value={resolved.action || "-"} />
              <MiniCard
                label="Total Activity"
                value={resolved.totalActivity ?? "-"}
              />
              <MiniCard
                label="Reputation"
                value={
                  resolved.repStatus ||
                  (repChecks.length ? "available" : "none")
                }
                hint={
                  resolved.repUpdatedAt
                    ? `Updated: ${fmtDate(resolved.repUpdatedAt)}`
                    : ""
                }
              />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              {resolved.status ? <KV k="Status" v={resolved.status} /> : null}
              {resolved.provider ? (
                <KV k="Provider" v={resolved.provider} />
              ) : null}
              {resolved.country ? (
                <KV k="Country" v={resolved.country} />
              ) : null}
              {resolved.createdAt ? (
                <KV k="Created" v={fmtDate(resolved.createdAt)} />
              ) : null}
              {resolved.updatedAt ? (
                <KV k="Updated" v={fmtDate(resolved.updatedAt)} />
              ) : null}
              {resolved.categoryRaw ? (
                <KV
                  k="Category Raw"
                  v={resolved.categoryRaw}
                  mono
                  onCopy={() => copy(resolved.categoryRaw)}
                />
              ) : null}
            </div>

            {data?.comment ? (
              <div className="mt-3 text-xs opacity-80 whitespace-pre-wrap break-words">
                {data.comment}
              </div>
            ) : null}

            {data?.analysis ? (
              <div className="mt-2 text-xs opacity-80 whitespace-pre-wrap break-words">
                {data.analysis}
              </div>
            ) : null}
          </Section>

          <Section
            title="Indicators"
            subtitle="Primary indicator is highlighted for quick action"
          >
            {resolved.primaryIndicator ? (
              <div className="rounded-xl border border-gray-200 dark:border-neutral-800 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] opacity-60">
                      Primary · {resolved.primaryIndicator.label}
                    </div>
                    <div className="mt-1 font-mono text-sm break-all">
                      {resolved.primaryIndicator.value}
                    </div>
                  </div>
                  <div className="shrink-0">
                    <button
                      type="button"
                      className="text-xs px-2 py-1 rounded-md border"
                      onClick={() => copy(resolved.primaryIndicator.value)}
                      title="Copy"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs opacity-60">
                No indicators were captured for this report.
              </div>
            )}

            {resolved.otherIndicators.length > 0 ? (
              <div className="mt-2">
                <button
                  type="button"
                  className="text-xs px-2 py-1 rounded-md border"
                  onClick={() => setShowIndicators((s) => !s)}
                  aria-expanded={showIndicators}
                >
                  {showIndicators ? "Hide" : "Show"} other indicators (
                  {resolved.otherIndicators.length})
                </button>

                {showIndicators ? (
                  <div className="mt-2 grid grid-cols-1 gap-2">
                    {resolved.otherIndicators.map((it, idx) => (
                      <KV
                        key={`${it.label}-${idx}`}
                        k={it.label}
                        v={it.value}
                        mono
                        onCopy={() => copy(it.value)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </Section>

          <Section title="Activity" subtitle="Checks & notifications timeline">
            <div className="flex items-center gap-2 mb-2">
              <TabButton
                active={activeTab === "reputation"}
                onClick={() => setActiveTab("reputation")}
              >
                Reputation ({repChecks.length})
              </TabButton>
              <TabButton
                active={activeTab === "notifications"}
                onClick={() => setActiveTab("notifications")}
              >
                Notifications ({notifs.length})
              </TabButton>
            </div>

            {activeTab === "reputation" ? (
              repChecks.length ? (
                <div className="space-y-2">
                  {repChecks.map((c, i) => (
                    <ActivityRow
                      key={i}
                      title={c.tool || c.source || c.vendor || "check"}
                      subtitle={`${c.status || "-"} · ${
                        c.result || c.message || "-"
                      }`}
                      time={fmtDate(c.timestamp || c.time || c.created_at)}
                    />
                  ))}
                </div>
              ) : (
                <EmptyHint>
                  No checks yet. Click <b>Re-check</b> to generate results.
                </EmptyHint>
              )
            ) : notifs.length ? (
              <div className="space-y-2">
                {notifs.map((n, i) => (
                  <ActivityRow
                    key={i}
                    title={n.channel || n.type || "notification"}
                    subtitle={`${n.status || "-"} · ${
                      n.messageId || n.message_id || "-"
                    }`}
                    time={fmtDate(n.timestamp || n.time || n.created_at)}
                  />
                ))}
              </div>
            ) : (
              <EmptyHint>No notifications were sent.</EmptyHint>
            )}
          </Section>

          <Section title="Advanced" subtitle="Troubleshooting (optional)">
            <button
              type="button"
              className="text-xs px-2 py-1 rounded-md border"
              onClick={() => setShowAdvanced((s) => !s)}
              aria-expanded={showAdvanced}
            >
              {showAdvanced ? "Hide" : "Show"} advanced
            </button>

            {showAdvanced ? (
              <div className="mt-2">
                <button
                  type="button"
                  className="text-xs px-2 py-1 rounded-md border mb-2"
                  onClick={() => setShowRaw((s) => !s)}
                  aria-expanded={showRaw}
                >
                  {showRaw ? "Hide" : "Show"} Raw JSON
                </button>

                {showRaw ? (
                  <pre className="bg-gray-50 dark:bg-neutral-900 p-2 rounded text-xs overflow-x-auto whitespace-pre-wrap break-words">
                    {JSON.stringify(resolved.rawForDebug, null, 2)}
                  </pre>
                ) : null}
              </div>
            ) : null}
          </Section>

          <div className="h-6" />
        </div>

        {/* Toast */}
        {toast.show ? (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full text-xs border bg-white/95 dark:bg-neutral-900/95 dark:border-neutral-800 shadow">
            {toast.msg}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// ----------------- UI pieces -----------------

function Section({ title, subtitle, children }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-2">
        <div className="font-semibold">{title}</div>
        {subtitle ? (
          <div className="text-[11px] opacity-60">{subtitle}</div>
        ) : null}
      </div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function MiniCard({ label, value, hint, pill, pillClass }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-neutral-800 p-3">
      <div className="text-[11px] opacity-60">{label}</div>
      <div className="mt-1 text-sm font-semibold break-words">
        {pill ? (
          <span className={`token-pill ${pillClass || ""}`}>{value}</span>
        ) : (
          value
        )}
      </div>
      {hint ? <div className="mt-1 text-[11px] opacity-60">{hint}</div> : null}
    </div>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      className={`text-xs px-2 py-1 rounded-md border ${
        active ? "bg-gray-100 dark:bg-neutral-800" : ""
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ActivityRow({ title, subtitle, time }) {
  return (
    <div className="text-xs flex items-center justify-between p-2 rounded border border-gray-200 dark:border-neutral-800">
      <div className="min-w-0">
        <div className="font-medium break-words">{title}</div>
        <div className="opacity-60 break-words">{subtitle}</div>
      </div>
      <div className="opacity-60 whitespace-nowrap">{time}</div>
    </div>
  );
}

function EmptyHint({ children }) {
  return <div className="text-xs opacity-60">{children}</div>;
}

function KV({ k, v, mono, onCopy }) {
  if (v == null || (typeof v === "string" && v.trim() === "")) return null;

  const content = mono ? (
    <code className="px-2 py-0.5 rounded bg-gray-100 dark:bg-neutral-900 break-all">
      {String(v)}
    </code>
  ) : (
    <span className="break-words">{String(v)}</span>
  );

  return (
    <div className="min-w-0">
      <div className="text-[11px] opacity-60">{k}</div>
      <div className="text-sm flex items-center gap-2">
        <span className="min-w-0">{content}</span>
        {onCopy ? (
          <button
            type="button"
            onClick={onCopy}
            className="text-[11px] px-2 py-0.5 rounded border"
            title="Copy"
          >
            Copy
          </button>
        ) : null}
      </div>
    </div>
  );
}
