// src/components/CveVendorProductVersionFilter.jsx
// FINAL — Cascading filter: Vendor → Product → Version
// - Tidak spam request (pakai api.assets.taxonomyCached / vendorProductsCached)
// - Seed dari topPairs agar dropdown tidak kosong saat awal
// - Versi "*" = All versions
// - Maksimal pilihan dikontrol via prop maxSelected

import React, { useEffect, useMemo, useState } from "react";
import api from "../../services/api";

/** Bentuk internal taxonomy yang dipakai di FE:
 * {
 *   [vendor]: {
 *     [product]: string[]  // daftar versi (boleh kosong / ['*'])
 *   }
 * }
 */
function buildTaxonomy(raw) {
  const map = {};
  if (!raw) return map;

  // Jika sudah object bertingkat {vendor:{product:[vers...]}}
  if (typeof raw === "object" && !Array.isArray(raw)) {
    for (const [v, prodMap] of Object.entries(raw)) {
      map[v] = map[v] || {};
      for (const [p, vers] of Object.entries(prodMap || {})) {
        const arr = Array.isArray(vers) ? vers : [];
        map[v][p] = arr.length ? arr : ["*"];
      }
    }
    return map;
  }

  // Jika array datar (triple)
  if (Array.isArray(raw)) {
    for (const row of raw) {
      const v = (row.vendor ?? row.VENDOR ?? "").toString();
      const p = (row.product ?? row.PRODUCT ?? "").toString();
      const ver = (row.version ?? row.VERSION ?? "").toString();
      if (!v || !p) continue;
      map[v] = map[v] || {};
      map[v][p] = map[v][p] || [];
      const vv = ver || "*";
      if (!map[v][p].includes(vv)) map[v][p].push(vv);
    }
    // pastikan minimal ["*"]
    for (const v of Object.keys(map)) {
      for (const p of Object.keys(map[v])) {
        if (!map[v][p].length) map[v][p] = ["*"];
      }
    }
    return map;
  }

  return map;
}

/** Bangun taxonomy dari seedPairs (Top Pairs) → {vendor: {product: ["*"]}} */
function buildFromSeedPairs(pairs = []) {
  const map = {};
  (pairs || []).forEach((row) => {
    const v = (row.vendor || "").toString();
    const p = (row.product || "").toString();
    if (!v || !p) return;
    map[v] = map[v] || {};
    map[v][p] = map[v][p] || ["*"];
  });
  return map;
}

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700">
      {children}
      <button
        type="button"
        onClick={onRemove}
        className="ml-1 rounded-full border border-transparent px-1 text-slate-500 hover:text-slate-700"
        aria-label="Remove"
        title="Remove"
      >
        ×
      </button>
    </span>
  );
}

