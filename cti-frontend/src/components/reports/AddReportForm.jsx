// =====================================
// src/components/reports/AddReportForm.jsx
// =====================================
import React, { useEffect, useMemo, useState } from "react";

/**
 * AddReportForm (FORM-ONLY)
 * — Dipanggil dari page mana pun (mis. reports.jsx) di dalam overlay/modal milik parent.
 * — Tidak membuat backdrop sendiri.
 * — Timestamp ditampilkan; Team/Reporter & Client/Tenant DISEMBUNYIKAN default (bisa ditampilkan via props).
 * — Kategori default TIDAK terpilih; user harus memilih dulu.
 * — Body memiliki scroll internal dengan scrollbar tipis.
 *
 * Props:
 *   - onClose: () => void
 *   - onSubmit: (payloadFlat) => Promise<any> | any
 *   - currentUser?: { id, name, email }
 *   - currentTenant?: { id, name, slug }
 *   - showReporter?: boolean (default false)
 *   - showTenant?: boolean (default false)
 */

const CATEGORY_KEYS = [
  "Malware",
  "Malicious Url",
  "Web Attack",
  "Remoting",
  "Windows Event",
  "Sysmon and Command Execution",
];

// Helper: datetime-local <-> ISO
function toLocalInputValue(d) {
  if (!d) return "";
  const pad = (n) => String(n).padStart(2, "0");
  const dt = new Date(d);
  const yyyy = dt.getFullYear();
  const mm = pad(dt.getMonth() + 1);
  const dd = pad(dt.getDate());
  const hh = pad(dt.getHours());
  const mi = pad(dt.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}
function fromLocalInputValue(v) {
  if (!v) return null;
  const dt = new Date(v);
  return dt.toISOString();
}

// IPv4 checker (manual, biar nggak pakai pattern native)
const ipv4Re =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

// Minimal field renderers
const F = {
  text: ({ id, label, placeholder, required, value, onChange }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="text"
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        placeholder={placeholder}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  ),
  textarea: ({
    id,
    label,
    placeholder,
    required,
    value,
    onChange,
    rows = 3,
  }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <textarea
        id={id}
        rows={rows}
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        placeholder={placeholder}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  ),
  number: ({ id, label, required, value, onChange, min = 0 }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="px-3 py-2 rounded-md border border-gray-300 hover:bg-gray-50"
          onClick={() =>
            onChange(Math.max(min, (parseInt(value || 0) || 0) - 1))
          }
        >
          −
        </button>
        <input
          id={id}
          type="number"
          className="flex-1 rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          value={value ?? 0}
          min={min}
          onChange={(e) =>
            onChange(e.target.value === "" ? "" : Number(e.target.value))
          }
        />
        <button
          type="button"
          className="px-3 py-2 rounded-md border border-gray-300 hover:bg-gray-50"
          onClick={() => onChange((parseInt(value || 0) || 0) + 1)}
        >
          +
        </button>
      </div>
    </div>
  ),
  select: ({ id, label, required, value, onChange, options, placeholder }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <select
        id={id}
        className="w-full rounded-md border border-gray-300 px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
        value={value || ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{placeholder || "Select"}</option>
        {(options || []).map((o) => (
          <option key={o.value ?? o} value={o.value ?? o}>
            {o.label ?? o}
          </option>
        ))}
      </select>
    </div>
  ),
  datetime: ({ id, label, required, value, onChange }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="datetime-local"
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        value={toLocalInputValue(value)}
        onChange={(e) => onChange(fromLocalInputValue(e.target.value))}
      />
    </div>
  ),
  ip: ({ id, label, placeholder, required, value, onChange }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        placeholder={placeholder || "e.g. 10.0.0.1"}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  ),
  url: ({ id, label, placeholder, required, value, onChange }) => (
    <div className="mb-3">
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label}
        {required && <span className="text-red-500">*</span>}
      </label>
      <input
        id={id}
        type="url"
        className="w-full rounded-md border border-gray-300 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        placeholder={placeholder || "https://..."}
        value={value || ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  ),
};

// Registry form per kategori (mengacu referensi UI)
const CATEGORY_FORMS = {
  Malware: [
    { key: "source_ip", label: "Source IP", type: "ip" },
    { key: "hash", label: "Hash File", type: "text", placeholder: "sha256..." },
    { key: "file_name", label: "File Name", type: "text" },
    { key: "file_path", label: "File Path", type: "text" },
    { key: "malware_name", label: "Malware Name", type: "text" },
    {
      key: "action",
      label: "Action",
      type: "select",
      options: ["Monitor", "Investigate", "Block", "Escalate"],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
  "Malicious Url": [
    { key: "source_ip", label: "Source IP", type: "ip" },
    { key: "destination_ip", label: "Destination IP", type: "ip" },
    { key: "url", label: "URL", type: "url", placeholder: "https://..." },
    {
      key: "action",
      label: "Action",
      type: "select",
      options: ["Monitor", "Investigate", "Block", "Escalate"],
    },
    {
      key: "severity",
      label: "Severity",
      type: "select",
      options: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
  "Web Attack": [
    {
      key: "web_attack",
      label: "Web Attack",
      type: "text",
      placeholder: "SQLi / XSS / LFI ...",
    },
    { key: "source_ip", label: "Source IP", type: "ip" },
    { key: "destination_ip", label: "Destination IP", type: "ip" },
    { key: "target_host", label: "Target Host", type: "text" },
    { key: "url_request", label: "URL Request (path/query)", type: "text" },
    { key: "analysis", label: "Analisa", type: "textarea" },
    {
      key: "action",
      label: "Action",
      type: "select",
      options: ["Monitor", "Investigate", "Block", "Escalate"],
    },
    {
      key: "severity",
      label: "Severity",
      type: "select",
      options: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
  Remoting: [
    { key: "source_ip", label: "Source IP", type: "ip" },
    { key: "destination_ip", label: "Destination IP", type: "ip" },
    {
      key: "source_event",
      label: "Source Event*",
      type: "text",
      required: true,
      placeholder: "e.g. RDP / WinRM / SSH",
    },
    {
      key: "severity",
      label: "Severity",
      type: "select",
      options: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    { key: "username", label: "Username", type: "text" },
    { key: "log_details", label: "Log Details", type: "textarea" },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
  "Windows Event": [
    {
      key: "event_id",
      label: "Event ID*",
      type: "text",
      required: true,
      placeholder: "e.g. 4625 / 4688 / 4663",
    },
    {
      key: "channel",
      label: "Channel/Log",
      type: "select",
      options: [
        "Security",
        "System",
        "Application",
        "PowerShell",
        "TaskScheduler",
      ],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    { key: "host", label: "Host / Computer", type: "text" },
    { key: "user", label: "Username/Account", type: "text" },
    { key: "image", label: "Process/Image", type: "text" },
    { key: "command_line", label: "Command Line", type: "textarea" },
    { key: "source_ip", label: "Source IP", type: "ip" },
    { key: "destination_ip", label: "Destination IP", type: "ip" },
    {
      key: "severity",
      label: "Severity",
      type: "select",
      options: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    },
    {
      key: "action",
      label: "Action",
      type: "select",
      options: ["Monitor", "Investigate", "Block", "Escalate"],
    },
    { key: "analysis_note", label: "Analisa", type: "textarea" },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
  "Sysmon and Command Execution": [
    {
      key: "sysmon_event_id",
      label: "Sysmon Event ID*",
      type: "select",
      required: true,
      options: [
        { value: 1, label: "1 – Process Create" },
        { value: 3, label: "3 – Network Connect" },
        { value: 7, label: "7 – Image Loaded" },
        { value: 8, label: "8 – CreateRemoteThread" },
        { value: 10, label: "10 – ProcessAccess" },
        { value: 11, label: "11 – FileCreate" },
        { value: 12, label: "12 – Registry Create/Set" },
        { value: 13, label: "13 – Registry Value Set" },
        { value: 14, label: "14 – Registry Key Rename" },
        { value: 22, label: "22 – DNS Query" },
      ],
    },
    {
      key: "event_time",
      label: "ReportDate*",
      type: "datetime",
      required: true,
    },
    { key: "host", label: "Host / Computer", type: "text" },
    { key: "user", label: "User", type: "text" },
    { key: "image", label: "Image", type: "text" },
    { key: "command_line", label: "Command Line", type: "textarea" },
    { key: "parent_image", label: "Parent Image", type: "text" },
    { key: "ppid", label: "PPID", type: "text" },
    { key: "destination_ip", label: "Destination IP", type: "ip" },
    {
      key: "destination_port",
      label: "Destination Port",
      type: "text",
      placeholder: "1-65535",
    },
    { key: "query_name", label: "DNS Query Name", type: "text" },
    { key: "sha256", label: "SHA256", type: "text", placeholder: "64 hex" },
    {
      key: "signature_status",
      label: "Signature Status",
      type: "select",
      options: ["Signed", "Unsigned", "Invalid", "Unknown"],
    },
    {
      key: "severity",
      label: "Severity",
      type: "select",
      options: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    },
    {
      key: "action",
      label: "Action",
      type: "select",
      options: ["Monitor", "Investigate", "Block", "Escalate"],
    },
    { key: "analysis_note", label: "Analisa", type: "textarea" },
    {
      key: "evidence",
      label: "Evidence (URL / note)",
      type: "textarea",
      rows: 2,
    },
    { key: "activity_count", label: "Total Aktivitas", type: "number" },
  ],
};

function CategoryTabs({ value, onChange }) {
  return (
    <div className="flex flex-wrap gap-2 mb-4">
      {CATEGORY_KEYS.map((k) => {
        const active = value === k;
        return (
          <button
            key={k}
            type="button"
            className={
              "px-3 py-1.5 rounded-md border text-sm " +
              (active
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50")
            }
            onClick={() => onChange(k)}
          >
            {k}
          </button>
        );
      })}
    </div>
  );
}

// util
const compact = (obj) =>
  Object.fromEntries(
    Object.entries(obj || {}).filter(
      ([, v]) => v !== undefined && v !== null && v !== "",
    ),
  );

// formData → payload flat untuk /reports
function toBackendPayload(category, data, { timestamp }) {
  const base = {
    category,
    reportDate: data.event_time || timestamp,
    status: "New",
    action: data.action,
    severity: data.severity,

    // komentar/evidence & angka
    comment: data.evidence,
    total_activity: data.activity_count,
    totalAktivitas: data.activity_count, // alias

    // ip/url/host
    ip: (data.source_ip || "").trim(),
    sourceIp: (data.source_ip || "").trim(), // alias
    destination_ip: (data.destination_ip || "").trim(),
    destinationIp: (data.destination_ip || "").trim(), // alias
    url: (data.url || "").trim(),
    url_request_raw: data.url_request,
    urlRequest: data.url_request, // alias
    target_host: data.target_host,
    targetHost: data.target_host, // alias

    // malware
    malware_name: data.malware_name,
    malwareName: data.malware_name, // alias
    hash_file: data.hash || data.sha256,
    hashFile: data.hash || data.sha256, // alias
    file_name: data.file_name,
    fileName: data.file_name, // alias
    file_path: data.file_path,
    filePath: data.file_path, // alias

    // remoting/windows/sysmon
    source_event: data.source_event,
    sourceEvent: data.source_event, // alias
    username: data.username || data.user,
    log_details: data.log_details,
    logDetails: data.log_details, // alias
    event_id: data.event_id,
    channel: data.channel,
    host: data.host,
    image: data.image,
    command_line: data.command_line,
    commandLine: data.command_line, // alias

    sysmon_event_id: data.sysmon_event_id,
    sysmonEventId: data.sysmon_event_id, // alias
    parent_image: data.parent_image,
    parentImage: data.parent_image, // alias
    ppid: data.ppid,
    destination_port: data.destination_port,
    destinationPort: data.destination_port, // alias
    query_name: data.query_name,
    signature_status: data.signature_status,
    signatureStatus: data.signature_status, // alias

    analysis: data.analysis || data.analysis_note,
  };

  return compact(base);
}

export default function AddReportForm({
  onClose,
  onSubmit,
  currentUser,
  currentTenant,
  showReporter = false,
  showTenant = false,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [category, setCategory] = useState(null);

  const nowIso = useMemo(() => new Date().toISOString(), []);
  const [timestamp] = useState(nowIso);

  const reporterDisplay = currentUser?.name || currentUser?.email || "—";
  const tenantDisplay = currentTenant?.name || currentTenant?.slug || "—";

  const [formData, setFormData] = useState({});
  useEffect(() => {
    setFormData((prev) => ({
      evidence: prev.evidence || "",
      activity_count: prev.activity_count ?? 0,
    }));
  }, [category]);

  const fields = CATEGORY_FORMS[category] || [];
  const setField = (k, v) => setFormData((s) => ({ ...s, [k]: v }));

  const validate = () => {
    if (!category) {
      alert("Silakan pilih kategori terlebih dahulu.");
      return false;
    }
    // Validasi required
    for (const f of fields) {
      if (
        f.required &&
        (formData[f.key] === undefined ||
          formData[f.key] === null ||
          String(formData[f.key]).trim() === "")
      ) {
        alert(`Field "${f.label}" wajib diisi.`);
        return false;
      }
    }
    // Validasi IP manual (jika diisi)
    const ips = ["source_ip", "destination_ip"]
      .map((k) => (formData[k] || "").trim())
      .filter(Boolean);
    for (const ip of ips) {
      if (!ipv4Re.test(ip)) {
        alert(`Alamat IP tidak valid: ${ip}`);
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!validate()) return;

    const payload = toBackendPayload(category, formData, { timestamp });

    try {
      setSubmitting(true);
      if (onSubmit) await onSubmit(payload);
      if (onClose) onClose();
    } catch (err) {
      const res = err?.response || err;
      const detail = res?.data?.detail || res?.data || res?.message || res;
      console.error("POST /reports failed:", err);
      alert(
        `Gagal mengirim report.\nDetail:\n${JSON.stringify(detail, null, 2)}`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Scrollbar CSS tipis
  const scrollCss = `
    .add-report-scroll{ scrollbar-width: thin; }
    .add-report-scroll::-webkit-scrollbar{ width:4px; height:4px; }
    .add-report-scroll::-webkit-scrollbar-thumb{ background: rgba(0,0,0,.25); border-radius: 999px; }
    .add-report-scroll::-webkit-scrollbar-track{ background: transparent; }
  `;

  return (
    <div className="rounded-2xl bg-white shadow-2xl h-full flex flex-col">
      <style>{scrollCss}</style>

      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b">
        <h3 className="text-lg font-semibold">Add Report</h3>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border px-3 py-1.5 text-sm hover:bg-gray-50"
        >
          Close
        </button>
      </div>

      {/* Form container */}
      <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col">
        {/* Static head */}
        <div className="px-5 py-4">
          <div
            className={`grid gap-4 mb-4 ${
              showReporter || showTenant
                ? "grid-cols-1 md:grid-cols-3"
                : "grid-cols-1"
            }`}
          >
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Timestamp
              </label>
              <input
                type="text"
                readOnly
                className="w-full rounded-md border border-gray-300 px-3 py-2 bg-gray-50"
                value={new Date(timestamp).toLocaleString()}
              />
            </div>
            {showReporter && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Team / Reporter
                </label>
                <input
                  type="text"
                  readOnly
                  className="w-full rounded-md border border-gray-300 px-3 py-2 bg-gray-50"
                  value={reporterDisplay}
                />
              </div>
            )}
            {showTenant && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Client / Tenant
                </label>
                <input
                  type="text"
                  readOnly
                  className="w-full rounded-md border border-gray-300 px-3 py-2 bg-gray-50"
                  value={tenantDisplay}
                />
              </div>
            )}
          </div>

          {/* Kategori */}
          <div className="mb-2">
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Kategori*
            </label>
            <CategoryTabs value={category} onChange={setCategory} />
            {!category && (
              <p className="text-xs text-gray-500 mt-2">
                Pilih kategori untuk menampilkan kolom yang relevan.
              </p>
            )}
          </div>
        </div>

        {/* Dynamic fields (scrollable) */}
        <div className="add-report-scroll flex-1 min-h-0 overflow-y-auto pr-2 px-5 pb-4">
          <div className="grid grid-cols-1 gap-3">
            {category &&
              (fields || []).map((f) => {
                const Comp = F[f.type] || F.text;
                return (
                  <Comp
                    key={f.key}
                    id={f.key}
                    label={f.label}
                    placeholder={f.placeholder}
                    required={!!f.required}
                    value={formData[f.key]}
                    onChange={(v) => setField(f.key, v)}
                    options={f.options}
                    rows={f.rows}
                  />
                );
              })}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-4 border-t flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50"
            disabled={submitting}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-md bg-indigo-600 text-white px-4 py-2 text-sm hover:bg-indigo-700 disabled:opacity-60"
            disabled={submitting || !category}
          >
            {submitting ? "Saving..." : "Submit Report"}
          </button>
        </div>
      </form>
    </div>
  );
}
