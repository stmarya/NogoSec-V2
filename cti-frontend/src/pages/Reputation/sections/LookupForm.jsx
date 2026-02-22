// src/pages/Reputation/sections/LookupForm.jsx
import React, { useRef } from "react";
import { FaSearch, FaUpload, FaStethoscope } from "react-icons/fa";

export default function LookupForm({
  mode,
  setMode,
  value,
  setValue,
  typ,
  setTyp,
  guess,
  typeOptions,
  onLookup,
  onUpload,
  loading,
  err,
  onDismissError,
  onDiagnostics,
  diagLoading,
  onFileChange,
}) {
  const fileInputRef = useRef(null);

  const submitLookup = (e) => {
    e?.preventDefault?.();
    if (mode === "lookup") onLookup?.();
    else onUpload?.();
  };

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden">
      {/* Header with Mode Tabs */}
      <div className="border-b border-gray-200 dark:border-gray-700 px-4 py-3 bg-gray-50 dark:bg-gray-900">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 p-1">
            <button
              type="button"
              onClick={() => setMode("lookup")}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors flex items-center gap-2 ${
                mode === "lookup"
                  ? "bg-blue-600 text-white"
                  : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
              }`}
            >
              <FaSearch className="text-xs" />
              Lookup
            </button>
            <button
              type="button"
              onClick={() => setMode("upload")}
              className={`px-4 py-2 rounded-md text-sm font-medium transition-colors flex items-center gap-2 ${
                mode === "upload"
                  ? "bg-blue-600 text-white"
                  : "text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
              }`}
            >
              <FaUpload className="text-xs" />
              Upload
            </button>
          </div>
          
          <div className="flex-1" />
          
          <button
            type="button"
            className="px-4 py-2 rounded-lg text-sm font-medium border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            onClick={onDiagnostics}
            disabled={diagLoading}
            title="Self-test all providers"
          >
            <FaStethoscope className="text-xs" />
            {diagLoading ? "Testing..." : "Diagnostics"}
          </button>
        </div>
      </div>

      {/* Search Form */}
      <form onSubmit={submitLookup} className="p-4 space-y-4">
        {mode === "lookup" ? (
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 relative">
              <input
                className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-4 py-3 text-base bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-shadow"
                placeholder="Enter IP, Domain, URL, or Hash (MD5, SHA1, SHA256)..."
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            
            <div className="flex gap-2">
              <select
                className="border border-gray-300 dark:border-gray-600 rounded-lg px-4 py-3 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent min-w-[140px]"
                value={typ}
                onChange={(e) => setTyp(e.target.value)}
              >
                <option value="">Auto ({guess})</option>
                {typeOptions.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt.toUpperCase()}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                className="px-6 py-3 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors min-w-[120px]"
                disabled={loading || !value.trim()}
              >
                {loading ? "Checking..." : "Check"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => onFileChange?.(e.target.files?.[0] || null)}
              />
              <div
                className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-8 text-center cursor-pointer hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/10 transition-colors"
                onClick={() => fileInputRef.current?.click()}
              >
                <FaUpload className="mx-auto text-3xl text-gray-400 mb-3" />
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Click to select a file
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400">
                  {fileInputRef.current?.files?.[0]?.name || "No file selected"}
                </div>
              </div>
            </label>

            <button
              type="submit"
              className="w-full px-6 py-3 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 active:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              disabled={loading || !fileInputRef.current?.files?.[0]}
            >
              {loading ? "Analyzing..." : "Analyze File"}
            </button>
          </div>
        )}
      </form>

      {/* Error Message */}
      {err && (
        <div className="mx-4 mb-4 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4">
          <div className="flex items-start gap-3">
            <div className="flex-shrink-0 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center text-xs font-bold">
              !
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-red-800 dark:text-red-200">
                {err}
              </p>
            </div>
            <button
              className="flex-shrink-0 text-sm font-medium text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-200 underline"
              onClick={onDismissError}
              type="button"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
