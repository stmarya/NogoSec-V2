// services/assets.js
import {
  GET_COMPAT,
  POST_COMPAT,
  PUT_COMPAT,
  DEL_COMPAT,
  GET_COMPAT_WITH_ETAG,
} from "./api";

// ---------------------------------------------
// Assets API (auto-fallback + taxonomy cache w/ ETag)
// ---------------------------------------------
const PATHS = {
  assets: ["/api/assets", "/assets"],
  taxonomy: ["/api/assets/taxonomy", "/assets/taxonomy"],
  vendorProducts: ["/api/assets/vendor-products", "/assets/vendor-products"],
  productVersions: ["/api/assets/product-versions", "/assets/product-versions"],
  refreshAll: ["/api/assets/refresh-all", "/assets/refresh-all"],
};

const _memo = {
  taxonomy: { ts: 0, data: null, pending: null, etag: null },
  vendorProducts: { ts: 0, data: null, pending: null, etag: null },
};
const TTL_MS = 5 * 60 * 1000; // 5 menit
const _fresh = (ts) => Date.now() - ts < TTL_MS;

export const assets = {
  // ---- CRUD + listing ----
  async list(query = {}, opts = {}) {
    return GET_COMPAT(PATHS.assets, query, opts);
  },
  async retrieve(id, opts = {}) {
    return GET_COMPAT(
      PATHS.assets.map((p) => `${p}/${encodeURIComponent(id)}`),
      {},
      opts
    );
  },
  async create(payload, opts = {}) {
    return POST_COMPAT(PATHS.assets, payload, opts);
  },
  async update(id, payload, opts = {}) {
    const paths = PATHS.assets.map((p) => `${p}/${encodeURIComponent(id)}`);
    try {
      return await PUT_COMPAT(paths, payload, opts);
    } catch {
      return await POST_COMPAT(paths, payload, opts);
    }
  },
  async remove(id, opts = {}) {
    return DEL_COMPAT(
      PATHS.assets.map((p) => `${p}/${encodeURIComponent(id)}`),
      {},
      opts
    );
  },
  async cves(id, query = {}, opts = {}) {
    return GET_COMPAT(
      PATHS.assets.map((p) => `${p}/${encodeURIComponent(id)}/cves`),
      query,
      opts
    );
  },
  async refresh(id, opts = {}) {
    return POST_COMPAT(
      PATHS.assets.map(
        (p) => `${p}/${encodeURIComponent(id)}/refresh-vulns?notify=1`
      ),
      null,
      opts
    );
  },
  async refreshAll(params = {}, opts = {}) {
    // params: { vendor?, product?, only_at_risk?, limit? }
    return POST_COMPAT(PATHS.refreshAll, null, {
      ...(opts || {}),
      params,
    });
  },

  // ---- Taxonomy (raw) ----
  async taxonomy(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.taxonomy, params, opts);
  },
  async vendorProducts(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.vendorProducts, params, opts);
  },
  async productVersions(params = {}, opts = {}) {
    return GET_COMPAT(PATHS.productVersions, params, opts);
  },

  // ---- Taxonomy (cached + single-flight + ETag-aware) ----
  async taxonomyCached({ force = false } = {}) {
    // gunakan cache jika masih fresh
    if (!force && _memo.taxonomy.data && _fresh(_memo.taxonomy.ts)) {
      return _memo.taxonomy.data;
    }
    // single-flight
    if (_memo.taxonomy.pending) return _memo.taxonomy.pending;

    _memo.taxonomy.pending = (async () => {
      try {
        const { data, etag, status } = await GET_COMPAT_WITH_ETAG(
          PATHS.taxonomy,
          {},
          _memo.taxonomy.etag
        );
        if (status === 304 && _memo.taxonomy.data) {
          // Not modified → pakai cache lama
          return _memo.taxonomy.data;
        }
        _memo.taxonomy.data = data || {};
        _memo.taxonomy.etag = etag;
        _memo.taxonomy.ts = Date.now();
        return _memo.taxonomy.data;
      } finally {
        _memo.taxonomy.pending = null;
      }
    })();
    return _memo.taxonomy.pending;
  },

  async vendorProductsCached({ force = false } = {}) {
    if (
      !force &&
      _memo.vendorProducts.data &&
      _fresh(_memo.vendorProducts.ts)
    ) {
      return _memo.vendorProducts.data;
    }
    if (_memo.vendorProducts.pending) return _memo.vendorProducts.pending;

    _memo.vendorProducts.pending = (async () => {
      try {
        const { data, etag, status } = await GET_COMPAT_WITH_ETAG(
          PATHS.vendorProducts,
          {},
          _memo.vendorProducts.etag
        );
        if (status === 304 && _memo.vendorProducts.data) {
          return _memo.vendorProducts.data;
        }
        _memo.vendorProducts.data = data || [];
        _memo.vendorProducts.etag = etag;
        _memo.vendorProducts.ts = Date.now();
        return _memo.vendorProducts.data;
      } finally {
        _memo.vendorProducts.pending = null;
      }
    })();
    return _memo.vendorProducts.pending;
  },
};
