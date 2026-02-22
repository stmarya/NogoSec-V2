import React, { useEffect, useMemo, useState } from "react";
import { fetchCveById } from "../services/api";
import Badge from "./Badge";
import { formatDate } from "../utils/date";

export default function CveDetailDrawer({ isOpen, onClose, cve }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("cvssMetricV31");

  const NotSpec = <span className="italic text-gray-400 text-sm">Not specified</span>;

  // -------- helpers untuk baca field dari 2 gaya schema --------
  const getPublished = (d) => d?.published_date || d?.published || null;
  const getLastModified = (d) => d?.lastModified || d?.last_modified || null;
  const getSource = (d) => d?.source || d?.sourceIdentifier || null;
  const getDescription = (d) =>
    d?.description ||
    d?.descriptions?.find?.((x) => x.lang === "en")?.value ||
    "";
  const getVector = (d, metric) =>
    d?.vectorString ||
    d?.vector ||
    metric?.cvssData?.vectorString ||
    metric?.vectorString ||
    null;
  const getCvssVersion = (d, metric) =>
    d?.cvss_version ||
    metric?.cvssData?.version ||
    ((getVector(d, metric) || "").startsWith("CVSS:") &&
      getVector(d, metric).split(":")[1]?.split("/")[0]) ||
    null;
  const getExploitability = (d, metric) =>
    d?.exploitabilityScore ?? metric?.exploitabilityScore ?? null;
  const getImpact = (d, metric) =>
    d?.impactScore ?? metric?.impactScore ?? null;

  // Normalisasi configurations → array "groups" yang punya nodes
  const asConfigGroups = (cfg) => {
    if (!cfg) return [];
    if (Array.isArray(cfg)) return cfg; // array of groups {nodes:[...]}
    if (typeof cfg === "object") return [{ nodes: cfg.nodes || [] }];
    return [];
  };

  // Ambil detail saat dibuka
  useEffect(() => {
    let cancelled = false;
    async function run() {
      if (!isOpen || !cve?.id) return;
      setLoading(true);
      try {
        const data = await fetchCveById(cve.id, true);
        if (cancelled) return;
        setDetail(data);

        // pilih tab metric default: v3.1 → v3.0 → v2
        const m = data?.metrics || {};
        if (Array.isArray(m.cvssMetricV31) && m.cvssMetricV31.length)
          setActiveTab("cvssMetricV31");
        else if (Array.isArray(m.cvssMetricV30) && m.cvssMetricV30.length)
          setActiveTab("cvssMetricV30");
        else if (Array.isArray(m.cvssMetricV2) && m.cvssMetricV2.length)
          setActiveTab("cvssMetricV2");
      } catch (e) {
        console.error("fetchCveById failed:", e);
        setDetail(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, cve?.id]);

  // Tabs metrics yang tersedia
  const metricsTabs = useMemo(() => {
    const m = detail?.metrics || {};
    const order = ["cvssMetricV31", "cvssMetricV30", "cvssMetricV2"];
    return order.filter((k) => Array.isArray(m[k]) && m[k].length > 0);
  }, [detail]);

  // Metric aktif (ambil entry pertama)
  const activeMetric = useMemo(() => {
    const m = detail?.metrics || {};
    const arr = m?.[activeTab];
    return Array.isArray(arr) && arr.length ? arr[0] : null;
  }, [detail, activeTab]);

  const severity =
    detail?.severity ||
    activeMetric?.cvssData?.baseSeverity ||
    activeMetric?.baseSeverity;

  const score =
    detail?.cvss_score ||
    activeMetric?.cvssData?.baseScore ||
    activeMetric?.baseScore;

  const vector = getVector(detail, activeMetric);
  const cvssVersion = getCvssVersion(detail, activeMetric);
  const exploitability = getExploitability(detail, activeMetric);
  const impact = getImpact(detail, activeMetric);

  const refs = useMemo(() => {
    const r = detail?.references;
    return Array.isArray(r) ? r : [];
  }, [detail]);

  // Weaknesses: dukung array of string atau object
  const weaknesses = useMemo(() => {
    const w = detail?.weaknesses;
    if (!Array.isArray(w)) return [];
    return w.map((it) => {
      if (typeof it === "string") return { id: it, source: NotSpec };
      const val =
        it?.description?.[0]?.value ||
        it?.description?.value ||
        it?.cwe?.id ||
        it?.id ||
        null;
      return { id: val || NotSpec, source: it?.source || NotSpec };
    });
  }, [detail]);

  // Build rows CPE (grouped seperti versi lama)
  const configGroups = useMemo(
    () => asConfigGroups(detail?.configurations),
    [detail]
  );
  
  // Helper recursive collect matches
  const getAllMatches = (node) => {
      let m = node?.cpeMatch ?? node?.cpe_matches ?? [];
      const children = node?.children ?? node?.nodes ?? [];
      if (Array.isArray(children)) {
          children.forEach(child => {
              m = m.concat(getAllMatches(child));
          });
      }
      return m;
  };

  if (!isOpen) return null;

  const closeAll = () => {
    onClose?.();
    setDetail(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-center items-center">
      {/* backdrop */}
      <div className="absolute inset-0 bg-black/30" onClick={closeAll} />

      {/* modal */}
      <div className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-gray-800 shadow-xl rounded-lg">
        <div className="p-6">
          {/* header */}
          <div className="flex justify-between items-start gap-4 mb-2">
            <div>
              <div className="flex items-center gap-3">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-gray-100">
                  {(detail?.id || cve?.id) + " Detail"}
                </h2>
                <Badge
                  severity={severity}
                  className="text-xs px-2 py-0.5 rounded font-semibold"
                />
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
                <span>
                  Published: {formatDate(getPublished(detail)) || NotSpec}
                </span>
                <span>
                  Last Modified: {formatDate(getLastModified(detail)) || NotSpec}
                </span>
                <span>
                  CVSS{cvssVersion ? ` v${cvssVersion}` : ""} Score:{" "}
                  {score ?? NotSpec}
                </span>
                <span>Source: {getSource(detail) || NotSpec}</span>
                {"known_exploited" in (detail || {}) && (
                  <span>
                    Known Exploited: {detail.known_exploited ? "Yes" : "No"}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={closeAll}
              className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              aria-label="Close"
            >
              ✕
            </button>
          </div>

          {/* body */}
          {loading || !detail ? (
            <p className="text-center py-6">Loading...</p>
          ) : (
            <>
              {/* Description */}
              <h3 className="text-lg font-semibold mb-2">Description</h3>
              <p className="mb-6 text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                {getDescription(detail) || "No description available."}
              </p>

              {/* Metrics */}
              <h3 className="text-lg font-semibold mb-2">Metrics</h3>
              <div className="mb-6">
                {metricsTabs.length ? (
                  <>
                    <div className="flex space-x-2 border-b">
                      {metricsTabs.map((k) => (
                        <button
                          key={k}
                          onClick={() => setActiveTab(k)}
                          className={`px-4 py-2 -mb-px ${
                            activeTab === k ? "border-b-2 font-semibold" : ""
                          }`}
                          title={k}
                        >
                          {k === "cvssMetricV31"
                            ? "CVSS v3.1"
                            : k === "cvssMetricV30"
                            ? "CVSS v3.0"
                            : "CVSS v2.0"}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}

                <div className="p-4 border rounded mt-2 bg-gray-50 dark:bg-gray-900">
                  <p>
                    <strong>Vector:</strong> {vector || NotSpec}
                  </p>
                  <p>
                    <strong>Base Score:</strong> {score ?? NotSpec}
                  </p>
                  <p>
                    <strong>Severity:</strong> {severity || NotSpec}
                  </p>
                  {(exploitability ?? impact) !== null && (
                    <div className="grid grid-cols-2 gap-3 mt-2">
                      {" "}
                      <div>
                        <strong>Exploitability:</strong> {exploitability ?? NotSpec}
                      </div>
                      <div>
                        <strong>Impact:</strong> {impact ?? NotSpec}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* References */}
              <h3 className="text-lg font-semibold mb-2">References</h3>
              <table className="w-full table-auto mb-6 border-collapse">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-900/40">
                    <th className="px-4 py-2 text-left">URL</th>
                    <th className="px-4 py-2 text-left">Tags</th>
                  </tr>
                </thead>
                <tbody>
                  {refs.length === 0 ? (
                    <tr>
                      <td className="px-4 py-2" colSpan={2}>
                        {NotSpec}
                      </td>
                    </tr>
                  ) : (
                    refs.map((ref, idx) => {
                      const url =
                        ref?.url ?? (typeof ref === "string" ? ref : "");
                      const tags = Array.isArray(ref?.tags) ? ref.tags : [];
                      const name = ref?.name || url || `Ref #${idx + 1}`;
                      return (
                        <tr key={idx} className="border-t">
                          <td className="px-4 py-2">
                            {url ? (
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-blue-600 hover:underline break-all"
                              >
                                {name}
                              </a>
                            ) : (
                              name
                            )}
                          </td>
                          <td className="px-4 py-2 space-x-2">
                            {tags.map((tag) => (
                              <span
                                key={tag}
                                className="bg-gray-200 dark:bg-gray-800 px-2 py-1 rounded text-xs inline-block"
                              >
                                {tag}
                              </span>
                            ))}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>

              {/* Weaknesses */}
              <h3 className="text-lg font-semibold mb-2">
                Weakness Enumeration (CWE)
              </h3>
              <table className="w-full table-auto mb-6 border-collapse">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-900/40">
                    <th className="px-4 py-2 text-left">CWE-ID</th>
                    <th className="px-4 py-2 text-left">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {weaknesses.length === 0 ? (
                    <tr>
                      <td className="px-4 py-2" colSpan={2}>
                        {NotSpec}
                      </td>
                    </tr>
                  ) : (
                    weaknesses.map((w, idx) => (
                      <tr key={idx} className="border-t">
                        <td className="px-4 py-2">{w.id}</td>
                        <td className="px-4 py-2">{w.source}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>

              {/* Configurations */}
              <h3 className="text-lg font-semibold mb-2">
                Affected Software Configurations
              </h3>
              <table className="w-full table-auto mb-6 border-collapse">
                <thead>
                  <tr className="bg-gray-100 dark:bg-gray-900/40">
                    <th className="px-4 py-2 text-left">CPE</th>
                    <th className="px-4 py-2 text-left">Version Start</th>
                    <th className="px-4 py-2 text-left">Version End</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const groups = configGroups;
                    if (!groups.length) {
                      return (
                        <tr>
                          <td className="px-4 py-2" colSpan={3}>
                            {NotSpec}
                          </td>
                        </tr>
                      );
                    }
                    return groups.flatMap((cfg, ci) => {
                      const nodes = cfg?.nodes || [];
                      const rows = [];
                      rows.push(
                        <tr
                          key={`hdr-${ci}`}
                          className="border-t bg-gray-50 dark:bg-gray-900/30"
                        >
                          <td className="px-4 py-2 font-semibold" colSpan={3}>
                            Configuration {ci + 1}
                          </td>
                        </tr>
                      );
                      if (!nodes.length) {
                        rows.push(
                          <tr key={`empty-${ci}`}>
                            <td className="px-4 py-2">{NotSpec}</td>
                            <td className="px-4 py-2">{NotSpec}</td>
                            <td className="px-4 py-2">{NotSpec}</td>
                          </tr>
                        );
                      } else {
                        nodes.forEach((node, ni) => {
                          const matches = getAllMatches(node);
                          if (!matches.length) {
                            rows.push(
                              <tr key={`empty-${ci}-${ni}`}>
                                <td className="px-4 py-2">{NotSpec}</td>
                                <td className="px-4 py-2">{NotSpec}</td>
                                <td className="px-4 py-2">{NotSpec}</td>
                              </tr>
                            );
                          } else {
                            matches.forEach((m, mi) => {
                              rows.push(
                                <tr
                                  key={`${ci}-${ni}-${mi}`}
                                  className="border-t"
                                >
                                  <td className="px-4 py-2 break-all">
                                    {m?.criteria ||
                                      m?.cpe23Uri ||
                                      m?.cpe ||
                                      NotSpec}
                                  </td>
                                  <td className="px-4 py-2">
                                    {m?.versionStartIncluding ??
                                      m?.versionStartExcluding ??
                                      NotSpec}
                                  </td>
                                  <td className="px-4 py-2">
                                    {m?.versionEndIncluding ??
                                      m?.versionEndExcluding ??
                                      NotSpec}
                                  </td>
                                </tr>
                              );
                            });
                          }
                        });
                      }
                      return rows;
                    });
                  })()}
                </tbody>
              </table>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
