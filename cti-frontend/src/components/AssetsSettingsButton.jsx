// src/components/AssetsSettingsButton.jsx
// Button to live in TopBar; appears only on /assets and opens the Assets Settings panel via CustomEvent

import React from "react";
import { useLocation } from "react-router-dom";

export default function AssetsSettingsButton({ className = "" }) {
  const { pathname } = useLocation();
  const isAssets = pathname.startsWith("/assets");
  if (!isAssets) return null;
  return (
    <button
      onClick={() =>
        window.dispatchEvent(new CustomEvent("assets:open-settings"))
      }
      className={`px-3 py-2 rounded-md border dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 ${className}`}
      title="Open settings"
    >
      Settings
    </button>
  );
}
