// src/components/ImportSbomModal.jsx
import React, { useMemo, useState } from "react";
import api from "../../services/api";

function guessItemsFromCycloneDX(json) {
  const comps = Array.isArray(json?.components) ? json.components : [];
  return comps.map((c, idx) => ({
    id: c.bomRef || c.purl || idx,
    vendor: c?.manufacturer?.name || c?.publisher || "",
    product: c?.name || "",
    version: c?.version || "",
    name: `${c?.name || "component"}-${c?.version || "unknown"}`,
    type: "Application",
  }));
}

function guessItemsFromSpdx(json) {
  const pkgs = Array.isArray(json?.packages) ? json.packages : [];
  return pkgs.map((p, idx) => ({
    id: p?.SPDXID || p?.externalRefs?.[0]?.referenceLocator || idx,
    vendor: p?.supplier
      ? String(p.supplier).replace(/^Organization:\s*/i, "")
      : "",
    product: p?.name || "",
    version: p?.versionInfo || "",
    name: `${p?.name || "pkg"}-${p?.versionInfo || "unknown"}`,
    type: "Application",
  }));
}

function toPreviewRows(items) {
  return items.slice(0, 50);
}

export default function ImportSbomModal({ onClose, onImported }) {
  const [raw, setRaw] = useState(null);
  const [items, setItems] = useState([]);
  const [log, setLog] = useState("");
  const [importing, setImporting] = useState(false);

  const total = items.length;

  const handleFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const txt = await f.text();
      const json = JSON.parse(txt);
      setRaw(json);
      let arr = [];
      if (json?.bomFormat === "CycloneDX") arr = guessItemsFromCycloneDX(json);
      else if (json?.spdxVersion || json?.SPDXID)
        arr = guessItemsFromSpdx(json);
      else {
        // best effort generic
        arr = Array.isArray(json?.components)
          ? guessItemsFromCycloneDX(json)
          : [];
      }
      // de-duplicate by name+version
      const dedup = {};
      arr.forEach((x) => {
        const k = `${x.product}|${x.version}`.toLowerCase();
        if (!dedup[k]) dedup[k] = x;
      });
      setItems(Object.values(dedup));
      setLog(
        `Detected ${arr.length} components → ${
          Object.keys(dedup).length
        } unique.`
      );
    } catch (err) {
      setLog("Parsing error: " + (err?.message || String(err)));
    }
  };

  const preview = useMemo(() => toPreviewRows(items), [items]);

  const doImport = async () => {
    if (!items.length) return;
    setImporting(true);
    let ok = 0,
      fail = 0;
    for (const it of items) {
      try {
        await api.assets.create({
          name: it.name,
          type: it.type,
          vendor: it.vendor,
          product: it.product,
          version: it.version,
          status: "Active",
          environment: "Prod",
        });
        ok++;
      } catch (e) {
        fail++;
      }
    }
    setImporting(false);
    setLog((l) => `${l}\nImported: ${ok} ok, ${fail} failed`);
    onImported?.(ok, fail);
  };

  return (
    <div className="fixed inset-0 z-50">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="absolute inset-x-0 top-10 mx-auto w-[95%] md:w-[900px] rounded-2xl overflow-hidden shadow-2xl">
        <div className="bg-white dark:bg-gray-950 border dark:border-gray-800">
          <div className="p-4 border-b dark:border-gray-800 flex items-center justify-between">
            <h3 className="text-lg font-semibold">
              Import SBOM (CycloneDX/SPDX JSON)
            </h3>
            <button
              onClick={onClose}
              className="px-2 py-1 rounded-lg border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
            >
              Close
            </button>
          </div>

          <div className="p-4 space-y-3">
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleFile}
            />
            {log && (
              <pre className="text-xs p-2 rounded-lg bg-gray-50 dark:bg-gray-900 border dark:border-gray-800">
                {log}
              </pre>
            )}

            {!items.length ? (
              <div className="text-sm text-gray-500">
                Pilih file SBOM untuk melihat preview.
              </div>
            ) : (
              <>
                <div className="text-sm font-medium">
                  Preview ({preview.length} / {total})
                </div>
                <div className="overflow-auto border rounded-xl dark:border-gray-800">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 dark:bg-gray-900/60">
                      <tr>
                        <th className="px-3 py-2 text-left">Product</th>
                        <th className="px-3 py-2 text-left">Version</th>
                        <th className="px-3 py-2 text-left">Vendor</th>
                        <th className="px-3 py-2 text-left">Name</th>
                        <th className="px-3 py-2 text-left">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y dark:divide-gray-800">
                      {preview.map((x) => (
                        <tr key={x.id}>
                          <td className="px-3 py-2">{x.product}</td>
                          <td className="px-3 py-2">{x.version}</td>
                          <td className="px-3 py-2">{x.vendor}</td>
                          <td className="px-3 py-2">{x.name}</td>
                          <td className="px-3 py-2">{x.type}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-end">
                  <button
                    onClick={doImport}
                    disabled={importing}
                    className="px-3 py-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {importing ? "Importing…" : `Import ${total} assets`}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
