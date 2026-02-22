import React, { useState } from "react";
import Badge from "../Badge";
import FilterDropdown from "../FilterDropdown";
import { FaSearch, FaFilter, FaTimes } from "react-icons/fa";
// If you have a Select component, import it here. Otherwise, use FilterDropdown for select functionality.
// import Select from "../Select";
const categories = [
  { id: "web-attack", label: "Web Attack", count: 45 },
  { id: "malware", label: "Malware", count: 23 },
  { id: "malicious-url", label: "Malicious URL", count: 67 },
  { id: "remoting", label: "Remoting", count: 12 },
  { id: "other", label: "Other", count: 8 },
];
const severities = [
  { id: "low", label: "Low", color: "text-security-low border-security-low" },
  {
    id: "medium",
    label: "Medium",
    color: "text-security-medium border-security-medium",
  },
  {
    id: "high",
    label: "High",
    color: "text-security-high border-security-high",
  },
  {
    id: "critical",
    label: "Critical",
    color: "text-security-critical border-security-critical",
  },
];
const actions = [
  {
    id: "alert",
    label: "Alert",
    color: "text-security-medium border-security-medium",
  },
  {
    id: "block",
    label: "Block",
    color: "text-security-critical border-security-critical",
  },
  {
    id: "drop",
    label: "Drop",
    color: "text-security-critical border-security-critical",
  },
  {
    id: "allow",
    label: "Allow",
    color: "text-security-success border-security-success",
  },
  {
    id: "quarantine",
    label: "Quarantine",
    color: "text-security-high border-security-high",
  },
  {
    id: "erase",
    label: "Erase",
    color: "text-security-critical border-security-critical",
  },
];

const reputationStatuses = [
  { id: "queued", label: "Queued" },
  { id: "running", label: "Running" },
  { id: "done", label: "Done" },
  { id: "error", label: "Error" },
];

export function FilterBar() {
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedSeverity, setSelectedSeverity] = useState("all");
  const [selectedAction, setSelectedAction] = useState("all");
  const [selectedStatus, setSelectedStatus] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const toggleFilter = (value, selected, setter) => {
    if (selected.includes(value)) {
      setter(selected.filter((item) => item !== value));
    } else {
      setter([...selected, value]);
    }
  };

  const activeFiltersCount =
    selectedCategories.length +
    (selectedSeverity !== "all" ? 1 : 0) +
    (selectedAction !== "all" ? 1 : 0) +
    (selectedStatus !== "all" ? 1 : 0) +
    (searchQuery ? 1 : 0);

  return (
    <div className="mb-4 bg-white dark:bg-neutral-900 rounded-lg shadow p-4">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2 items-center">
          <div className="flex items-center border rounded px-2 py-1 w-64">
            <FaSearch className="mr-2 text-gray-400" />
            <input
              type="text"
              placeholder="Search reports..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full border-none outline-none bg-transparent"
            />
          </div>
          <FilterDropdown
            label="Severity"
            options={[{ id: "all", label: "All Severities" }, ...severities]}
            selected={selectedSeverity}
            onChange={setSelectedSeverity}
          />
          <FilterDropdown
            label="Action"
            options={[{ id: "all", label: "All Actions" }, ...actions]}
            selected={selectedAction}
            onChange={setSelectedAction}
          />
          <FilterDropdown
            label="Status"
            options={[
              { id: "all", label: "All Statuses" },
              ...reputationStatuses,
            ]}
            selected={selectedStatus}
            onChange={setSelectedStatus}
          />
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          {categories.map((cat) => (
            <Badge
              key={cat.id}
              tone={selectedCategories.includes(cat.id) ? "green" : "zinc"}
              onClick={() =>
                toggleFilter(cat.id, selectedCategories, setSelectedCategories)
              }
              className="cursor-pointer"
            >
              {cat.label} <span className="ml-1 text-xs">{cat.count}</span>
            </Badge>
          ))}
        </div>
        {activeFiltersCount > 0 && (
          <div className="flex items-center gap-2">
            <Badge tone="orange">{activeFiltersCount} active filter(s)</Badge>
            <button
              className="text-xs text-muted-foreground flex items-center gap-1"
              onClick={() => {
                setSelectedCategories([]);
                setSelectedSeverity("all");
                setSelectedAction("all");
                setSelectedStatus("all");
                setSearchQuery("");
              }}
            >
              <FaTimes className="w-3 h-3" /> Clear All
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
export default FilterBar;
