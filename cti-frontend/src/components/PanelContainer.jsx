// src/components/PanelContainer.jsx
import React from "react";

/**
 * PanelContainer - reusable panel wrapper for consistent style across pages
 * Usage: <PanelContainer> ...children... </PanelContainer>
 */
export default function PanelContainer({ children, className = "", ...props }) {
  return (
    <div
      className={`rounded-2xl shadow-md border border-gray-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900 mb-6 transition-all duration-200 ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}
