// src/pages/CveSearch.jsx
import React, { useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";

export default function CveSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await axios.get(
        `/api/cves/search?q=${encodeURIComponent(query)}`
      );
      setResults(res.data);
    } catch (err) {
      console.error("Search failed:", err);
      setResults([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    handleSearch();
  };

  return (
    <div className="p-6 bg-white min-h-screen">
      <h1 className="text-2xl font-bold mb-4">Search CVEs</h1>

      <form onSubmit={handleSubmit} className="flex mb-4">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Enter keyword..."
          className="border px-4 py-2 rounded-l w-full focus:outline-none"
        />
        <button
          type="submit"
          className="bg-blue-600 text-white px-4 py-2 rounded-r hover:bg-blue-700 transition"
        >
          Search
        </button>
      </form>

      {loading && <p className="text-gray-500">Loading...</p>}

      <ul className="space-y-2">
        {results.map((cve) => (
          <li
            key={cve.id}
            className="border p-4 rounded shadow-sm hover:bg-gray-50 transition"
          >
            <div className="font-semibold text-blue-700">
              <Link to={`/cve/${cve.id}`}>{cve.id}</Link>
            </div>
            <div className="text-gray-700 truncate">{cve.description}</div>
            <div className="text-sm text-gray-500">
              Severity: {cve.severity} | Score: {cve.cvss_score} | Published:{" "}
              {cve.published_date}
            </div>
          </li>
        ))}
      </ul>

      {results.length === 0 && !loading && (
        <p className="text-gray-500 mt-4">No results found.</p>
      )}
    </div>
  );
}
