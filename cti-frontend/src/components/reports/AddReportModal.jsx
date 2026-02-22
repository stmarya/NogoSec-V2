// ====================================================
// src/components/reports/AddReportModal.jsx (FULL FINAL)
// A11y-friendly modal wrapper for AddReportForm
// - Portal to <body>, backdrop click, Esc to close
// - Sticky header & footer (Cancel / Submit)
// - Responsive (max-w-3xl -> md:max-w-4xl)
// - Focus trap + body scroll lock
// - Hides AddReportForm's internal header & submit button
//   and triggers child form submit from footer
// ====================================================
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import AddReportForm from "./AddReportForm";

export default function AddReportModal({
  open = false,
  onClose,
  onSubmit, // (payload) => Promise|void
  title = "Add New Report",
  closeOnBackdrop = true,
}) {
  const [submitting, setSubmitting] = useState(false);

  const rootRef = useRef(null); // modal card container
  const formRef = useRef(null); // child <form> element
  const closeBtnRef = useRef(null); // header close button

  // ===== Scroll lock on body =====
  useEffect(() => {
    if (!open) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [open]);

  // ===== Find child <form> after mount =====
  useEffect(() => {
    if (!open) return;
    // small delay to ensure child mounted
    const t = setTimeout(() => {
      if (rootRef.current) {
        formRef.current = rootRef.current.querySelector("form");
        // autofocus: first focusable or Close button
        const firstFocusable =
          rootRef.current.querySelector(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          ) || closeBtnRef.current;
        firstFocusable?.focus?.();
      }
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  // ===== Focus trap & Esc =====
  useEffect(() => {
    if (!open) return;
    const handler = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = rootRef.current?.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      if (!focusables || focusables.length === 0) return;

      const list = Array.from(focusables).filter(
        (el) =>
          !el.hasAttribute("disabled") && el.getAttribute("tabindex") !== "-1"
      );
      const first = list[0];
      const last = list[list.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handler, true);
    return () => document.removeEventListener("keydown", handler, true);
  }, [open, onClose]);

  // ===== Footer submit triggers child form =====
  const triggerSubmit = () => {
    if (submitting) return;
    // Prefer native requestSubmit when available
    if (formRef.current?.requestSubmit) {
      formRef.current.requestSubmit();
    } else if (formRef.current) {
      const ev = new Event("submit", { bubbles: true, cancelable: true });
      formRef.current.dispatchEvent(ev);
    }
  };

  // ===== Backdrop click (only if click on backdrop itself) =====
  const onBackdropClick = (e) => {
    if (!closeOnBackdrop || submitting) return;
    if (e.target === e.currentTarget) onClose?.();
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-report-modal-title"
    >
      {/* Scoped CSS to hide AddReportForm chrome inside modal */}
      <style>{`
        [data-armodal] .card-header { display: none !important; }
        [data-armodal] form > button[type="submit"] { display: none !important; }
      `}</style>

      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onBackdropClick}
      />

      {/* Card */}
      <div className="absolute inset-0 grid place-items-center px-4">
        <div
          ref={rootRef}
          data-armodal
          className="relative w-full max-w-3xl md:max-w-4xl bg-white dark:bg-neutral-900 rounded-2xl shadow-xl ring-1 ring-black/5 overflow-hidden animate-[armodalIn_.16s_ease-out]"
        >
          {/* Header (sticky) */}
          <div className="sticky top-0 z-10 bg-white/90 dark:bg-neutral-900/90 backdrop-blur border-b border-gray-200 dark:border-neutral-800 px-6 py-3 flex items-center justify-between">
            <h3 id="add-report-modal-title" className="text-lg font-semibold">
              {title}
            </h3>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => onClose?.()}
              className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-neutral-700 hover:bg-gray-50 dark:hover:bg-neutral-800"
            >
              Close
            </button>
          </div>

          {/* Body (scrollable) */}
          <div
            className="px-6 pt-4 pb-6 overflow-y-auto"
            style={{ maxHeight: "calc(90vh - 112px)" }} // account for header+footer
          >
            <AddReportForm
              onClose={onClose}
              onSubmit={async (payload) => {
                try {
                  setSubmitting(true);
                  if (typeof onSubmit === "function") {
                    await onSubmit(payload);
                  }
                } finally {
                  setSubmitting(false);
                }
              }}
            />
          </div>

          {/* Footer (sticky) */}
          <div className="sticky bottom-0 bg-white/90 dark:bg-neutral-900/90 backdrop-blur border-t border-gray-200 dark:border-neutral-800 px-6 py-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => onClose?.()}
              className="px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-neutral-700 hover:bg-gray-50 dark:hover:bg-neutral-800"
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={triggerSubmit}
              disabled={submitting}
              className="px-4 py-2 text-sm rounded-lg bg-black text-white disabled:opacity-40"
            >
              {submitting ? "Submitting..." : "Submit"}
            </button>
          </div>
        </div>
      </div>

      {/* Small enter animation */}
      <style>{`
        @keyframes armodalIn {
          from { opacity: .8; transform: translateY(6px) scale(.995); }
          to   { opacity: 1;  transform: translateY(0)   scale(1); }
        }
      `}</style>
    </div>,
    document.body
  );
}
