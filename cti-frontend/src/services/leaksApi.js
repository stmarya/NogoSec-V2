// src/services/leaksApi.js
import http, { loadingBridge } from "../lib/http";

export async function listLeaks({
  query,
  severity,
  status,
  page = 1,
  size = 20,
}) {
  const params = { page, size };
  if (query) params.query = query;
  if (severity) params.severity = severity;
  if (status) params.status = status;
  const { data } = await http.get("/api/leaks", { params });
  // data: { items, page, size, total }
  return data;
}

export async function getLeak(id) {
  const { data } = await http.get(`/api/leaks/${encodeURIComponent(id)}`);
  return data;
}

export async function uploadLeaks(file) {
  const form = new FormData();
  form.append("file", file);
  // track via bridge agar overlay muncul
  return loadingBridge.trackPromise(
    http.post("/api/leaks/upload", form, {
      headers: { "Content-Type": "multipart/form-data" },
    }),
  );
}
