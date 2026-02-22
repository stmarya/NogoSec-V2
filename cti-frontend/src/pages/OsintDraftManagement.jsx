// src/pages/OsintDraftManagement.jsx
import React, { useEffect, useState, useCallback } from "react";
import { buildApiUrl, readToken } from "../services/api";

function getAuthHeaders() {
  const token = readToken();

  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  return headers;
}

const STATUS_OPTIONS = [
  { value: "", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
];

function StatusBadge({ status }) {
  let color =
    "bg-gray-100 text-gray-800 border border-gray-200 dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700";

  if (status === "pending") {
    color =
      "bg-yellow-100 text-yellow-800 border border-yellow-200 dark:bg-yellow-900/40 dark:text-yellow-200 dark:border-yellow-700";
  } else if (status === "approved") {
    color =
      "bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-200 dark:border-emerald-700";
  } else if (status === "rejected") {
    color =
      "bg-red-100 text-red-800 border border-red-200 dark:bg-red-900/40 dark:text-red-200 dark:border-red-700";
  }

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${color}`}
    >
      {status || "-"}
    </span>
  );
}

export default function OsintDraftManagement() {
  const [drafts, setDrafts] = useState([]);
  const [selectedDraft, setSelectedDraft] = useState(null);

  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const [loading, setLoading] = useState(false);
  const [loadingAction, setLoadingAction] = useState(false);
  const [error, setError] = useState("");

  const fetchDrafts = useCallback(async () => {
    setLoading(true);
    setError("");

    const params = new URLSearchParams();
    if (statusFilter) params.append("status", statusFilter);
    if (search) params.append("q", search);
    params.append("limit", "50");
    params.append("offset", "0");

    try {
      const res = await fetch(
        `${buildApiUrl("/api/osint/drafts")}?${params.toString()}`,
        {
          method: "GET",
          headers: getAuthHeaders(),
          credentials: "include",
        },
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const data = await res.json();
      setDrafts(data || []);
    } catch (err) {
      console.error("Failed to fetch drafts:", err);
      setError("Gagal memuat daftar draft OSINT.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    fetchDrafts();
  }, [fetchDrafts]);

  const handleUpdateStatus = async (draftId, newStatus) => {
    if (!draftId) return;

    if (
      !window.confirm(
        newStatus === "approved"
          ? "Setujui draft ini?"
          : newStatus === "rejected"
            ? "Tolak draft ini?"
            : `Ubah status menjadi '${newStatus}'?`,
      )
    ) {
      return;
    }

    setLoadingAction(true);

    try {
      const res = await fetch(
        buildApiUrl(`/api/osint/drafts/${encodeURIComponent(draftId)}/status`),
        {
          method: "PATCH",
          headers: getAuthHeaders(),
          credentials: "include",
          body: JSON.stringify({ status: newStatus }),
        },
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const updated = await res.json();

      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));

      if (selectedDraft?.id === updated.id) {
        setSelectedDraft(updated);
      }
    } catch (err) {
      console.error("Failed to update status:", err);
      setError("Gagal mengubah status draft.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleGenerateArticle = async (draftId) => {
    if (!draftId) return;

    if (
      !window.confirm(
        "Generate structured article?\nArtikel akan disimpan sebagai draft.",
      )
    )
      return;

    setLoadingAction(true);

    try {
      const res = await fetch(
        `${buildApiUrl(`/api/osint/drafts/${encodeURIComponent(draftId)}/generate-article-structured`)}?language=id`,
        {
          method: "POST",
          headers: getAuthHeaders(),
          credentials: "include",
        },
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const article = await res.json();
      alert(
        `Artikel structured berhasil dibuat.\nID Artikel: ${article.id}\nRisk Level: ${article.risk_level}`,
      );
    } catch (err) {
      console.error("Failed to generate article:", err);
      setError("Gagal generate artikel structured.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleGenerateHybrid = async (draftId) => {
    if (!draftId) return;

    if (
      !window.confirm(
        "Generate HYBRID OSINT ARTICLE?\nArtikel akan disimpan sebagai draft.",
      )
    )
      return;

    setLoadingAction(true);

    try {
      const res = await fetch(
        `${buildApiUrl(`/api/osint/drafts/${encodeURIComponent(draftId)}/generate-article-hybrid`)}?language=id`,
        {
          method: "POST",
          headers: getAuthHeaders(),
          credentials: "include",
        },
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const article = await res.json();

      alert(
        `HYBRID ARTICLE berhasil digenerate!\n\nHeadline:\n${article.headline}\nWord Count: ${article.word_count}`,
      );
    } catch (err) {
      console.error("Failed to generate hybrid:", err);
      setError("Gagal generate Hybrid OSINT Article.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleSelectDraft = async (draft) => {
    if (!draft) return;

    setLoadingAction(true);

    try {
      const res = await fetch(
        buildApiUrl(`/api/osint/drafts/${encodeURIComponent(draft.id)}`),
        {
          method: "GET",
          headers: getAuthHeaders(),
          credentials: "include",
        },
      );

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const detail = await res.json();
      setSelectedDraft(detail);
    } catch (err) {
      console.error("Failed to load draft detail:", err);
      setError("Gagal memuat detail draft.");
    } finally {
      setLoadingAction(false);
    }
  };

  const handleApplySearch = (e) => {
    e.preventDefault();
    setSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setStatusFilter("");
    setSearch("");
    setSearchInput("");
  };

  return (
    <div className="flex h-full flex-col gap-4 p-4 lg:p-6 bg-gray-50 dark:bg-gray-950">
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-50">
            OSINT Draft Management
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Review hasil scraping OSINT, ubah status, dan generate artikel.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchDrafts}
          disabled={loading}
          className="inline-flex items-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
        >
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm md:flex-row md:items-center md:justify-between dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
            Status:
          </span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <form
          onSubmit={handleApplySearch}
          className="flex flex-1 items-center gap-2 md:justify-end"
        >
          <div className="flex w-full max-w-xs items-center rounded-lg border border-gray-300 bg-white px-2 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title or source..."
              className="w-full border-none bg-transparent px-1 py-1.5 text-sm text-gray-900 dark:text-gray-100"
            />
          </div>

          <button
            type="submit"
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700"
          >
            Apply
          </button>

          <button
            type="button"
            onClick={handleResetFilters}
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100"
          >
            Reset
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </div>
      )}

      <div className="flex flex-1 flex-col gap-4 lg:flex-row">
        <div className="flex-1 rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-gray-800">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Draft OSINT
            </h2>
            <span className="text-xs text-gray-400 dark:text-gray-500">
              {loading ? "Loading…" : `${drafts.length} items`}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
              <thead className="bg-gray-50 dark:bg-gray-950/60">
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-semibold uppercase text-gray-500">
                    Source
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-semibold uppercase text-gray-500">
                    Title
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-semibold uppercase text-gray-500">
                    Status
                  </th>
                  <th className="px-4 py-2 text-left text-xs font-semibold uppercase text-gray-500">
                    Created At
                  </th>
                  <th className="px-4 py-2 text-right text-xs font-semibold uppercase text-gray-500">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {drafts.length === 0 && !loading && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-gray-500"
                    >
                      Tidak ada draft OSINT.
                    </td>
                  </tr>
                )}

                {drafts.map((draft) => (
                  <tr
                    key={draft.id}
                    className="hover:bg-gray-50 dark:hover:bg-gray-800/60"
                  >
                    <td className="px-4 py-2 text-xs">{draft.source_name}</td>

                    <td className="px-4 py-2 text-sm font-medium">
                      <button
                        onClick={() => handleSelectDraft(draft)}
                        className="text-blue-600 hover:underline dark:text-blue-400"
                      >
                        {draft.original_title}
                      </button>
                    </td>

                    <td className="px-4 py-2">
                      <StatusBadge status={draft.status} />
                    </td>

                    <td className="px-4 py-2 text-xs text-gray-500 dark:text-gray-400">
                      {draft.created_at
                        ? new Date(draft.created_at).toLocaleString()
                        : "-"}
                    </td>

                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => handleSelectDraft(draft)}
                          className="rounded-lg border px-2 py-1 text-xs hover:bg-gray-50 dark:hover:bg-gray-800"
                        >
                          View
                        </button>

                        <button
                          disabled={loadingAction}
                          onClick={() =>
                            handleUpdateStatus(draft.id, "approved")
                          }
                          className="rounded-lg border border-emerald-600 px-2 py-1 text-xs text-emerald-700 dark:text-emerald-200"
                        >
                          Approve
                        </button>

                        <button
                          disabled={loadingAction}
                          onClick={() =>
                            handleUpdateStatus(draft.id, "rejected")
                          }
                          className="rounded-lg border border-red-600 px-2 py-1 text-xs text-red-700 dark:text-red-200"
                        >
                          Reject
                        </button>

                        <button
                          disabled={loadingAction}
                          onClick={() => handleGenerateHybrid(draft.id)}
                          className="rounded-lg bg-purple-600 px-2 py-1 text-xs font-medium text-white hover:bg-purple-700"
                        >
                          Hybrid
                        </button>

                        <button
                          disabled={loadingAction}
                          onClick={() => handleGenerateArticle(draft.id)}
                          className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
                        >
                          Generate
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="w-full lg:w-[420px] rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <div className="flex items-center justify-between border-b px-4 py-3 dark:border-gray-800">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
              Draft Detail
            </h2>

            {selectedDraft && <StatusBadge status={selectedDraft.status} />}
          </div>

          {selectedDraft ? (
            <div className="flex flex-col gap-3 px-4 py-3">
              <div>
                <p className="text-xs uppercase text-gray-500">Source</p>
                <p className="text-sm font-semibold">
                  {selectedDraft.source_name}
                </p>
              </div>

              <div>
                <p className="text-xs uppercase text-gray-500">Title</p>
                <p className="text-sm font-semibold">
                  {selectedDraft.original_title}
                </p>
              </div>

              <div>
                <p className="text-xs uppercase text-gray-500">URL</p>
                <a
                  href={selectedDraft.original_url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-blue-600 hover:underline break-all"
                >
                  {selectedDraft.original_url}
                </a>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs text-gray-500">
                <div>
                  <p className="font-medium uppercase">Created at</p>
                  <p>
                    {selectedDraft.created_at
                      ? new Date(selectedDraft.created_at).toLocaleString()
                      : "-"}
                  </p>
                </div>

                <div>
                  <p className="font-medium uppercase">Updated at</p>
                  <p>
                    {selectedDraft.updated_at
                      ? new Date(selectedDraft.updated_at).toLocaleString()
                      : "-"}
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-hidden rounded-xl border bg-gray-50 dark:bg-gray-900 dark:border-gray-800">
                <div className="border-b px-3 py-2 text-xs font-semibold text-gray-500 dark:border-gray-800">
                  Source Text
                </div>
                <div className="max-h-80 overflow-auto px-3 py-2 text-xs whitespace-pre-wrap">
                  {selectedDraft.source_text}
                </div>
              </div>

              <button
                onClick={() => setSelectedDraft(null)}
                className="mt-2 rounded-lg border px-3 py-1.5 text-xs hover:bg-gray-50 dark:hover:bg-gray-800"
              >
                Close
              </button>
            </div>
          ) : (
            <div className="flex h-full items-center justify-center px-4 py-6 text-gray-500">
              Pilih salah satu draft untuk melihat detail.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
