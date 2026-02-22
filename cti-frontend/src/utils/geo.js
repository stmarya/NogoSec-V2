// src/utils/geo.js
export function flagEmoji(cc) {
  if (!cc || cc.length !== 2) return "🏳️";
  const codePoints = cc
    .toUpperCase()
    .split("")
    .map((c) => 127397 + c.charCodeAt());
  return String.fromCodePoint(...codePoints);
}
