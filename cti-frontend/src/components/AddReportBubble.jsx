// ========================================
// src/components/AddReportBubble.jsx (FINAL)
// ========================================
import React from "react";

export default function AddReportBubble({ onClick }) {
  return (
    <button
      type="button"
      title="Add Report"
      className="fixed bottom-6 right-6 z-50 w-16 h-16 rounded-full bg-blue-600 shadow-lg flex items-center justify-center text-white text-3xl hover:bg-blue-700 transition group focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
      style={{ boxShadow: "0 4px 16px rgba(0,0,0,0.18)" }}
      onClick={onClick}
      aria-label="Add Report"
    >
      <span className="pointer-events-none">+</span>
      <span className="absolute bottom-20 right-0 bg-gray-900 text-white text-xs rounded px-2 py-1 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition">
        Add Report
      </span>
    </button>
  );
}
