import * as jose from "jose";

// Duplicate API_BASE logic to avoid circular dependency with api.js
const rawBase = String(
  process.env.REACT_APP_API_BASE_URL ||
    process.env.REACT_APP_API_BASE ||
    process.env.REACT_APP_API_URL ||
    "",
).trim();
const API_BASE = rawBase.replace(/\/+$/, "");

function joinBase(base, path) {
  const b = String(base || "").replace(/\/+$/, "");
  let p = String(path || "");

  if (!p) return b || "";
  if (!p.startsWith("/")) p = `/${p}`;
  if (!b) return p;

  if (b.endsWith("/api")) {
    if (p === "/api") return b;
    if (p.startsWith("/api/")) p = p.slice(4);
  }
  return `${b}${p}`;
}

let _serverPublicKey = null;

/**
 * Fetches the server's public key for encryption.
 * Caches the key in memory.
 */
export async function getServerPublicKey() {
  if (_serverPublicKey) return _serverPublicKey;

  try {
    // Use native fetch to avoid dependency loop
    const url = joinBase(API_BASE, "/api/auth/public-key");
    const res = await fetch(url);
    if (!res.ok) return null;
    const jwk = await res.json();
    _serverPublicKey = await jose.importJWK(jwk, "RSA-OAEP-256");
    return _serverPublicKey;
  } catch (err) {
    console.error("Failed to fetch public key:", err);
    return null;
  }
}

/**
 * Encrypts data using JWE (RSA-OAEP-256 + A256GCM).
 * Returns the JWE Compact Serialization string.
 * Wraps in { "enc": "..." } structure for easy detection if needed,
 * or returns string directly.
 *
 * We return { "enc": "..." } to match what our middleware expects/detects easily
 * and to keep consistent with response format.
 */
export async function encryptPayload(data) {
  if (!data) return null;

  try {
    const key = await getServerPublicKey();
    if (!key) return data; // Fail open if no key? Or fail closed? Fail open for now.

    // Create JWE
    const jwe = await new jose.CompactEncrypt(
      new TextEncoder().encode(JSON.stringify(data)),
    )
      .setProtectedHeader({ alg: "RSA-OAEP-256", enc: "A256GCM" })
      .encrypt(key);

    // Return wrapped
    return { enc: jwe };
  } catch (err) {
    console.error("Encryption failed:", err);
    return data;
  }
}
