import React from "react";

const Skeleton = ({ className, variant = "text", rows = 1 }) => {
  const baseClasses = "animate-pulse bg-gray-200 dark:bg-gray-700 rounded";
  
  const getVariantClasses = () => {
    switch (variant) {
      case "circle":
        return "rounded-full";
      case "rect":
        return "";
      case "text":
      default:
        return "h-4 w-full";
    }
  };

  if (rows > 1) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className={`${baseClasses} ${getVariantClasses()} ${className}`}
          />
        ))}
      </div>
    );
  }

  return (
    <div className={`${baseClasses} ${getVariantClasses()} ${className}`} />
  );
};

export default Skeleton;
