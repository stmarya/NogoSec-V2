/* @refresh skip */
import React, { useEffect, useMemo, useState } from "react";
import { fetchLeakSecret } from "../../services/leaks"; // gunakan service, bukan fetch hard-coded

/* inline icons (tanpa dependency) */
const CloseIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    {...props}
  >
    <path strokeWidth="2" strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const ExternalIcon = (props) => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    {...props}
  >
    <path
      strokeWidth="2"
      strokeLinecap="round"
      d="M14 3h7v7M10 14L21 3M5 12v7h7"
    />
  </svg>
);

/* utils */
const cls = (...a) => a.filter(Boolean).join(" ");
const fmtDT = (v) => {
  try {
    return v ? new Date(v).toLocaleString() : "—";
  } catch {
    return String(v || "—");
  }
};
const sevColor = (s) => {
  const L = String(s || "").toUpperCase();
  return L === "CRITICAL"
    ? "bg-cyan-600/15 text-cyan-700"
    : L === "HIGH"
    ? "bg-yellow-500/20 text-yellow-700"
    : L === "MEDIUM"
    ? "bg-orange-600/15 text-orange-700"
    : L === "LOW"
    ? "bg-rose-600/15 text-rose-700"
    : "bg-slate-500/15 text-slate-600";
};
const ensureHttp = (u) =>
  !u ? "" : /^https?:\/\//i.test(u) ? u : "http://" + u;
const toUpperSafe = (s) => (s ? String(s).toUpperCase() : s);

function normalizeAttributes(attrs) {
  if (!attrs) return {};
  if (typeof attrs === "string") {
    try {
      return JSON.parse(attrs);
    } catch {
      return { raw: attrs };
    }
  }
  return attrs;
}
function buildUrl(host, path) {
  if (!host && !path) return "";
  let p = path || "";
  if (p && !p.startsWith("/")) p = "/" + p;
  return `https://${host || ""}${p}`;
}
function CopyBtn({ text, className }) {
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(String(text ?? ""));
    } catch {}
  };
  return (
    <button
      onClick={onCopy}
      className={cls(
        "text-xs px-2 py-0.5 rounded border hover:bg-slate-100 dark:hover:bg-slate-800",
        className
      )}
    >
      Copy
    </button>
  );
}
/* aman untuk object/array/boolean */
function toDisplayString(v) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v))
    return v
      .map((x) => (typeof x === "string" ? x : JSON.stringify(x)))
      .join(", ");
  if (v && typeof v === "object") {
    if (v.url || v.href) return String(v.url || v.href);
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}
function KV({ k, v, copy = true, link = false }) {
  const text = toDisplayString(v);
  if (link && text !== "—") {
    const href = ensureHttp(text);
    return (
      <div className="flex justify-between gap-3 py-1">
        <div className="text-slate-500">{k}</div>
        <div className="text-right">
          <a
            className="text-blue-600 underline break-all"
            href={href}
            target="_blank"
            rel="noreferrer"
          >
            {text}
          </a>
        </div>
      </div>
    );
  }
  return (
    <div className="flex justify-between gap-3 py-1">
      <div className="text-slate-500">{k}</div>
      <div className="text-right break-all">
        {text}{" "}
        {copy && text !== "—" ? <CopyBtn text={text} className="ml-2" /> : null}
      </div>
    </div>
  );
}

