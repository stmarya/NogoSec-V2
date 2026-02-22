import React from "react";
import { theme } from "../../constants/colors";

const toneClasses = {
  malicious: { fill: theme.danger, track: theme.track },
  suspicious: { fill: theme.warn, track: theme.track },
  clean: { fill: theme.ok, track: theme.track },
  info: { fill: theme.info, track: theme.track },
  muted: { fill: "var(--muted)", track: theme.track },
  mutedStrong: { fill: "var(--muted)", track: theme.trackStrong },
};

export default function StatBar({
  label,
  value = 0,
  variant = "muted",
  indeterminate = false,
  showValue = false,
}) {
  const v = Math.min(100, Math.max(0, Number(value) || 0));
  const tone = toneClasses[variant] || toneClasses.muted;
  return (
    <div>
      <div className="flex items-center justify-between text-xs mb-1">
        <span>{label}</span>
        {!indeterminate && showValue && <span>{v.toFixed(0)}%</span>}
      </div>
      <div
        className="h-2 rounded-full overflow-hidden"
        style={{ background: tone.track }}
      >
        {indeterminate ? (
          <div
            className="h-full animate-pulse w-3/4"
            style={{ background: tone.fill }}
          />
        ) : (
          <div
            className="h-full"
            style={{ width: `${v}%`, background: tone.fill }}
          />
        )}
      </div>
    </div>
  );
}
