// src/components/ComputeDateRangeDropdown.jsx
// DEPRECATED SHIM — digantikan oleh Global Time Range (TimeRangeKit)
// Komponen ini dipertahankan agar import lama tidak error.
// Tidak merender apa pun. Gunakan <TimeRangeButton /> di TopBar.

import React from "react";

export default function ComputeDateRangeDropdown(/* legacy props ignored */) {
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.warn(
      "[ComputeDateRangeDropdown] is deprecated. Use <TimeRangeButton /> from TimeRangeKit."
    );
  }
  return null;
}

// Optional named export untuk kompatibilitas
export const DeprecatedComputeDateRangeDropdown = ComputeDateRangeDropdown;
