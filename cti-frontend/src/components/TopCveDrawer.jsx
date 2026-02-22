import { useState, useEffect, useMemo } from "react";
import { fetchCVEs } from "../services/api";
import { formatDate } from "../utils/date";
import FilterDropdown from "./FilterDropdown";

export default function TopCveDrawer({ isOpen, onClose, start, end }) {
  const severityOptions = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];
  const [selectedSeverities, setSelectedSeverities] = useState([]);
  const [selectedVendor, setSelectedVendor] = useState("");
  const [topCVEs, setTopCVEs] = useState([]);
  const [vendorOptions, setVendorOptions] = useState([]);

  // Fetch CVEs and apply filters, then limit to top 15
  useEffect(() => {
    if (!isOpen) return;
    (async () => {
      const all = await fetchCVEs(start, end);
      // Set vendor options based on available data
      setVendorOptions([...new Set(all.map((c) => c.source)).values()]);
      // Filter by severity
      const bySeverity =
        selectedSeverities.length > 0
          ? all.filter((c) =>
              selectedSeverities.includes((c.severity || "").toUpperCase())
            )
          : all;
      // Filter by vendor (source)
      const byVendor = selectedVendor
        ? bySeverity.filter((c) => c.source === selectedVendor)
        : bySeverity;
      // Limit to first 15 CVEs
      setTopCVEs(byVendor.slice(0, 15));
    })();
  }, [isOpen, start, end, selectedSeverities, selectedVendor]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="absolute inset-0 bg-black bg-opacity-50"
        onClick={onClose}
      />
      <div className="relative ml-auto w-96 max-w-full h-full bg-white dark:bg-gray-800 shadow-lg flex flex-col">
        <div className="flex justify-between items-center p-4 border-b">
          <h2 className="font-semibold text-lg">Top 15 CVE Terbaru</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 text-2xl leading-none"
          >
            &times;
          </button>
        </div>
        <div className="flex space-x-2 p-4 border-b">
          <FilterDropdown
            label="Severity"
            options={severityOptions}
            multi
            selected={selectedSeverities}
            onChange={setSelectedSeverities}
            buttonClass="bg-cyan-500 text-white"
            panelClass="w-40 max-h-60 overflow-auto"
          />
          <FilterDropdown
            label="Vendor"
            options={vendorOptions}
            multi={false}
            selected={selectedVendor}
            onChange={setSelectedVendor}
            buttonClass="bg-pink-500 text-white"
            panelClass="w-40 max-h-60 overflow-auto"
          />
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="p-2 text-left">ID</th>
                <th className="p-2 text-left">Severity</th>
                <th className="p-2 text-left">Vendor</th>
                <th className="p-2 text-left">Date</th>
              </tr>
            </thead>
            <tbody>
              {topCVEs.map((cve) => (
                <tr
                  key={cve.id}
                  className="border-t hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  <td className="p-2">{cve.id}</td>
                  <td className="p-2">{cve.severity}</td>
                  <td className="p-2">{cve.source}</td>
                  <td className="p-2">{formatDate(cve.published_date)}</td>
                </tr>
              ))}
              {topCVEs.length === 0 && (
                <tr>
                  <td colSpan={4} className="p-4 text-center text-gray-400">
                    No data
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
