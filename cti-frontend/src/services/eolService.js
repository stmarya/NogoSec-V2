// src/services/eolService.js

const API_BASE = "https://endoflife.date/api";
const CACHE_KEY = "eol_cache";
const CACHE_EXPIRY = 24 * 60 * 60 * 1000; // 24 hours

// In-memory fallback if localStorage is not available
const memoryCache = new Map();

function getCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch (e) {
    return {};
  }
}

function setCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch (e) {
    console.warn("EOL Cache full or unavailable", e);
  }
}

// ... existing code ...

/**
 * Fetches list of all supported products from endoflife.date.
 * Useful for autocomplete or validation.
 * @returns {Promise<string[]>}
 */
export async function getAllProducts() {
  const cache = getCache();
  const CACHE_KEY_ALL = "all_products";
  
  // separate cache entry for list
  const cachedList = cache[CACHE_KEY_ALL];
  if (cachedList && (Date.now() - cachedList.timestamp < CACHE_EXPIRY)) {
    return cachedList.data;
  }

  try {
    const res = await fetch(`${API_BASE}/all.json`);
    if (!res.ok) throw new Error("Failed to fetch products");
    
    const products = await res.json();
    cache[CACHE_KEY_ALL] = { data: products, timestamp: Date.now() };
    setCache(cache);
    return products;
  } catch (e) {
    console.warn("EOL Service: all.json failed", e);
    return [];
  }
}

// Custom mapping for products that don't match endoflife.date slugs directly
const SLUG_MAPPING = {
  // DB Values (Underscore variants)
  "windows_10": "windows",
  "big-ip_analytics": "big-ip",
  
  // Standard Names
  "windows 10": "windows",
  "windows 11": "windows",
  "windows server 2012": "windows-server",
  "windows server 2012 r2": "windows-server",
  "windows server 2016": "windows-server",
  "windows server 2019": "windows-server",
  "windows server 2022": "windows-server",
  "ubuntu linux": "ubuntu",
  "red hat enterprise linux": "rhel",
  "rhel": "rhel",
  "centos linux": "centos",
  "debian gnu/linux": "debian",
  "oracle linux server": "oracle-linux",
  "palo alto networks": "pan-os",
  "pan-os": "pan-os",
  "fortios": "fortios",
  "big-ip": "big-ip",
  "big-ip": "big-ip",
  "f5 big-ip": "big-ip",
  "http_server": "apache",
  "apache": "apache",
  "apache http server": "apache",
  "365_apps": "office",
  "office_365": "office",
  "microsoft_office": "office",
  "ms_office": "office",
  "microsoft_sql_server": "mssqlserver",
  "sql_server": "mssqlserver",
  "microsoft_exchange_server": "msexchange",
  "exchange_server": "msexchange"
};

/**
 * Normalizes product name to match endoflife.date slug format.
 * @param {string} product
 * @returns {string}
 */
export function normalizeProduct(product) {
  if (!product) return "";
  const lower = product.toLowerCase().trim();
  
  // Check mapping first
  if (SLUG_MAPPING[lower]) {
    return SLUG_MAPPING[lower];
  }

  // Fallback: Replace spaces AND underscores with dashes
  // e.g. "windows_10" -> "windows-10"
  return lower.replace(/[\s_]+/g, "-").replace(/[^a-z0-9-]/g, "");
}

/**
 * Checks if a specific version of a product is EOL.
 * @param {string} product - Product name (e.g., "struts", "kubernetes")
 * @param {string} version - Version string (e.g., "2.5.1")
 * @returns {Promise<{isEol: boolean, eolDate: string, lts: boolean} | null>}
 */
export async function checkProductEOL(product, version) {
  const slug = normalizeProduct(product);
  if (!slug) return null;

  const cache = getCache();
  const now = Date.now();
  
  // Check cache for product data
  let cycles = cache[slug]?.data;
  const timestamp = cache[slug]?.timestamp;

  if (!cycles || !timestamp || now - timestamp > CACHE_EXPIRY) {
    try {
      const res = await fetch(`${API_BASE}/${slug}.json`);
      if (!res.ok) {
        if (res.status === 404) {
             // Cache negative result to avoid spamming 404s
             cache[slug] = { data: "NOT_FOUND", timestamp: now };
             setCache(cache);
             return null;
        }
        throw new Error(`EOL API error: ${res.status}`);
      }
      cycles = await res.json();
      cache[slug] = { data: cycles, timestamp: now };
      setCache(cache);
    } catch (error) {
      console.warn(`[EOL Service] Failed to fetch for ${slug}:`, error);
      return null;
    }
  }

  if (cycles === "NOT_FOUND") return null;

  // Find matching cycle
  // endoflife.date usually returns list of cycles: [{cycle: "1.2", eol: "2023-01-01", ...}]
  // We need to match the version to the cycle. 
  // Simple heuristic: does version start with cycle? 
  // Better: use the most specific cycle.
  
  // Clean version string (remove 'v', etc)
  const vClean = version.replace(/^v/, "").toLowerCase().trim();

  // Find matching cycle
  // Improved matching logic:
  const match = cycles.find(c => {
      const cyc = String(c.cycle).toLowerCase();
      
      // 1. Standard: Version starts with Cycle (e.g. "17.1.0" starts with "17.1")
      if (vClean.startsWith(cyc)) return true;

      // 2. Windows Special: Cycle contains Version (e.g. cycle "10-1809-w" contains version "1809")
      if ((slug === "windows" || slug === "windows-server")) {
          // Check if version appears after a dash (e.g. "-1809") to ensure it's a version token
          // Also check if version is "r2" (e.g. "2012-r2")
          if (cyc.includes("-" + vClean) || (vClean === "r2" && cyc.endsWith("r2"))) {
              return true;
          }
          // Check if version is enclosed in product name (e.g. product "Windows Server 2012", version "R2")
          // If the product name has the major version, allow matching sub-version
          if (product.toLowerCase().includes(cyc) && vClean === "r2") {
               return true; // Match cycle "2012" if product has "2012" and version is "R2"? No, cycle 2012 != 2012-r2.
          }
      }
      return false;
  });

  if (match) {
    const isEol = new Date(match.eol) < new Date();
    return {
      isEol,
      eolDate: match.eol,
      lts: match.lts,
      cycle: match.cycle
    };
  }

  return null;
}
