// src/utils/detect.js
export function detectType(raw) {
  const v = (raw || "").trim();
  if (!v) return "unknown";
  if (/^https?:\/\//i.test(v)) return "url"; // URL
  const ipv4 =
    /^(?:(?:25[0-5]|2[0-4]\d|1?\d{1,2})\.){3}(?:25[0-5]|2[0-4]\d|1?\d{1,2})$/;
  if (ipv4.test(v)) return "ip";
  const ipv6 =
    /^((?:[0-9A-F]{1,4}:){7}[0-9A-F]{1,4}|(?:[0-9A-F]{1,4}:){1,7}:|::1)$/i;
  if (ipv6.test(v)) return "ip";
  if (/^[A-F0-9]{64}$/i.test(v)) return "hash"; // SHA256
  if (/^[A-F0-9]{40}$/i.test(v)) return "hash"; // SHA1
  if (/^[A-F0-9]{32}$/i.test(v)) return "hash"; // MD5
  const domain = /^(?!-)(?:[a-z0-9-]{1,63}\.)+[a-z]{2,}$/i;
  if (domain.test(v)) return "domain";
  return "unknown";
}
