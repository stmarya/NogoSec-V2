// components/CveDetail/CveCvssChart.jsx
import React from "react";
import { CircularProgressbar, buildStyles } from "react-circular-progressbar";
import "react-circular-progressbar/dist/styles.css";

export default function CveCvssChart({ score = 0 }) {
  const color =
    score >= 9
      ? "#dc2626"
      : score >= 7
      ? "#ea580c"
      : score >= 4
      ? "#facc15"
      : "#10b981";

  return (
    <div className="w-24 h-24">
      <CircularProgressbar
        value={score * 10}
        text={`${score}`}
        styles={buildStyles({
          textColor: "#111827",
          pathColor: color,
          trailColor: "#e5e7eb",
        })}
      />
    </div>
  );
}
