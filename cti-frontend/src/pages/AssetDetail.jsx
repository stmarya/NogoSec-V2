import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { getAssetById } from "../services/api";

export default function AssetDetail() {
  const { id } = useParams();
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await getAssetById(id);
        setAsset(data);
      } catch (e) {
        setError(e?.message || "Failed to load asset");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  if (loading) return <div className="p-6">Loading...</div>;
  if (error) return <div className="p-6 text-red-600">{error}</div>;
  if (!asset) return <div className="p-6">Not found</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{asset.name}</h1>
        <Link to="/assets" className="px-3 py-2 rounded-lg border">
          ← Back
        </Link>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl shadow bg-white">
          <div className="text-sm text-gray-500">Version</div>
          <div className="text-lg">{asset.version ?? "unknown"}</div>
        </div>
        <div className="p-4 rounded-2xl shadow bg-white">
          <div className="text-sm text-gray-500">Out-of-Date?</div>
          <span
            className={`px-2 py-1 rounded-lg text-sm ${
              asset.is_outdated
                ? "bg-red-100 text-red-700"
                : "bg-green-100 text-green-700"
            }`}
          >
            {asset.is_outdated ? "Yes" : "No"}
          </span>
        </div>
        <div className="p-4 rounded-2xl shadow bg-white">
          <div className="text-sm text-gray-500">Risk Score</div>
          <div className="mt-2 h-2 w-full bg-gray-200 rounded">
            <div
              className="h-2 rounded"
              style={{ width: `${asset.risk_score || 0}%` }}
            />
          </div>
          <div className="text-sm mt-1">{asset.risk_score || 0}</div>
        </div>
      </div>

      {Array.isArray(asset.affected_cves) && asset.affected_cves.length > 0 && (
        <div className="p-4 rounded-2xl shadow bg-white">
          <h2 className="font-semibold mb-3">Related CVEs</h2>
          <ul className="list-disc pl-5 space-y-1">
            {asset.affected_cves.map((c) => (
              <li key={c.id || c.cve_id}>
                <span className="font-mono">{c.cve_id || c.id}</span> —{" "}
                {c.summary || c.description || ""}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
