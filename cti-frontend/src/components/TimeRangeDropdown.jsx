// File: src/components/TimeRangeDropdown.jsx
// DEPRECATED SHIM — digantikan oleh Global Time Range (TimeRangeKit)
// Komponen ini dipertahankan agar import lama tidak error.
// Tidak merender apa pun. Pindahkan kontrol rentang waktu ke <TimeRangeButton /> di TopBar.

import React from "react";

export default function TimeRangeDropdown(/* legacy props ignored */) {
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.warn(
      "[TimeRangeDropdown] is deprecated. Use <TimeRangeButton /> from TimeRangeKit in TopBar."
    );
  }
  return null;
}

// Optional named export untuk kompatibilitas
export const DeprecatedTimeRangeDropdown = TimeRangeDropdown;
