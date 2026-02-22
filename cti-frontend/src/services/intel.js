const RAW_BASE =
  process.env.REACT_APP_API_BASE_URL ||
  process.env.REACT_APP_API_BASE ||
  process.env.REACT_APP_API_URL ||
  "https://platform.nogo.id/api";

export const API_BASE = String(RAW_BASE).replace(/\/+$/, "");

const withQuery = (path, params = {}) => {
  const url = new URL(API_BASE + path, window.location.origin);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
  });
  return url.toString();
};

async function coreFetch(method, url, { body, headers } = {}) {
  const init = { method, headers: headers || {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  const res = await fetch(url, init);
  return res;
}

export async function intelLookup({ value, type }) {
  const res = await coreFetch("POST", API_BASE + "/intel/lookup", {
    body: { value, type },
  });
  if (!res.ok)
    throw new Error(`Lookup failed: ${res.status} ${await res.text()}`);
  return res.json();
}

export async function intelUpload(file) {
  const fd = new FormData();
  fd.append("file", file);
  const res = await coreFetch("POST", API_BASE + "/intel/upload", { body: fd });
  if (!res.ok)
    throw new Error(`Upload failed: ${res.status} ${await res.text()}`);
  return res.json();
}

function parseHeaderTotal(res) {
  const xtotal =
    res.headers.get("X-Total-Count") || res.headers.get("x-total-count");
  if (xtotal != null) {
    const n = Number(xtotal);
    if (Number.isFinite(n)) return n;
  }
  const cr = res.headers.get("Content-Range"); // ex: "items 0-19/123"
  if (cr && cr.includes("/")) {
    const n = Number(cr.split("/").pop());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}
const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

export async function intelHistory({ page = 1, size = 20 } = {}) {
  const url = withQuery("/intel/history", { page, size });
  const res = await coreFetch("GET", url);
  if (!res.ok) throw new Error(`History failed: ${res.status}`);
  const j = await res.json();

  const items = j?.items ?? j?.results ?? j?.data ?? j?.rows ?? [];

  let totalCandidate =
    j?.total ??
    j?.count ??
    j?.total_count ??
    j?.pagination?.total ??
    j?.meta?.total ??
    parseHeaderTotal(res);

  const totalNum = toNum(totalCandidate);
  const knownTotal = totalNum !== undefined;

  const total = knownTotal ? totalNum : Array.isArray(items) ? items.length : 0;

  const hasMore = knownTotal
    ? page * size < totalNum
    : Array.isArray(items) && items.length === Number(size);

  return { items, total, knownTotal, hasMore, raw: j };
}

export async function intelDiagnostics() {
  const res = await coreFetch("GET", API_BASE + "/intel/diagnostics");
  if (!res.ok)
    throw new Error(`Diagnostics failed: ${res.status} ${await res.text()}`);
  return res.json();
}
