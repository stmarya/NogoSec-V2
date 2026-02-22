// src/utils/date.js
export function formatDate(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d)) return dateStr;
  // e.g. "2025-05-12"
  return d.toISOString().slice(0, 10);
}
