// src/components/StickyFilterBar.jsx
export default function StickyFilterBar({ children }) {
  return (
    <div
      className="sticky top-14 z-40 bg-white/90 dark:bg-gray-900/90 backdrop-blur
                    border-b border-gray-200 dark:border-gray-800"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
        <div className="flex items-center gap-2 flex-wrap">{children}</div>
      </div>
    </div>
  );
}
