// components/CveDetail/CveReferences.jsx
import React from "react";

export default function CveReferences({ references }) {
  if (!references?.length) return null;

  return (
    <div>
      <h2 className="text-xl font-semibold mb-2">References</h2>
      <ul className="list-disc pl-6 space-y-2 text-blue-700">
        {references.map((ref, i) => (
          <li key={i}>
            <a
              href={ref.url}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:underline"
            >
              {ref.url}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
