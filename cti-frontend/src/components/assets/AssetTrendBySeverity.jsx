// src/components/assets/AssetTrendBySeverity.jsx
// FINAL – Tren CVE per Severity (vendor + product asset) dengan tampilan/legend yang sama seperti Dashboard
import React, { useEffect, useMemo, useRef, useState } from "react";
import api, { isAbort } from "../../services/api";
import LineChartBySeverity from "../LineChartBySeverity";

// util kecil: format YYYY-MM-DD
function fmtDate(d) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function lastNDaysRange(n = 90) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (n - 1));
  return { start: fmtDate(start), end: fmtDate(end) };
}

// pivot respons trend {date,severity,count} -> {date, critical, high, ...}
function toSeries(rows) {
  const byDate = new Map();
  const norm = (s) => (s || "").toLowerCase();
  for (const r of rows || []) {
    const d = r.date || r.day || r.dt || r.bucket_date;
    if (!d) continue;
    const sev = norm(r.severity || r.level);
    const c = Number(r.count || r.total || 0);
    if (!byDate.has(d)) {
      byDate.set(d, {
        date: d,
        critical: 0,
        high: 0,
        medium: 0,
        low: 0,
        unknown: 0,
      });
    }
    const rec = byDate.get(d);
    if (sev === "critical") rec.critical += c;
    else if (sev === "high") rec.high += c;
    else if (sev === "medium") rec.medium += c;
    else if (sev === "low") rec.low += c;
    else rec.unknown += c;
  }
  // urutkan berdasarkan date ASC
  return Array.from(byDate.values()).sort((a, b) => (a.date > b.date ? 1 : -1));
}

// pill chip
function Pill({ active, children, onClick }) {
  return (
    <button
      onClick={onClick}
      className={[
        "whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition",
        active
          ? "bg-blue-600 text-white border-blue-600 shadow-sm"
          : "bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50",
      ].join(" ")}
    >
      {children}
    </button>
  );
}

export default function AssetTrendBySeverity({
  // opsional: pakai rentang tanggal global jika sudah ada
  start,
  end,
  // jumlah maksimum pill yang ditampilkan (agar tidak memenuhi baris)
  maxPills = 12,
}) {
  const mounted = useRef(true);
  const [range, setRange] = useState(() => {
    const fallback = lastNDaysRange(90);
    return {
      start: start || fallback.start,
      end: end || fallback.end,
    };
  });

  const [pairs, setPairs] = useState([]); // [{vendor, product, label}]
  const [activeIdx, setActiveIdx] = useState(0);
  const [loadingPairs, setLoadingPairs] = useState(false);

  const [data, setData] = useState([]);
  const [loadingTrend, setLoadingTrend] = useState(false);
  const [error, setError] = useState("");

  // Fetch daftar vendor/product asset
  useEffect(() => {
    mounted.current = true;
    const ac = new AbortController();
    async function run() {
      setLoadingPairs(true);
      setError("");
      try {
        // Expect response: [{vendor:"microsoft", product:"exchange_server", label?: "microsoft / exchange_server"}]
        const res = await api.get("/api/assets/vendor-products", {
          signal: ac.signal,
        });
        const rows = Array.isArray(res?.data) ? res.data : [];
        const mapped = rows.map((r) => ({
          vendor: r.vendor ?? r.VENDOR ?? "",
          product: r.product ?? r.PRODUCT ?? "",
          label:
            r.label ||
            `${(r.vendor ?? "").toLowerCase()} / ${(
              r.product ?? ""
            ).toLowerCase()}`.replace(/\s+/g, "_"),
        }));
        // jika kosong, tetap sediakan placeholder agar UI tidak error
        setPairs(mapped.length ? mapped.slice(0, maxPills) : []);
        setActiveIdx(0);
      } catch (e) {
        if (!isAbort(e)) {
          // silent: biarkan tanpa pill jika endpoint belum ada
          setPairs([]);
        }
      } finally {
        if (mounted.current) setLoadingPairs(false);
      }
    }
    run();
    return () => {
      mounted.current = false;
      ac.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxPills]);

  const activePair = useMemo(
    () => pairs[activeIdx] || null,
    [pairs, activeIdx]
  );

  // Fetch trend ketika pair/range berubah
  useEffect(() => {
    const ac = new AbortController();
    async function run() {
      setLoadingTrend(true);
      setError("");
      try {
        const params = {
          start: range.start,
          end: range.end,
          vendor: activePair?.vendor || undefined,
          product: activePair?.product || undefined,
        };
        const res = await api.get("/api/cves/trend", {
          params,
          signal: ac.signal,
        });
        const series = toSeries(res?.data || []);
        setData(series);
      } catch (e) {
        if (!isAbort(e)) {
          setError("Gagal memuat data tren.");
          setData([]);
        }
      } finally {
        setLoadingTrend(false);
      }
    }
    run();
    return () => ac.abort();
  }, [activePair, range.start, range.end]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div className="flex flex-col gap-1 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-800">
            Tren CVE per Severity{" "}
            <span className="font-normal text-slate-500">
              (berdasarkan vendor + product aset)
            </span>
          </h3>
          <div className="text-xs text-slate-500">
            Periode{" "}
            <span className="font-medium text-slate-700">{range.start}</span>{" "}
            s/d <span className="font-medium text-slate-700">{range.end}</span>
          </div>
        </div>

        {/* Pills vendor/product */}
        <div className="mt-2 flex items-center gap-2 overflow-x-auto pb-1">
          {loadingPairs ? (
            <div className="text-xs text-slate-500">
              Memuat pasangan vendor/product…
            </div>
          ) : pairs.length ? (
            pairs.map((p, i) => (
              <Pill
                key={`${p.vendor}:${p.product}:${i}`}
                active={i === activeIdx}
                onClick={() => setActiveIdx(i)}
              >
                {p.label}
              </Pill>
            ))
          ) : (
            <div className="text-xs text-slate-500">
              Tidak ada daftar vendor/product aset. (Endpoint{" "}
              <code>/api/assets/vendor-products</code> belum tersedia?)
            </div>
          )}
        </div>
      </div>

      {/* Chart area */}
      <div className="px-3 pb-5 sm:px-5">
        <div className="h-[320px] w-full">
          <LineChartBySeverity
            loading={loadingTrend}
            data={data}
            emptyText={
              error ||
              (activePair
                ? "Belum ada data tren untuk pasangan ini."
                : "Pilih vendor / product aset untuk melihat tren.")
            }
          />
        </div>
      </div>
    </div>
  );
}
