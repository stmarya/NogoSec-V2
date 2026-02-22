// components/CveDetail/CveTimeline.jsx
import React from "react";

export default function CveTimeline({ published, modified }) {
  const format = (date) =>
    date
      ? new Date(date).toLocaleString("en-US", {
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "N/A";

  return (
    <div>
      <h2 className="text-xl font-semibold mb-2">Update Timeline</h2>
      <ul className="list-disc pl-6 text-gray-600 text-sm">
        <li>Published: {format(published)}</li>
        <li>Last Modified: {format(modified)}</li>
      </ul>
    </div>
  );
}
