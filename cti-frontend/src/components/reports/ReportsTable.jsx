// ==================================================
// src/components/reports/ReportsTable.jsx (FULL FINAL)
// - Removed: Indicator, Status, Provider, Country (sering kosong)
// - Keep: Report Date, Client, Category, Severity, Action
// - Fix: sortKey "reportDate" (tanpa '-') agar tidak jadi "--reportDate"
// - Fix: Report Date render pakai fallback ke reported_at / reported_date / created_at
// - Improve: paging fallback saat total tidak tersedia (unknown total)
// ==================================================
import React from "react";

export default function ReportsTable({
  rows = [],
  page,
  size,
  total,
  sort,
  viewMode,
  selected = [],
  loading,
  error,
  onSelect,
  onChangePage,
  onChangeSize,
  onChangeSort,
  onViewMode,
  onOpenDetail,
  onBulkRerun,
  onBulkResend,
  onBulkDelete,
}) {
  const pageSize = Number(size || 20) || 20;

  const allChecked =
    rows.length > 0 && rows.every((r) => selected.includes(r.id));

  const toggleAll = () => onSelect(allChecked ? [] : rows.map((r) => r.id));
  const toggleOne = (id) =>
    onSelect(
      selected.includes(id)
        ? selected.filter((x) => x !== id)
        : [...selected, id]
    );

  const knownTotal = Number.isFinite(total) && total > 0;
  const totalPages = knownTotal
    ? Math.max(1, Math.ceil(total / pageSize))
    : Math.max(1, page + (rows.length === pageSize ? 1 : 0));

  const canPrev = page > 1;
  const canNext = knownTotal ? page < totalPages : rows.length === pageSize;

  const headerCountLabel = knownTotal
    ? total
    : rows.length
    ? `${rows.length}+`
    : 0;

  return (
    <div className="card">
      <div className="card-header flex items-center justify-between">
        <div>Reports ({headerCountLabel})</div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            className={`px-2 py-1 text-xs rounded-md border ${
              viewMode === "table" ? "bg-gray-100 dark:bg-neutral-800" : ""
            }`}
            onClick={() => onViewMode("table")}
          >
            Table
          </button>
          <button
            type="button"
            className={`px-2 py-1 text-xs rounded-md border ${
              viewMode === "cards" ? "bg-gray-100 dark:bg-neutral-800" : ""
            }`}
            onClick={() => onViewMode("cards")}
          >
            Cards
          </button>
        </div>
      </div>

      <div className="card-body">
        {error ? (
          <div className="mb-3 text-sm text-red-600 dark:text-red-400">
            {String(error)}
          </div>
        ) : null}

        {selected.length > 0 && (
          <div className="flex items-center gap-2 mb-3">
            <span className="text-xs opacity-60">
              {selected.length} selected
            </span>

            <button
              type="button"
              className="text-xs px-2 py-1 rounded-md border"
              onClick={onBulkRerun}
            >
              Re-run
            </button>

            <button
              type="button"
              className="text-xs px-2 py-1 rounded-md border"
              onClick={onBulkResend}
            >
              Re-send
            </button>

            <button
              type="button"
              className="text-xs px-2 py-1 rounded-md border"
              onClick={onBulkDelete}
            >
              Delete
            </button>
          </div>
        )}

        {viewMode === "table" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left">
                <tr className="border-b border-gray-200 dark:border-neutral-800">
                  <th className="p-2">
                    <input
                      aria-label="Select all rows"
                      type="checkbox"
                      checked={allChecked}
                      onChange={toggleAll}
                    />
                  </th>

                  <Th label="#" />

                  <Th
                    label="Report Date"
                    sortKey="reportDate"
                    sort={sort}
                    onSort={onChangeSort}
                  />

                  <Th
                    label="Client"
                    sortKey="client"
                    sort={sort}
                    onSort={onChangeSort}
                  />

                  <Th
                    label="Category"
                    sortKey="category"
                    sort={sort}
                    onSort={onChangeSort}
                  />

                  <Th
                    label="Severity"
                    sortKey="severity"
                    sort={sort}
                    onSort={onChangeSort}
                  />

                  <Th
                    label="Action"
                    sortKey="action"
                    sort={sort}
                    onSort={onChangeSort}
                  />

                  <Th label="" />
                </tr>
              </thead>

              <tbody>
                {rows.map((r, i) => {
                  const reportDate = resolveReportDate(r);
                  return (
                    <tr
                      key={r.id}
                      className="border-b border-gray-100 dark:border-neutral-900 hover:bg-gray-50/50 dark:hover:bg-neutral-900/40"
                    >
                      <td className="p-2">
                        <input
                          aria-label={`Select row ${i + 1}`}
                          type="checkbox"
                          checked={selected.includes(r.id)}
                          onChange={() => toggleOne(r.id)}
                        />
                      </td>

                      <td className="p-2 text-xs opacity-60">
                        {(page - 1) * pageSize + i + 1}
                      </td>

                      <td className="p-2 whitespace-nowrap">
                        {fmtDate(reportDate)}
                      </td>

                      <td className="p-2">{r.client || "-"}</td>

                      <td className="p-2">
                        <CategoryPill
                          value={resolveCategory(r)}
                          raw={r?.category_raw || r?.categoryRaw}
                        />
                      </td>

                      <td className="p-2">
                        <SeverityPill
                          value={r.severity || r.severity_raw || r.severityRaw}
                        />
                      </td>

                      <td className="p-2">{resolveAction(r)}</td>

                      <td className="p-2 text-right">
                        <button
                          type="button"
                          className="text-xs px-2 py-1 rounded-md border"
                          onClick={() => onOpenDetail(r)}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}

                {rows.length === 0 && (
                  <tr>
                    <td
                      colSpan={8}
                      className="p-8 text-center text-sm opacity-60"
                    >
                      {loading ? "Loading..." : "No reports found"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">
            {rows.map((r) => {
              const reportDate = resolveReportDate(r);
              return (
                <div key={r.id} className="card p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs opacity-60">
                        {fmtDate(reportDate)}
                      </div>
                      <div className="font-semibold">{r.client || "-"}</div>
                      <div className="mt-1">
                        <CategoryPill
                          value={resolveCategory(r)}
                          raw={r?.category_raw || r?.categoryRaw}
                        />
                      </div>
                    </div>
                    <SeverityPill
                      value={r.severity || r.severity_raw || r.severityRaw}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between text-xs">
                    <div className="opacity-60">{resolveAction(r)}</div>
                    <button
                      type="button"
                      className="px-2 py-1 rounded-md border"
                      onClick={() => onOpenDetail(r)}
                    >
                      Details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between">
          <div className="text-xs opacity-60">
            Page {page} / {knownTotal ? totalPages : "?"}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              className="px-2 py-1 text-xs rounded-md border"
              disabled={!canPrev}
              onClick={() => onChangePage(page - 1)}
            >
              Prev
            </button>

            <button
              type="button"
              className="px-2 py-1 text-xs rounded-md border"
              disabled={!canNext}
              onClick={() => onChangePage(page + 1)}
            >
              Next
            </button>

            <select
              className="px-2 py-1 text-xs rounded-md border"
              value={pageSize}
              onChange={(e) => onChangeSize(Number(e.target.value))}
            >
              {[10, 20, 50, 100].map((n) => (
                <option key={n} value={n}>
                  {n}/page
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

function Th({ label, sortKey, sort, onSort }) {
  const active =
    sortKey && sort && sort.replace(/^-/, "") === sortKey.replace(/^-/, "");
  const dir = sort?.startsWith("-") ? "desc" : "asc";

  const next = !sortKey
    ? undefined
    : active
    ? dir === "asc"
      ? `-${sortKey}`
      : sortKey
    : sortKey;

  return (
    <th className="p-2 whitespace-nowrap">
      {!sortKey ? (
        label
      ) : (
        <button
          type="button"
          className="hover:underline"
          onClick={() => onSort(next)}
        >
          {label} {active ? (dir === "asc" ? "▲" : "▼") : ""}
        </button>
      )}
    </th>
  );
}

function resolveReportDate(r) {
  // UI lama: reportDate
  // DB: reported_at / reported_date / created_at
  return (
    r?.ticket_time ||
    r?.start_alert_time ||
    r?.reportDate ||
    r?.report_date ||
    r?.reportedAt ||
    r?.reported_at ||
    r?.reportedDate ||
    r?.reported_date ||
    r?.createdAt ||
    r?.created_at ||
    r?.updatedAt ||
    r?.updated_at ||
    null
  );
}

function resolveCategory(r) {
  // category adalah enum (report_category) dan NOT NULL di DB
  // tapi list endpoint kadang kirim category_raw saja
  return r?.category || r?.category_raw || r?.categoryRaw || "other";
}

function resolveAction(r) {
  // action_primary (enum) + fallback raw
  return (
    r?.action ||
    r?.action_primary ||
    r?.actionPrimary ||
    r?.action_raw ||
    r?.actionRaw ||
    "other"
  );
}

function fmtDate(v) {
  if (!v) return "-";
  try {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v);
    return d.toLocaleString();
  } catch {
    return String(v);
  }
}

function SeverityPill({ value }) {
  const m = String(value || "").toUpperCase();
  const cls =
    m === "CRITICAL"
      ? "sev-critical"
      : m === "HIGH"
      ? "sev-high"
      : m === "MEDIUM"
      ? "sev-medium"
      : m === "LOW"
      ? "sev-low"
      : "sev-info";
  return <span className={`token-pill ${cls}`}>{m || "-"}</span>;
}

function CategoryPill({ value, raw }) {
  const v = String(value || "").trim().replace(/_/g, " ") || "other";
  const rawTxt = String(raw || "").trim().replace(/_/g, " ");

  return (
    <div className="flex flex-col gap-0.5">
      <span className="inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-semibold bg-gray-100 text-gray-700 dark:bg-neutral-800 dark:text-neutral-200 capitalize">
        {v}
      </span>
      {rawTxt && rawTxt.toLowerCase() !== v.toLowerCase() ? (
        <span className="text-[11px] opacity-60">{rawTxt}</span>
      ) : null}
    </div>
  );
}
