// File: src/components/osint/LeakTable.jsx
import React from "react";
import { maskEmail, maskPhone } from "../../utils/leaks";

// ---------- helpers ----------
const nonEmpty = (v) =>
  v !== undefined && v !== null && String(v).trim() !== "";

const pick = (obj, keys) => {
  for (const k of keys) {
    const v = obj?.[k];
    if (Array.isArray(v)) {
      if (v.length) return v;
    } else if (nonEmpty(v)) {
      return v;
    }
  }
  return undefined;
};

const toDateString = (row) => {
  const raw = pick(row, [
    "found_at",
    "foundAt",
    "created_at",
    "createdAt",
    "timestamp",
    "date",
  ]);
  if (!raw) return "-";
  const d = new Date(raw);
  return isNaN(d.getTime()) ? String(raw) : d.toLocaleString();
};

const normalizeConfidence = (row) => {
  let c = pick(row, ["confidence", "conf", "score", "prob", "probability"]);
  if (c === undefined || c === null || c === "") return "-";
  const num = Number(c);
  if (Number.isNaN(num)) return String(c);
  const pct = num <= 1 ? Math.round(num * 100) : Math.round(num);
  return `${pct}%`;
};

const buildPwd = (row) => {
  const exposure =
    pick(row, ["password_exposure", "passwordType", "password", "pwd"]) || "-";
  const hash = pick(row, ["hash_type", "hashType"]);
  return hash ? `${exposure} (${hash})` : exposure;
};

const badgeColor = (sev) => {
  const s = String(sev || "").toLowerCase();
  if (s === "critical") return "bg-red-600";
  if (s === "high") return "bg-orange-500";
  if (s === "medium") return "bg-amber-500";
  if (s === "low") return "bg-emerald-600";
  return "bg-neutral-600";
};

const maskIdentity = (row) => {
  const identity = Array.isArray(row?.identities)
    ? row.identities[0]
    : undefined;
  if (identity) {
    const type = (identity.type || "").toLowerCase();
    const val = identity.value ?? identity.masked ?? "";
    if (!val) return "-";
    if (type === "email" || String(val).includes("@")) {
      return identity.masked || maskEmail(String(val));
    }
    if (type === "phone" || /^[+]?[\d\s()-]{6,}$/.test(String(val))) {
      return identity.masked || maskPhone(String(val));
    }
    return identity.masked || String(val);
  }
  const raw =
    pick(row, ["email", "username", "user", "account", "login", "identity"]) ||
    "-";
  if (raw === "-") return "-";
  const s = String(raw);
  if (s.includes("@")) return maskEmail(s);
  if (/^[+]?[\d\s()-]{6,}$/.test(s)) return maskPhone(s);
  return s;
};

const dataTypesToString = (row) => {
  const arr =
    pick(row, ["data_types", "dataTypes", "datatypes", "types"]) ?? undefined;
  if (Array.isArray(arr)) return arr.join(", ");
  return (
    pick(row, ["data_type", "dataType", "datatype", "category", "kind"]) || "-"
  );
};

// ---------- UI ----------
function Badge({ children, intent = "neutral" }) {
  return (
    <span
      className={`inline-flex items-center text-white text-xs px-2 py-1 rounded-full ${badgeColor(
        intent
      )}`}
    >
      {children}
    </span>
  );
}

export default function LeakTable({
  rows = [],
  loading = false,
  page = 1,
  size = 20,
  total = 0,
  onPageChange,
  onSizeChange,
  onRowView,
}) {
  const totalPages = Math.max(1, Math.ceil((total || 0) / (size || 20)));
  const goto = (p) => {
    if (p < 1 || p > totalPages) return;
    onPageChange?.(p); // tidak memicu scroll ke atas (no navigation)
  };

  return (
    <div className="rounded-lg shadow-sm bg-white dark:bg-gray-800 overflow-hidden">
      {/* Summary + Controls */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="text-sm opacity-70">
          Showing <span className="font-medium">{rows.length}</span> of{" "}
          <span className="font-medium">{total}</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm opacity-70">Rows / page</label>
          <select
            value={size}
            onChange={(e) => onSizeChange?.(Number(e.target.value))}
            className="px-2 py-1 rounded-md bg-white dark:bg-gray-900 text-sm outline-none"
            title="Rows per page"
          >
            {[10, 20, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => goto(page - 1)}
              disabled={page <= 1}
              className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-gray-100 dark:bg-gray-900 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-40"
              title="Previous"
            >
              ◀
            </button>
            <div className="px-2 text-sm">
              <span className="font-medium">{page}</span> / {totalPages}
            </div>
            <button
              type="button"
              onClick={() => goto(page + 1)}
              disabled={page >= totalPages}
              className="w-8 h-8 inline-flex items-center justify-center rounded-md bg-gray-100 dark:bg-gray-900 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-40"
              title="Next"
            >
              ▶
            </button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-900/70 text-gray-700 dark:text-gray-200">
            <tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-semibold">
              <th>Found At</th>
              <th>Breach</th>
              <th>Source</th>
              <th>Identity</th>
              <th>Data Types</th>
              <th>Pwd</th>
              <th>Conf.</th>
              <th>Severity</th>
              <th>Status</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>

          <tbody className="text-gray-800 dark:text-gray-100">
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <tr key={`s-${i}`} className="animate-pulse">
                  <td className="px-3 py-3" colSpan={10}>
                    <div className="h-3 w-3/4 bg-gray-200 dark:bg-gray-700 rounded" />
                  </td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-3 py-6 text-center opacity-70">
                  No results. Try adjusting filters.
                </td>
              </tr>
            ) : (
              rows.map((r, idx) => {
                const id =
                  r.id ||
                  r._id ||
                  `${r.source || "row"}-${r.found_at || idx}-${idx}`;

                const foundAt = toDateString(r);
                const breach =
                  pick(r, [
                    "breach_title",
                    "breach",
                    "breach_name",
                    "site",
                    "domain",
                  ]) || "-";
                const source = pick(r, ["source", "origin", "src"]) || "-";
                const identity = maskIdentity(r);
                const dataTypes = dataTypesToString(r);
                const pwd = buildPwd(r);
                const conf = normalizeConfidence(r);
                const severity = pick(r, ["severity"]) || "-";
                const status = pick(r, ["status", "state"]) || "-";

                return (
                  <tr
                    key={id}
                    className={`${
                      idx % 2 === 0
                        ? "bg-white/60 dark:bg-gray-800/60"
                        : "bg-white/40 dark:bg-gray-800/40"
                    } hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors`}
                  >
                    <td className="px-3 py-2 whitespace-nowrap">{foundAt}</td>
                    <td className="px-3 py-2">{breach}</td>
                    <td className="px-3 py-2">{source}</td>
                    <td className="px-3 py-2">{identity}</td>
                    <td className="px-3 py-2">{dataTypes}</td>
                    <td className="px-3 py-2">{pwd}</td>
                    <td className="px-3 py-2">{conf}</td>
                    <td className="px-3 py-2">
                      <Badge intent={severity}>
                        {String(severity).toLowerCase()}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">
                      {String(status).toLowerCase()}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => onRowView?.(r)}
                        className="px-3 py-1.5 rounded-md bg-blue-600 text-white text-xs hover:bg-blue-700"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
