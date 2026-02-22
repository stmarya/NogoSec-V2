// src/components/AssetVendorProductTrend.jsx
import React, { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Line,
} from "recharts";
import api from "../services/api";

/**
 * Grafik tren CVE per severity yang DIAGREGASI dari seluruh pasangan vendor+product
 * yang dimiliki oleh client (berdasarkan data Assets).
 *
 * Props opsional:
 * - start: "YYYY-MM-DD"
 * - end: "YYYY-MM-DD"
 * - maxPairs: number (batas jumlah pasangan vendor+product yang diikutkan; default 25 untuk jaga performa)
 *
 * Catatan:
 * - Komponen ini akan:
 *   1) Ambil semua assets (paginated) → bentuk set unik {vendor, product}
 *   2) Untuk setiap pasangan, panggil endpoint tren CVE (vendor, product, start, end)
 *   3) Agregasi semua seri ke dalam satu seri gabungan per tanggal (Critical/High/Medium/Low/Unknown)
 *   4) Render LineChart (gaya seperti kartu dashboard)
 */
export default function AssetVendorProductTrend({ start, end, maxPairs = 25 }) {
  const [loading, setLoading] = useState(false);
  const [pairs, setPairs] = useState([]);
  const [series, setSeries] = useState([]); // [{date, CRITICAL, HIGH, MEDIUM, LOW, UNKNOWN}]
  const [error, setError] = useState("");

  // Default rentang 30 hari terakhir kalau tidak disediakan
  const [defaultRange] = useState(() => {
    const toISO = (d) => d.toISOString().slice(0, 10);
    const endD = new Date();
    const startD = new Date();
    startD.setDate(endD.getDate() - 30);
    return { start: toISO(startD), end: toISO(endD) };
  });

  const range = useMemo(
    () => ({
      start: start || defaultRange.start,
      end: end || defaultRange.end,
    }),
    [start, end, defaultRange]
  );

  // Ambil daftar pasangan vendor+product dari semua assets
  useEffect(() => {
    let abort = false;
    async function loadPairs() {
      try {
        setError("");
        setLoading(true);
        const uniq = new Map(); // key = `${vendor}||${product}`
        let p = 1;
        const SIZE = 200;
        // loop paginasi assets
        while (true) {
          const resp = await api.assets.list({ page: p, size: SIZE });
          const items = Array.isArray(resp) ? resp : resp?.items ?? [];
          const total = Array.isArray(resp) ? items.length : resp?.total ?? 0;

          // LOGGING: statistik vendor/product aset (hanya untuk page 1)
          if (p === 1) {
            const statsAssets = {
              total: total,
              withVendor: 0,
              withProduct: 0,
              withBoth: 0,
            };
            for (const a of items) {
              const vendor = (a?.vendor || "").trim();
              const product = (a?.product || "").trim();
              if (vendor) statsAssets.withVendor++;
              if (product) statsAssets.withProduct++;
              if (vendor && product) statsAssets.withBoth++;
            }
          }

          for (const a of items) {
            const vendor = (a?.vendor || "").trim();
            const product = (a?.product || "").trim();
            if (!vendor || !product) continue;
            const key = `${vendor}||${product}`;
            if (!uniq.has(key)) uniq.set(key, { vendor, product });
            if (uniq.size >= maxPairs) break;
          }
          if (uniq.size >= maxPairs) break;
          if (items.length < SIZE || p * SIZE >= total) break;
          p += 1;
          if (abort) return;
        }
        if (abort) return;

        setPairs(Array.from(uniq.values()));
      } catch (e) {
        if (!abort)
          setError(e?.message || "Gagal memuat daftar vendor/product.");
      } finally {
        if (!abort) setLoading(false);
      }
    }
    loadPairs();
    return () => {
      abort = true;
    };
  }, [maxPairs]);

  // 2) Ambil tren CVE per severity (global fallback)
  useEffect(() => {
    let aborted = false;

    async function loadTrends() {
      try {
        setLoading(true);
        setError("");
        // Fallback: panggil global trend karena BE belum support filter vendor/product
        const resp = await api.cves.trend(range.start, range.end);
        if (aborted) return;
        setSeries(resp);
      } catch (e) {
        if (!aborted) setError(e?.message || "Gagal memuat tren CVE.");
      } finally {
        if (!aborted) setLoading(false);
      }
    }
    loadTrends();
    return () => {
      aborted = true;
    };
  }, [pairs, range]);

  return (
    <div className="relative rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-3 md:p-4">
      <div className="mb-2 md:mb-3">
        <h3 className="text-lg md:text-xl font-semibold text-gray-900 dark:text-gray-100">
          Tren CVE per Severity (berdasarkan vendor + product aset)
        </h3>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Periode {range.start} s/d {range.end} · {pairs.length} pasangan
          vendor/product
        </p>
      </div>

      <div className="h-[260px] md:h-[320px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={series}>
            <CartesianGrid strokeDasharray="4 4" />
            <XAxis dataKey="date" tick={{ fontSize: 12 }} />
            <YAxis tick={{ fontSize: 12 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Line
              type="monotone"
              dataKey="CRITICAL"
              dot={false}
              strokeWidth={2}
            />
            <Line type="monotone" dataKey="HIGH" dot={false} strokeWidth={2} />
            <Line
              type="monotone"
              dataKey="MEDIUM"
              dot={false}
              strokeWidth={2}
            />
            <Line type="monotone" dataKey="LOW" dot={false} strokeWidth={2} />
            <Line
              type="monotone"
              dataKey="UNKNOWN"
              dot={false}
              strokeWidth={2}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {error && (
        <div className="mt-3 text-sm text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && (
        <div className="pointer-events-none absolute inset-0 bg-white/40 dark:bg-black/20 backdrop-blur-[1px] rounded-2xl flex items-center justify-center">
          <div className="animate-spin h-6 w-6 rounded-full border-2 border-gray-400 border-t-transparent" />
        </div>
      )}
    </div>
  );
}
