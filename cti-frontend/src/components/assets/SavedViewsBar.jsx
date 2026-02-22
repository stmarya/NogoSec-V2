// src/components/SavedViewsBar.jsx
import React, { useEffect, useMemo, useState } from "react";

const LS_KEY = "asset_saved_views_v1";

export default function SavedViewsBar({ currentFilters, onApply }) {
  const [name, setName] = useState("");
  const [views, setViews] = useState({}); // { name: filters }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) setViews(JSON.parse(raw) || {});
    } catch {}
  }, []);

  const names = useMemo(() => Object.keys(views).sort(), [views]);

  const saveViews = (obj) => {
    setViews(obj);
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(obj));
    } catch {}
  };

  const handleSave = () => {
    const nm =
      name.trim() || prompt("Nama Saved View? (mis: Prod+KEV+Overdue)") || "";
    if (!nm) return;
    const newViews = { ...views, [nm]: currentFilters };
    saveViews(newViews);
    setName(nm);
  };

  const handleApply = (nm) => {
    setName(nm);
    const v = views[nm];
    if (v) onApply?.(v);
  };

  const handleDelete = () => {
    if (!name) return;
    if (!window.confirm(`Hapus saved view "${name}"?`)) return;
    const cp = { ...views };
    delete cp[name];
    saveViews(cp);
    setName("");
  };

  const handleUpdate = () => {
    if (!name) return handleSave();
    const cp = { ...views, [name]: currentFilters };
    saveViews(cp);
  };

  const handleClear = () => {
    setName("");
    onApply?.({});
  };

  return (
    <div className="flex flex-col md:flex-row gap-2 md:items-center md:justify-between">
      <div className="flex items-center gap-2">
        <select
          value={name}
          onChange={(e) => handleApply(e.target.value)}
          className="px-3 py-2 rounded-xl border dark:border-gray-700 bg-white dark:bg-gray-900"
        >
          <option value="">Saved Views…</option>
          {names.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button
          onClick={handleSave}
          className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
        >
          Save Current
        </button>
        <button
          onClick={handleUpdate}
          className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
          disabled={!name}
        >
          Update
        </button>
        <button
          onClick={handleDelete}
          className="px-3 py-2 rounded-xl border border-red-300 text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-900/30"
          disabled={!name}
        >
          Delete
        </button>
      </div>
      <button
        onClick={handleClear}
        className="px-3 py-2 rounded-xl border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-900"
      >
        Clear Filters
      </button>
    </div>
  );
}