export default function LeakDetailDrawer({
  open,
  onClose,
  leak,
  onNotifyWhatsApp,
  onNotifyTelegram,
  onCreateTicket,
  onStatusChange,
}) {
  /* esc to close */
  useEffect(() => {
    const f = (e) => e.key === "Escape" && onClose?.();
    if (open) window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [open, onClose]);

  /* auto-fetch secret (plaintext) saat drawer dibuka jika password tidak ada di row */
  const [secret, setSecret] = useState(null);
  const [secretErr, setSecretErr] = useState(null);
  useEffect(() => {
    let aborted = false;
    async function loadSecret() {
      try {
        if (!open || !leak?.id) return;
        // jika row sudah punya password/plain, tidak perlu fetch
        if (leak.password || leak.password_plain || leak.password_value) return;
        const data = await fetchLeakSecret(leak.id);
        if (!aborted) setSecret(data || {});
      } catch (e) {
        if (!aborted) setSecretErr(String(e?.message || e));
      }
    }
    loadSecret();
    return () => {
      aborted = true;
    };
  }, [
    open,
    leak?.id,
    leak?.password,
    leak?.password_plain,
    leak?.password_value,
  ]);

  /* NORMALISASI FIELD & alias */
  const attrs = useMemo(() => normalizeAttributes(leak?.attributes), [leak]);

  const id = leak?.id ?? leak?.ID ?? leak?.record_id;
  const resourceKind = leak?.resource_kind ?? attrs?.resource_kind;
  const platform = leak?.platform ?? attrs?.platform ?? leak?.resource_kind;

  let domain =
    leak?.domain ?? leak?.breach ?? leak?.breach_title ?? attrs?.domain;

  let url = leak?.url ?? leak?.URL ?? attrs?.url;
  const pathFromAttr = attrs?.path || attrs?.url_path || attrs?.endpoint;
  if (!url && (domain || pathFromAttr)) url = buildUrl(domain, pathFromAttr);
  if (!domain && url) {
    try {
      domain = new URL(ensureHttp(url)).hostname;
    } catch {}
  }

  const firstIdentity = Array.isArray(leak?.identities)
    ? leak.identities[0]
    : null;
  let identityType =
    leak?.identity_type ??
    firstIdentity?.type ??
    attrs?.identity_type ??
    leak?.IdentityType;

  let identityPlain =
    secret?.identity ??
    leak?.identity_plain ??
    leak?.identity ??
    leak?.Identity ??
    firstIdentity?.value ??
    attrs?.identity;

  const identityMasked =
    leak?.identity_masked ??
    leak?.identity_mask ??
    firstIdentity?.masked ??
    attrs?.identity_masked ??
    leak?.IdentityMasked;

  if (!identityPlain) {
    const src = pathFromAttr || url || "";
    const m = String(src).match(/,([^/]+)$/);
    if (m) identityPlain = m[1];
  }

  const dataTypesRaw =
    leak?.data_types ?? leak?.dataType ?? leak?.data_type ?? attrs?.data_types;
  const dataTypes = Array.isArray(dataTypesRaw)
    ? dataTypesRaw.join(", ")
    : dataTypesRaw;

  // credentials — NO BLUR
  const password =
    (secret && secret.password !== undefined ? secret.password : undefined) ??
    leak?.password ??
    leak?.password_plain ??
    leak?.password_value ??
    leak?.pwd ??
    attrs?.password ??
    attrs?.password_plain ??
    attrs?.password_value;

  const passwordHash =
    leak?.password_hash ??
    leak?.hash ??
    leak?.hash_value ??
    attrs?.password_hash ??
    attrs?.hash;

  const passwordPresent =
    leak?.password_present ?? attrs?.password_present ?? leak?.pwd_present;

  const passwordExposure =
    leak?.password_exposure ?? leak?.pwd_exposure ?? attrs?.password_exposure;

  const confidence = leak?.confidence ?? attrs?.confidence;
  const severity = toUpperSafe(leak?.severity ?? attrs?.severity ?? "UNKNOWN");
  const status = (leak?.status ?? attrs?.status ?? "new").toLowerCase();

  const evidenceUrl =
    leak?.evidence_url ?? leak?.evidence ?? attrs?.evidence_url;
  const source = leak?.source ?? attrs?.source ?? domain;
  const foundAt =
    leak?.found_at ?? leak?.created_at ?? leak?.timestamp ?? leak?.updated_at;

  const headerTitle =
    domain ||
    (url
      ? (() => {
          try {
            return new URL(ensureHttp(url)).hostname;
          } catch {
            return url;
          }
        })()
      : "Leak Detail");

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute right-0 top-0 h-full w-full max-w-4xl bg-white dark:bg-slate-900 shadow-xl flex flex-col">
        {/* header */}
        <div className="sticky top-0 z-10 border-b p-4 bg-white/90 dark:bg-slate-900/90 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-xl font-bold">{headerTitle}</div>
              <div className="text-xs text-slate-500">
                {domain ? domain : url}
                {domain && url ? " • " : ""}
                {foundAt ? `• ${fmtDT(foundAt)}` : ""}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        {/* body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border p-4">
              <div className="text-sm text-slate-500 mb-2">Identity</div>
              <div className="text-lg font-semibold break-all">
                {toDisplayString(identityPlain)}
              </div>
              <div className="mt-2 text-sm flex flex-wrap gap-2">
                {identityType && (
                  <span className="px-2 py-1 rounded-full border">
                    {toDisplayString(identityType)}
                  </span>
                )}
                <span
                  className={cls("px-2 py-1 rounded-full", sevColor(severity))}
                >
                  {severity}
                </span>
                <span className="px-2 py-1 rounded-full border">
                  Status: {status}
                </span>
                {typeof confidence !== "undefined" && (
                  <span className="px-2 py-1 rounded-full border">
                    {Number(confidence)}%
                  </span>
                )}
                {dataTypes && (
                  <span className="px-2 py-1 rounded-full border">
                    {toDisplayString(dataTypes)}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border p-4">
              <div className="text-sm text-slate-500 mb-2">Context</div>
              <KV k="Resource Kind" v={resourceKind} />
              <KV k="Platform" v={platform} />
              <KV k="Domain" v={domain} copy />
              <KV k="URL" v={url} link />
              <KV k="App Package" v={leak?.app_package ?? ""} />
              <KV k="Source" v={source} />
              <KV k="Evidence" v={evidenceUrl} link />
              <KV k="Found At" v={fmtDT(foundAt)} copy={false} />
              <KV k="Record ID" v={id} />
            </div>
          </div>

          {/* credentials */}
          <div className="rounded-xl border p-4">
            <div className="text-sm text-slate-500 mb-3">
              Identity & Credentials
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2">
              <KV k="Identity Type" v={identityType} />
              <KV k="Identity (plain)" v={identityPlain} />
              <KV k="Identity (masked)" v={identityMasked} />
              <KV k="Password" v={password} /> {/* NO BLUR */}
              <KV k="Password Hash" v={passwordHash} />
              <KV
                k="Password Present"
                v={
                  typeof passwordPresent === "boolean"
                    ? passwordPresent
                      ? "yes"
                      : "no"
                    : passwordPresent
                }
              />
              <KV k="Password Exposure" v={passwordExposure} />
              {secretErr && (
                <div className="text-xs text-rose-600 col-span-full">
                  Secret fetch error: {secretErr}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* footer */}
        <div className="border-t p-4 flex flex-wrap items-center gap-2">
          {url && (
            <a
              className="px-3 py-2 rounded-lg border inline-flex items-center gap-2"
              href={ensureHttp(url)}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalIcon /> Open Site
            </a>
          )}
          {evidenceUrl && (
            <a
              className="px-3 py-2 rounded-lg border inline-flex items-center gap-2"
              href={ensureHttp(evidenceUrl)}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalIcon /> Open Evidence
            </a>
          )}
          <button
            onClick={() => onNotifyWhatsApp?.(leak)}
            className="px-3 py-2 rounded-lg bg-green-600 text-white"
          >
            Notify via WhatsApp
          </button>
          <button
            onClick={() => onNotifyTelegram?.(leak)}
            className="px-3 py-2 rounded-lg bg-sky-600 text-white"
          >
            Notify via Telegram
          </button>
          <button
            onClick={() => onCreateTicket?.(leak)}
            className="px-3 py-2 rounded-lg bg-neutral-900 text-white dark:bg-white dark:text-black"
          >
            Create Ticket
          </button>

          <div className="ml-auto flex items-center gap-2">
            <span className="text-sm text-slate-500">Status:</span>
            <select
              defaultValue={status}
              onChange={(e) => onStatusChange?.(leak, e.target.value)}
              className="px-2 py-1.5 rounded-lg border bg-white dark:bg-slate-900"
            >
              {["new", "investigating", "resolved", "closed"].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
