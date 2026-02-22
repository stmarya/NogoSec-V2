// src/components/SummaryCard.jsx
import React from "react";

export default function SummaryCard({
  bgClass = "bg-blue-600",
  clientName,
  totalAsset,
  topProduct, // { name, version, cveId }
  className = "",
}) {
  const { name, version, cveId } = topProduct;
  const productLabel = `${name} ${version}${cveId ? ` (${cveId})` : ""}`;

  // Map simple bg classes to richer gradients for "Premium" look
  const gradientMap = {
    "bg-cyan-500": "bg-gradient-to-br from-cyan-500 to-blue-600",
    "bg-pink-500": "bg-gradient-to-br from-pink-500 to-rose-600",
    "bg-orange-500": "bg-gradient-to-br from-orange-500 to-amber-600",
  };

  const finalBg = gradientMap[bgClass] || bgClass;

  return (
    <div
      className={`${finalBg} text-white rounded-xl p-4 md:p-5 flex flex-col justify-between min-h-[100px] shadow-sm hover:shadow transition-shadow duration-200 ${className}`}
    >
      <div className="flex justify-between items-start mb-2">
        <span className="text-xs font-bold uppercase tracking-wider opacity-90">
          {clientName}
        </span>
        <span className="text-2xl font-bold leading-none">{totalAsset}</span>
      </div>
      <div>
        <div className="text-xs opacity-75 mb-0.5">Top Vulnerable Product</div>
        <div className="text-sm font-semibold truncate leading-tight" title={productLabel}>
          {productLabel}
        </div>
      </div>
    </div>
  );
}
