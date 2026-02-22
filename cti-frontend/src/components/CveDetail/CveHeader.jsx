// components/CveDetail/CveHeader.jsx
import React from "react";

export default function CveHeader({ id, description }) {
  return (
    <div className="p-6 bg-blue-50 border border-blue-200 rounded-lg shadow">
      <h1 className="text-3xl font-bold text-blue-700 mb-2">{id}</h1>
      <p className="text-gray-700 text-lg leading-relaxed">
        {description || "No description available."}
      </p>
    </div>
  );
}
