// File: src/services/leaks.js
// Description: API client for leaks endpoints (reuses your services/api helpers)

import { apiGet, apiPost, apiPatch, apiUpload } from "./api";

// Detail (plaintext secret) — dipakai oleh LeakDetailDrawer
export const fetchLeakSecret = (id) =>
  apiGet(`/api/leaks/${encodeURIComponent(id)}/secret`, {
    include_sensitive: 1,
  });

// List, stats, trend, breakdown, detail
export const fetchLeaks = (params) => apiGet("/api/leaks", params);
export const fetchLeakStats = (params) =>
  apiGet("/api/stats/leaks/summary", params);
export const fetchLeakTrend = (params) =>
  apiGet("/api/stats/leaks/trend", params);
export const fetchLeakBreakdown = (params) =>
  apiGet("/api/stats/leaks/breakdown", params);
export const fetchLeakDetail = (id) =>
  apiGet(`/api/leaks/${encodeURIComponent(id)}`);

// Mutations / actions
export const patchLeak = (id, body) =>
  apiPatch(`/api/leaks/${encodeURIComponent(id)}`, body);
export const notifyLeaks = (body) => apiPost("/actions/notify", body);
export const createTicket = (body) => apiPost("/tickets", body);

// Upload
export const uploadLeaksManual = (formData) =>
  apiUpload("/api/leaks/upload", formData);
