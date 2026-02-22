// components/CveDetail/CveAffectedProducts.jsx
import React from "react";

export default function CveAffectedProducts({ configurations }) {
  const items = configurations?.nodes?.flatMap(
    (node) => node.cpeMatch?.map((cpe) => cpe.criteria) ?? []
  );

  if (!items?.length) return null;

  return (
    <div>
      <h2 className="text-xl font-semibold mb-2">Affected Products</h2>
      <ul className="list-disc pl-6 text-gray-700 text-sm space-y-1">
        {items.map((criteria, i) => (
          <li key={i}>{criteria}</li>
        ))}
      </ul>
    </div>
  );
}
