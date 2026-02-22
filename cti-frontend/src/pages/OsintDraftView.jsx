// src/pages/OsintDraftView.jsx — FULL FINAL VERSION

import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { GET } from "../services/api";

export default function OsintDraftView() {
  const { id } = useParams();
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);

  async function fetchDraft() {
    if (!id) {
      setDraft(null);
      setLoading(false);
      return;
    }

    try {
      const safeId = encodeURIComponent(String(id || ""));
      let data = null;

      try {
        data = await GET(`/api/osint/drafts/${safeId}`);
      } catch {
        data = await GET(`/osint/draft/${safeId}`);
      }

      setDraft(data);
    } catch (err) {
      console.error("Failed to fetch draft:", err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDraft();
  }, [id]);

  if (loading) {
    return (
      <div className="p-6 text-center text-gray-500 dark:text-gray-300">
        Loading article...
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="p-6 text-center text-red-500">
        Draft not found or unavailable.
      </div>
    );
  }

  const { title, created_at, source, structured } = draft;

  return (
    <div className="max-w-5xl mx-auto py-10 px-4">
      {/* Back Button */}
      <div className="mb-6">
        <Link
          to="/osint-draft-management"
          className="text-blue-600 dark:text-blue-400 hover:underline"
        >
          ← Back to Draft Management
        </Link>
      </div>

      {/* Title */}
      <h1 className="text-4xl font-bold mb-3 dark:text-white">{title}</h1>

      {/* Article Metadata */}
      <div className="text-gray-600 dark:text-gray-400 mb-8">
        <p>
          <span className="font-semibold">Source:</span> {source || "Unknown"}
        </p>
        <p>
          <span className="font-semibold">Created:</span>{" "}
          {new Date(created_at).toLocaleString()}
        </p>
      </div>

      <div className="border-t border-gray-300 dark:border-gray-600 my-6"></div>

      {/* EXECUTIVE SUMMARY */}
      {structured?.executive_summary && (
        <Section
          title="Executive Summary"
          content={structured.executive_summary}
        />
      )}

      {/* THREAT OVERVIEW */}
      {structured?.threat_overview && (
        <Section title="Threat Overview" content={structured.threat_overview} />
      )}

      {/* TECHNICAL ANALYSIS */}
      {structured?.technical_analysis && (
        <Section
          title="Technical Analysis"
          content={structured.technical_analysis}
        />
      )}

      {/* IOC */}
      {structured?.iocs && <IOCSection iocs={structured.iocs} />}

      {/* MITRE */}
      {structured?.mitre_tactics && (
        <Section
          title="MITRE ATT&CK Tactics"
          content={structured.mitre_tactics}
        />
      )}

      {/* RECOMMENDATION */}
      {structured?.recommendation && (
        <Section title="Recommendation" content={structured.recommendation} />
      )}
    </div>
  );
}

function Section({ title, content }) {
  return (
    <div className="mb-10">
      <h2 className="text-2xl font-semibold mb-3 dark:text-white">{title}</h2>
      <p className="text-gray-800 dark:text-gray-300 leading-relaxed whitespace-pre-line">
        {content}
      </p>
    </div>
  );
}

function IOCSection({ iocs }) {
  return (
    <div className="mb-10">
      <h2 className="text-2xl font-semibold mb-3 dark:text-white">
        Indicators of Compromise (IOC)
      </h2>
      <div className="overflow-x-auto">
        <table className="min-w-full border border-gray-300 dark:border-gray-600 text-left text-sm">
          <thead className="bg-gray-100 dark:bg-gray-700 dark:text-gray-200">
            <tr>
              <th className="p-3 border">Type</th>
              <th className="p-3 border">Value</th>
            </tr>
          </thead>
          <tbody>
            {iocs.map((item, index) => (
              <tr key={index} className="border dark:border-gray-600">
                <td className="p-3 capitalize">{item.type}</td>
                <td className="p-3">{item.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
