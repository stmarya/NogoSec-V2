// src/utils/cve.js
export function groupByDateAndSeverity(data) {
  const severities = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
  const grouped = {};
  data.forEach((item) => {
    const date = item.published_date.split("T")[0];
    if (!grouped[date]) {
      grouped[date] = { date };
      severities.forEach((s) => (grouped[date][s] = 0));
    }
    const sev = item.severity?.toUpperCase() || "UNKNOWN";
    grouped[date][sev] = (grouped[date][sev] || 0) + 1;
  });
  return Object.values(grouped).sort((a, b) => a.date.localeCompare(b.date));
}
