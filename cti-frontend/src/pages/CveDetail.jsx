// src/pages/CveDetail.jsx
import React, { useEffect, useState, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import html2pdf from "html2pdf.js";
import Tippy from "@tippyjs/react";
import "tippy.js/dist/tippy.css";
import { fetchCveById } from "../services/api";

import CveHeader from "../components/CveDetail/CveHeader";
import CveMetadata from "../components/CveDetail/CveMetadata";
import CveMetrics from "../components/CveDetail/CveMetrics";
import CveAffectedProducts from "../components/CveDetail/CveAffectedProducts";
import CveReferences from "../components/CveDetail/CveReferences";
import CveTimeline from "../components/CveDetail/CveTimeline";
import CveCvssChart from "../components/CveDetail/CveCvssChart";

export default function CveDetail() {
  const { id } = useParams();
  const [cveData, setCveData] = useState(null);
  const [filterVendor, setFilterVendor] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const contentRef = useRef();

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchCveById(id, true);
        if (data && data.exists === false) {
          setError(`Detail untuk ${id} belum tersedia.`);
        } else {
          setCveData(data);
        }
      } catch (err) {
        setError(err.message || "Failed to fetch CVE data");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  const handleExportJson = () => {
    if (!cveData) return;
    const blob = new Blob([JSON.stringify(cveData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${cveData.id || id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleShareTelegram = () => {
    if (!cveData) return;
    const message = `🛡️ *${cveData.id}*\nSeverity: *${
      cveData.severity
    }*\nCVSS: ${cveData.cvss_score}\n${cveData.description?.slice(0, 200)}...`;
    const url = `https://t.me/share/url?url=${encodeURIComponent(
      window.location.href
    )}&text=${encodeURIComponent(message)}`;
    window.open(url, "_blank");
  };

  const handleExportPDF = () => {
    if (!contentRef.current) return;
    html2pdf()
      .set({ margin: 0.5, filename: `${id}.pdf`, html2canvas: { scale: 2 } })
      .from(contentRef.current)
      .save();
  };

  const handleFilterChange = (e) => {
    setFilterVendor(e.target.value);
  };

  const filteredConfig = filterVendor
    ? {
        ...cveData?.configurations,
        nodes: cveData?.configurations?.nodes
          ?.map((node) => ({
            ...node,
            cpeMatch: node.cpeMatch?.filter((cpe) =>
              cpe.criteria.toLowerCase().includes(filterVendor.toLowerCase())
            ),
          }))
          ?.filter((node) => node.cpeMatch?.length > 0),
      }
    : cveData?.configurations;

  return (
    <div className="min-h-screen bg-gray-50 p-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
          <Link to="/dashboard" className="text-blue-600 hover:underline">
            ← Back to Dashboard
          </Link>
          {!loading && !error && cveData && (
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={handleExportJson}
                className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
              >
                Export JSON
              </button>
              <button
                onClick={handleExportPDF}
                className="bg-purple-600 text-white px-4 py-2 rounded hover:bg-purple-700"
              >
                Export PDF
              </button>
              <button
                onClick={handleShareTelegram}
                className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700"
              >
                Share Telegram
              </button>
            </div>
          )}
        </div>

        {!loading && !error && cveData && (
          <div className="mb-4">
            <label htmlFor="filter" className="text-sm text-gray-600 mr-2">
              Filter by Vendor:
            </label>
            <input
              id="filter"
              type="text"
              value={filterVendor}
              onChange={handleFilterChange}
              placeholder="e.g. apple"
              className="border px-3 py-1 rounded shadow-sm focus:ring focus:ring-blue-100"
            />
          </div>
        )}

        {loading && (
          <div className="max-w-4xl mx-auto p-6 bg-white rounded-lg shadow animate-pulse space-y-4">
            <div className="h-6 bg-gray-200 rounded w-1/3"></div>
            <div className="h-4 bg-gray-200 rounded w-3/4"></div>
            <div className="h-4 bg-gray-200 rounded w-2/4"></div>
            <div className="h-4 bg-gray-200 rounded w-2/3"></div>
            <div className="h-6 bg-gray-200 rounded w-1/4 mt-4"></div>
          </div>
        )}

        {error && (
          <div className="text-center text-red-500 font-semibold">{error}</div>
        )}

        {!loading && !error && cveData && (
          <div
            ref={contentRef}
            className="bg-white rounded-lg shadow-lg p-6 space-y-6"
          >
            <CveHeader
              id={cveData.id || id}
              description={cveData.description}
            />
            <Tippy content="Tanggal diterbitkan, CVSS Score dan tingkat keparahan.">
              <div className="flex flex-col sm:flex-row sm:items-center sm:gap-6">
                <CveCvssChart score={cveData.cvss_score} />
                <CveMetadata
                  publishedDate={cveData.published_date}
                  cvss={cveData.cvss_score}
                  severity={cveData.severity}
                />
              </div>
            </Tippy>
            <Tippy content="Detail CVSS seperti attack vector, impact dan exploitability.">
              <div>
                <CveMetrics metrics={cveData.metrics} />
              </div>
            </Tippy>
            <Tippy content="Produk atau sistem yang teridentifikasi terdampak.">
              <div>
                <CveAffectedProducts configurations={filteredConfig} />
              </div>
            </Tippy>
            <CveReferences references={cveData.references} />
            <CveTimeline
              published={cveData.published_date}
              modified={cveData.lastModified}
            />
          </div>
        )}
      </div>
    </div>
  );
}
