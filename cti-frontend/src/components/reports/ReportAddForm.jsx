// ==========================
// FILE: src/components/report/ReportAddForm.jsx
// ==========================
import React from "react";

function Card({ title, children }) {
  return (
    <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-sm border border-zinc-200/60 dark:border-zinc-800 p-4 md:p-5">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-base md:text-lg font-semibold">{title}</h3>
      </div>
      {children}
    </div>
  );
}

export default function ReportAddForm({ form, setForm, onSubmit, submitting }) {
  const empty = () =>
    setForm({
      category_raw: "web attack",
      reporter_name: "",
      reported_at: "",
      ip: "",
      dest_ip_raw: "",
      url: "",
      hash_file: "",
      file_name: "",
      malware_name: "",
      target_host: "",
      url_request_raw: "",
      status_raw: "",
      provider: "",
      country: "",
      action_raw: "",
      severity_raw: "",
      total_aktivitas: "",
      comment: "",
      analysis: "",
      evidence: "",
      username: "",
      log_details: "",
    });

  return (
    <div className="grid lg:grid-cols-1 gap-6 mt-6">
      <Card title="Add Report">
        <form onSubmit={onSubmit} className="grid grid-cols-1 gap-3">
          <div className="grid md:grid-cols-1 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Kategori
              </label>
              <select
                className="select select-bordered w-full"
                value={form.category_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, category_raw: e.target.value }))
                }
              >
                <option>web attack</option>
                <option>malware</option>
                <option>malicious url</option>
                <option>remoting</option>
                <option>other</option>
              </select>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                IP
              </label>
              <input
                className="input input-bordered w-full"
                value={form.ip}
                onChange={(e) => setForm((f) => ({ ...f, ip: e.target.value }))}
                placeholder="1.2.3.4"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                URL
              </label>
              <input
                className="input input-bordered w-full"
                value={form.url}
                onChange={(e) =>
                  setForm((f) => ({ ...f, url: e.target.value }))
                }
                placeholder="https://..."
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Hash
              </label>
              <input
                className="input input-bordered w-full"
                value={form.hash_file}
                onChange={(e) =>
                  setForm((f) => ({ ...f, hash_file: e.target.value }))
                }
                placeholder="SHA256"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Destination IP (raw)
              </label>
              <input
                className="input input-bordered w-full"
                value={form.dest_ip_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, dest_ip_raw: e.target.value }))
                }
                placeholder="dipisah koma / baris"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Target Host
              </label>
              <input
                className="input input-bordered w-full"
                value={form.target_host}
                onChange={(e) =>
                  setForm((f) => ({ ...f, target_host: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                URL Request (raw)
              </label>
              <input
                className="input input-bordered w-full"
                value={form.url_request_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, url_request_raw: e.target.value }))
                }
                placeholder="dipisah koma / baris"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Status
              </label>
              <input
                className="input input-bordered w-full"
                value={form.status_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status_raw: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Severity
              </label>
              <input
                className="input input-bordered w-full"
                value={form.severity_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, severity_raw: e.target.value }))
                }
                placeholder="low, medium, high, critical"
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Action
              </label>
              <input
                className="input input-bordered w-full"
                value={form.action_raw}
                onChange={(e) =>
                  setForm((f) => ({ ...f, action_raw: e.target.value }))
                }
                placeholder="blocked, alert, dropped, ..."
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Reporter
              </label>
              <input
                className="input input-bordered w-full"
                value={form.reporter_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, reporter_name: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Timestamp
              </label>
              <input
                type="datetime-local"
                className="input input-bordered w-full"
                value={form.reported_at}
                onChange={(e) =>
                  setForm((f) => ({ ...f, reported_at: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Total Aktivitas
              </label>
              <input
                type="number"
                className="input input-bordered w-full"
                value={form.total_aktivitas}
                onChange={(e) =>
                  setForm((f) => ({ ...f, total_aktivitas: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Provider
              </label>
              <input
                className="input input-bordered w-full"
                value={form.provider}
                onChange={(e) =>
                  setForm((f) => ({ ...f, provider: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Country
              </label>
              <input
                className="input input-bordered w-full"
                value={form.country}
                onChange={(e) =>
                  setForm((f) => ({ ...f, country: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                File Name / Malware
              </label>
              <input
                className="input input-bordered w-full"
                value={form.file_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, file_name: e.target.value }))
                }
                placeholder="nama file; isi Malware Name di bawah"
              />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Analisa
              </label>
              <textarea
                className="textarea textarea-bordered w-full h-20"
                value={form.analysis}
                onChange={(e) =>
                  setForm((f) => ({ ...f, analysis: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Evidance / Comment
              </label>
              <textarea
                className="textarea textarea-bordered w-full h-20"
                value={form.evidence}
                onChange={(e) =>
                  setForm((f) => ({ ...f, evidence: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Username (Remoting)
              </label>
              <input
                className="input input-bordered w-full"
                value={form.username}
                onChange={(e) =>
                  setForm((f) => ({ ...f, username: e.target.value }))
                }
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide opacity-70">
                Log Details (Remoting)
              </label>
              <textarea
                className="textarea textarea-bordered w-full h-16"
                value={form.log_details}
                onChange={(e) =>
                  setForm((f) => ({ ...f, log_details: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="flex items-center gap-3 justify-end mt-1">
            <button type="button" className="btn btn-ghost" onClick={empty}>
              Reset
            </button>
            <button className="btn btn-primary" disabled={submitting}>
              {submitting ? "Menyimpan..." : "Simpan & Proses"}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
