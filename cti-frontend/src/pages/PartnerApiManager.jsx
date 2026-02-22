import React, { useMemo, useState } from "react";
import { toUserMessage } from "../services/api";
import {
  getPartnerActiveTeams,
  getPartnerConfiguredClients,
  getPartnerUsage,
  previewAddPartnerClient,
  previewRevokePartnerClient,
} from "../services/partnerApiAdmin";

function clsx(...xs) {
  return xs.filter(Boolean).join(" ");
}

function toTenantIds(input) {
  return String(input || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => Number(x))
    .filter((x) => Number.isFinite(x) && x >= 0);
}

function fmtDate(v) {
  if (!v) return "-";
  try {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString();
  } catch {
    return String(v);
  }
}

async function copyText(value) {
  await navigator.clipboard.writeText(String(value || ""));
}

export default function PartnerApiManager() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [windowMins, setWindowMins] = useState(60);
  const [usageHours, setUsageHours] = useState(24);
  const [usageClient, setUsageClient] = useState("");

  const [activeTeams, setActiveTeams] = useState([]);
  const [usageRows, setUsageRows] = useState([]);
  const [clients, setClients] = useState([]);

  const [clientId, setClientId] = useState("");
  const [tenantIdsInput, setTenantIdsInput] = useState("12");
  const [scopeCve, setScopeCve] = useState(true);
  const [scopeAsset, setScopeAsset] = useState(true);
  const [scopeReport, setScopeReport] = useState(true);
  const [activeFlag, setActiveFlag] = useState(true);
  const [overwriteFlag, setOverwriteFlag] = useState(false);

  const [previewSecret, setPreviewSecret] = useState("");
  const [previewHash, setPreviewHash] = useState("");
  const [previewJson, setPreviewJson] = useState("");
  const [previewClientId, setPreviewClientId] = useState("");

  const [previewRevokeJson, setPreviewRevokeJson] = useState("");
  const [previewRevokeClientId, setPreviewRevokeClientId] = useState("");

  const selectedScopes = useMemo(() => {
    const out = [];
    if (scopeCve) out.push("cve:read");
    if (scopeAsset) out.push("asset:read");
    if (scopeReport) out.push("report:read");
    return out;
  }, [scopeCve, scopeAsset, scopeReport]);

  async function refreshAll() {
    setLoading(true);
    setError("");
    try {
      const [teams, usage, conf] = await Promise.all([
        getPartnerActiveTeams(windowMins),
        getPartnerUsage({
          sinceHours: usageHours,
          clientId: usageClient,
          limit: 200,
        }),
        getPartnerConfiguredClients(),
      ]);
      setActiveTeams(Array.isArray(teams) ? teams : []);
      setUsageRows(Array.isArray(usage) ? usage : []);
      setClients(Array.isArray(conf) ? conf : []);
    } catch (e) {
      setError(toUserMessage(e, "Gagal memuat data partner API."));
    } finally {
      setLoading(false);
    }
  }

  async function onGeneratePreview() {
    setError("");
    setPreviewSecret("");
    setPreviewHash("");
    setPreviewJson("");
    setPreviewClientId("");
    try {
      const payload = {
        client_id: clientId.trim(),
        scopes: selectedScopes,
        tenant_ids: toTenantIds(tenantIdsInput),
        active: activeFlag,
        overwrite: overwriteFlag,
      };
      const res = await previewAddPartnerClient(payload);
      setPreviewSecret(res?.client_secret || "");
      setPreviewHash(res?.client_secret_sha256 || "");
      setPreviewJson(res?.clients_json_next || "");
      setPreviewClientId(res?.client_id || "");
      await refreshAll();
    } catch (e) {
      setError(toUserMessage(e, "Gagal generate preview onboarding."));
    }
  }

  async function onPreviewRevoke(targetClientId) {
    setError("");
    setPreviewRevokeClientId("");
    setPreviewRevokeJson("");
    try {
      const res = await previewRevokePartnerClient(targetClientId);
      setPreviewRevokeClientId(res?.client_id || targetClientId);
      setPreviewRevokeJson(res?.clients_json_next || "");
    } catch (e) {
      setError(toUserMessage(e, "Gagal generate preview revoke."));
    }
  }

  return (
    <div className="py-6 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Partner API Manager
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Monitor tim partner yang aktif dan generate onboarding snippet tanpa
            edit manual yang rumit.
          </p>
        </div>
        <button
          onClick={refreshAll}
          disabled={loading}
          className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700 disabled:opacity-60"
        >
          {loading ? "Loading..." : "Refresh"}
        </button>
      </div>

      {!!error && (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 px-4 py-3 text-sm dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold">Tim Aktif</h2>
            <div className="flex items-center gap-2 text-sm">
              <span>Window (menit)</span>
              <input
                type="number"
                min={1}
                max={10080}
                value={windowMins}
                onChange={(e) => setWindowMins(Number(e.target.value || 60))}
                className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </div>
          </div>

          <div className="overflow-auto max-h-96">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">Client</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Req</th>
                  <th className="py-2 pr-3">Last Seen</th>
                </tr>
              </thead>
              <tbody>
                {activeTeams.map((row) => (
                  <tr
                    key={row.client_id}
                    className="border-b border-slate-100 dark:border-slate-800/70"
                  >
                    <td className="py-2 pr-3 font-medium">{row.client_id}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={clsx(
                          "px-2 py-0.5 rounded text-xs font-medium",
                          row.is_active_now
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
                        )}
                      >
                        {row.is_active_now ? "Active" : "Idle"}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{row.request_count_window}</td>
                    <td className="py-2 pr-3">{fmtDate(row.last_seen_at)}</td>
                  </tr>
                ))}
                {activeTeams.length === 0 && (
                  <tr>
                    <td className="py-3 text-slate-500" colSpan={4}>
                      Belum ada data.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
          <h2 className="text-base font-semibold">Onboarding Tim Baru</h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="text-sm">
              <div className="mb-1 text-slate-600 dark:text-slate-400">
                Client ID
              </div>
              <input
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="team-gamma"
                className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </label>

            <label className="text-sm">
              <div className="mb-1 text-slate-600 dark:text-slate-400">
                Tenant IDs (comma)
              </div>
              <input
                value={tenantIdsInput}
                onChange={(e) => setTenantIdsInput(e.target.value)}
                placeholder="12,16"
                className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-transparent"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={scopeCve}
                onChange={(e) => setScopeCve(e.target.checked)}
              />{" "}
              cve:read
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={scopeAsset}
                onChange={(e) => setScopeAsset(e.target.checked)}
              />{" "}
              asset:read
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={scopeReport}
                onChange={(e) => setScopeReport(e.target.checked)}
              />{" "}
              report:read
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={activeFlag}
                onChange={(e) => setActiveFlag(e.target.checked)}
              />{" "}
              active
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={overwriteFlag}
                onChange={(e) => setOverwriteFlag(e.target.checked)}
              />{" "}
              overwrite jika sudah ada
            </label>
          </div>

          <button
            onClick={onGeneratePreview}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700"
          >
            Generate Preview Onboarding
          </button>

          {!!previewClientId && (
            <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/40 dark:bg-emerald-950/20 p-3">
              <div className="text-sm font-medium">
                Preview siap untuk {previewClientId}
              </div>
              <div className="text-sm">
                <div className="font-medium">
                  client_secret (simpan di vault)
                </div>
                <textarea
                  readOnly
                  value={previewSecret}
                  className="w-full mt-1 px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 h-20"
                />
                <button
                  onClick={() => copyText(previewSecret)}
                  className="mt-2 px-3 py-1.5 rounded bg-slate-800 text-white text-xs"
                >
                  Copy Secret
                </button>
              </div>
              <div className="text-sm">
                <div className="font-medium">client_secret_sha256</div>
                <textarea
                  readOnly
                  value={previewHash}
                  className="w-full mt-1 px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 h-16"
                />
              </div>
              <div className="text-sm">
                <div className="font-medium">
                  PARTNER_API_CLIENTS_JSON (next)
                </div>
                <textarea
                  readOnly
                  value={previewJson}
                  className="w-full mt-1 px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 h-28"
                />
                <button
                  onClick={() => copyText(previewJson)}
                  className="mt-2 px-3 py-1.5 rounded bg-emerald-700 text-white text-xs"
                >
                  Copy JSON Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Configured Clients</h2>
        </div>

        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Client</th>
                <th className="py-2 pr-3">Scopes</th>
                <th className="py-2 pr-3">Tenant IDs</th>
                <th className="py-2 pr-3">Active</th>
                <th className="py-2 pr-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((row) => (
                <tr
                  key={row.client_id}
                  className="border-b border-slate-100 dark:border-slate-800/70"
                >
                  <td className="py-2 pr-3 font-medium">{row.client_id}</td>
                  <td className="py-2 pr-3">
                    {(row.scopes || []).join(", ") || "-"}
                  </td>
                  <td className="py-2 pr-3">
                    {(row.tenant_ids || []).join(", ") || "-"}
                  </td>
                  <td className="py-2 pr-3">{row.active ? "true" : "false"}</td>
                  <td className="py-2 pr-3">
                    <button
                      onClick={() => onPreviewRevoke(row.client_id)}
                      className="px-2 py-1 rounded bg-amber-600 text-white text-xs hover:bg-amber-700"
                    >
                      Preview Revoke
                    </button>
                  </td>
                </tr>
              ))}
              {clients.length === 0 && (
                <tr>
                  <td className="py-3 text-slate-500" colSpan={5}>
                    Belum ada client terkonfigurasi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!!previewRevokeClientId && (
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-950/20 p-3 text-sm space-y-2">
            <div className="font-medium">
              Preview revoke untuk {previewRevokeClientId}
            </div>
            <div>
              <div className="font-medium">PARTNER_API_CLIENTS_JSON (next)</div>
              <textarea
                readOnly
                value={previewRevokeJson}
                className="w-full mt-1 px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 h-24"
              />
              <button
                onClick={() => copyText(previewRevokeJson)}
                className="mt-2 px-3 py-1.5 rounded bg-amber-700 text-white text-xs"
              >
                Copy JSON Revoke
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Usage History</h2>
          <div className="flex items-center gap-2 text-sm">
            <span>Hours</span>
            <input
              type="number"
              min={1}
              max={720}
              value={usageHours}
              onChange={(e) => setUsageHours(Number(e.target.value || 24))}
              className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent"
            />
            <input
              value={usageClient}
              onChange={(e) => setUsageClient(e.target.value)}
              placeholder="filter client_id"
              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-transparent"
            />
          </div>
        </div>

        <div className="overflow-auto max-h-96">
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
              <tr>
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Client</th>
                <th className="py-2 pr-3">Endpoint</th>
                <th className="py-2 pr-3">Tenant</th>
                <th className="py-2 pr-3">Count</th>
              </tr>
            </thead>
            <tbody>
              {usageRows.map((row, idx) => (
                <tr
                  key={`${row.created_at}-${row.client_id}-${idx}`}
                  className="border-b border-slate-100 dark:border-slate-800/70"
                >
                  <td className="py-2 pr-3">{fmtDate(row.created_at)}</td>
                  <td className="py-2 pr-3">{row.client_id}</td>
                  <td className="py-2 pr-3">{row.endpoint}</td>
                  <td className="py-2 pr-3">{row.tenant_id ?? "-"}</td>
                  <td className="py-2 pr-3">{row.request_count}</td>
                </tr>
              ))}
              {usageRows.length === 0 && (
                <tr>
                  <td className="py-3 text-slate-500" colSpan={5}>
                    Belum ada usage data.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
