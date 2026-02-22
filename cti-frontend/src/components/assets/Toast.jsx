import React, { useEffect } from "react";

export function ToastContainer({ toasts = [], onDismiss }) {
  return (
    <div className="fixed right-4 top-4 z-[1200] flex w-[360px] flex-col gap-2">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

function toneStyles(tone) {
  switch (tone) {
    case "success":
      return "bg-green-50 border-green-200 text-green-800";
    case "warning":
      return "bg-amber-50 border-amber-200 text-amber-800";
    case "danger":
      return "bg-red-50 border-red-200 text-red-800";
    default:
      return "bg-white border-gray-200 text-gray-900";
  }
}

function ToastItem({ toast, onDismiss }) {
  useEffect(() => {
    if (!toast.duration) return;
    const t = setTimeout(onDismiss, toast.duration);
    return () => clearTimeout(t);
  }, [toast.duration, onDismiss]);

  return (
    <div className={`rounded-xl border shadow ${toneStyles(toast.tone)}`}>
      <div className="flex items-start gap-3 p-3">
        <div className="flex-1">
          {toast.title && (
            <div className="text-sm font-semibold">{toast.title}</div>
          )}
          {toast.description && (
            <div className="text-sm opacity-80">{toast.description}</div>
          )}
          {toast.actions?.length > 0 && (
            <div className="mt-2 flex gap-2">
              {toast.actions.map((a, i) => (
                <button
                  key={i}
                  onClick={() => {
                    a.onClick?.();
                    onDismiss();
                  }}
                  className="rounded-lg border px-2 py-1 text-sm hover:bg-black/5"
                >
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          aria-label="Close"
          onClick={onDismiss}
          className="rounded-md px-1.5 py-1 text-sm opacity-60 hover:bg-black/5"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
