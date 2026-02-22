// src/lib/http.js
import axios from "axios";
import { getToken } from "../services/auth";

const SENSITIVE_QUERY_KEYS = new Set([
  "tenant",
  "tenant_id",
  "tenantid",
  "client",
  "x-tenant",
  "x-tenant-id",
  "x-client",
]);

const SENSITIVE_HEADER_KEYS = new Set([
  "x-tenant",
  "x-tenant-id",
  "x-client",
  "x-tenant-slug",
  "x-tenant-all",
]);

function normalizeKey(v) {
  return String(v || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function stripSensitiveParams(params) {
  if (!params || typeof params !== "object") return params;
  const out = {};
  Object.entries(params).forEach(([k, v]) => {
    if (SENSITIVE_QUERY_KEYS.has(normalizeKey(k))) return;
    out[k] = v;
  });
  return out;
}

function stripSensitiveHeaders(headers) {
  const h = headers || {};
  Object.keys(h).forEach((k) => {
    if (
      SENSITIVE_HEADER_KEYS.has(
        String(k || "")
          .trim()
          .toLowerCase(),
      )
    ) {
      delete h[k];
    }
  });
  return h;
}

// ---- Global loading bridge (di-bind dari LoadingContext di MainLayout) ----
export const loadingBridge = {
  increment: () => {},
  decrement: () => {},
  bind(ctx) {
    this.increment = ctx.increment || (() => {});
    this.decrement = ctx.decrement || (() => {});
  },
  async trackPromise(p) {
    this.increment();
    try {
      return await p;
    } finally {
      this.decrement();
    }
  },
};

// ---- Axios instance ----
const http = axios.create({
  baseURL: process.env.REACT_APP_API_BASE || "", // sesuaikan bila perlu
  withCredentials: false,
});

// Hindari pemasangan interceptor berulang (HMR/StrictMode)
if (!window.__AXIOS_INTERCEPTORS_ATTACHED__) {
  http.interceptors.request.use(
    (cfg) => {
      loadingBridge.increment();
      cfg.params = stripSensitiveParams(cfg.params);
      cfg.headers = stripSensitiveHeaders(cfg.headers || {});
      // Inject Authorization
      try {
        const t = getToken && getToken();
        if (t && !cfg.headers?.Authorization) {
          cfg.headers = cfg.headers || {};
          cfg.headers.Authorization = `Bearer ${t}`;
        }
      } catch {}
      return cfg;
    },
    (err) => {
      loadingBridge.decrement();
      return Promise.reject(err);
    },
  );

  http.interceptors.response.use(
    (res) => {
      loadingBridge.decrement();
      return res;
    },
    (err) => {
      loadingBridge.decrement();
      return Promise.reject(err);
    },
  );

  window.__AXIOS_INTERCEPTORS_ATTACHED__ = true;
}

export default http;