export default function CveVendorProductVersionFilter({
  selected = [], // [{vendor, product, version?}]
  onAdd, // (item) => void
  onRemove, // (index) => void
  onClear, // () => void
  maxSelected = 3,
  seedPairs = [], // array dari Top Pairs untuk fallback awal
  className = "",
}) {
  const [loading, setLoading] = useState(false);
  const [taxonomy, setTaxonomy] = useState({}); // map vendor->product->versions

  const [vendor, setVendor] = useState("");
  const [product, setProduct] = useState("");
  const [version, setVersion] = useState("");

  // 1) Seed awal dari topPairs agar dropdown tidak kosong
  useEffect(() => {
    const seeded = buildFromSeedPairs(seedPairs);
    if (Object.keys(seeded).length > 0 && Object.keys(taxonomy).length === 0) {
      setTaxonomy(seeded);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedPairs]);

  // 2) Fetch taxonomy dari BE (cached + single-flight) hanya saat mount,
  //    agar tidak spam. Jika BE belum punya versi, fallback ke vendor-products.
  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        // coba taxonomy penuh lebih dulu (vendor>product>versions)
        let data = await api.assets.taxonomyCached().catch(() => null);

        // fallback: vendor-products (tanpa versi) → jadikan "*" (All versions)
        if (!data) {
          const vp = await api.assets.vendorProductsCached().catch(() => null);
          if (Array.isArray(vp)) {
            data = vp.map((x) => ({
              vendor: x.vendor,
              product: x.product,
              version: "*",
            }));
          }
        }

        if (!alive) return;

        const built = buildTaxonomy(data);
        if (Object.keys(built).length > 0) {
          setTaxonomy(built);
        } else {
          // fallback terakhir ke seedPairs (tidak overwrite bila sudah ada)
          setTaxonomy((prev) =>
            Object.keys(prev).length ? prev : buildFromSeedPairs(seedPairs)
          );
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
    // kosong: hanya saat mount; seedPairs ditangani effect terpisah
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const vendors = useMemo(
    () => Object.keys(taxonomy).sort((a, b) => a.localeCompare(b)),
    [taxonomy]
  );
  const products = useMemo(() => {
    if (!vendor || !taxonomy[vendor]) return [];
    return Object.keys(taxonomy[vendor]).sort((a, b) => a.localeCompare(b));
  }, [vendor, taxonomy]);
  const versions = useMemo(() => {
    if (!vendor || !product) return [];
    const list = taxonomy[vendor]?.[product] || [];
    return list.length ? list : ["*"];
  }, [vendor, product, taxonomy]);

  // Reset child saat parent berubah
  useEffect(() => {
    setProduct("");
    setVersion("");
  }, [vendor]);
  useEffect(() => {
    setVersion("");
  }, [product]);

  const canAdd = vendor && product && selected.length < maxSelected;

  const handleAdd = () => {
    if (!canAdd) return;
    const ver = version || "*";
    const candidate = { vendor, product, version: ver };
    const exists = selected.some(
      (s) =>
        s.vendor === candidate.vendor &&
        s.product === candidate.product &&
        (s.version || "*") === (candidate.version || "*")
    );
    if (!exists && onAdd) onAdd(candidate);
  };

  const onKeyDownAdd = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAdd();
    }
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {/* Controls */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Vendor
          </label>
          <select
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            disabled={!vendors.length}
            aria-label="Vendor selector"
          >
            <option value="">
              {vendors.length
                ? "Pilih vendor"
                : loading
                ? "Memuat vendor…"
                : "Vendor belum tersedia"}
            </option>
            {vendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Product
          </label>
          <select
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={product}
            onChange={(e) => setProduct(e.target.value)}
            disabled={!vendor || !products.length}
            aria-label="Product selector"
          >
            <option value="">
              {!vendor
                ? "Pilih vendor dulu"
                : products.length
                ? "Pilih product"
                : "Tidak ada product"}
            </option>
            {products.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-1">
          <label className="mb-1 block text-xs font-medium text-slate-600">
            Version
          </label>
          <select
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            onKeyDown={onKeyDownAdd}
            disabled={!product || !versions.length}
            aria-label="Version selector"
          >
            <option value="">
              {versions.length ? "All versions" : "Tidak ada versi"}
            </option>
            {versions.map((v) => (
              <option key={v} value={v}>
                {v === "*" ? "All versions" : v}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleAdd}
          disabled={!canAdd}
          className={`rounded-xl px-3 py-2 text-sm font-medium transition ${
            canAdd
              ? "bg-blue-600 text-white hover:bg-blue-700"
              : "bg-slate-200 text-slate-500 cursor-not-allowed"
          }`}
          title={
            selected.length >= maxSelected
              ? `Maksimal ${maxSelected} pilihan`
              : ""
          }
        >
          Tambahkan ke Tren
        </button>
        {selected.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Clear
          </button>
        )}
        <div className="text-xs text-slate-500">
          {selected.length}/{maxSelected} dipilih
        </div>
      </div>

      {/* Selected chips */}
      {!!selected.length && (
        <div className="flex flex-wrap gap-2">
          {selected.map((s, idx) => (
            <Chip
              key={`${s.vendor}:${s.product}:${s.version || "*"}`}
              onRemove={() => onRemove?.(idx)}
            >
              {s.vendor} / {s.product}
              {s.version && s.version !== "*" ? ` @ ${s.version}` : ""}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}
