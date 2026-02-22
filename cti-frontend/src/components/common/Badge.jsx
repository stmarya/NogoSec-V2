// src/components/common/Badge.jsx
import React from "react";

const toneClass = {
  default: "bg-neutral-100 text-neutral-800",
  good: "bg-green-100 text-green-800",
  warn: "bg-amber-100 text-amber-800",
  bad: "bg-red-100 text-red-800",
  muted: "bg-neutral-200 text-neutral-700",
  info: "bg-blue-100 text-blue-800",
};

export default function Badge({ children, tone = "default", title }) {
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded ${
        toneClass[tone] || toneClass.default
      }`}
      title={title}
    >
      {children}
    </span>
  );
}
