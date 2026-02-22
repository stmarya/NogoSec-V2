// src/components/PageHeader.jsx
export default function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="pt-4 md:pt-6 lg:pt-8 pb-3 md:pb-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold tracking-tight">
            {title}
          </h1>
          {subtitle && (
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
