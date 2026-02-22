// File: src/utils/leaks.js
// Description: Helpers for masking

export const maskEmail = (e) => (e ? e.replace(/(.).+(@.+)/, "$1***$2") : "");
export const maskPhone = (p) =>
  p ? p.replace(/^(\+?\d{2}).+(\d{2})$/, "$1***$2") : "";
