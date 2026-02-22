// src/components/LoadingOverlay.jsx
import React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useLoading } from "../contexts/LoadingContext";

export default function LoadingOverlay() {
  const { visible, label = "Loading data..." } = useLoading();

  return createPortal(
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="overlay"
          className="fixed inset-0 z-[1000] bg-black/30 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 320, damping: 24 }}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
          >
            <div className="rounded-2xl bg-white/90 dark:bg-zinc-900/90 shadow-xl ring-1 ring-black/5 dark:ring-white/10 px-6 py-5 flex items-center gap-4">
              {/* Spinner */}
              <motion.svg
                viewBox="0 0 24 24"
                className="h-6 w-6 text-blue-600 dark:text-cyan-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                animate={{ rotate: 360 }}
                transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
              >
                <circle cx="12" cy="12" r="9" opacity=".25" />
                <path d="M21 12a9 9 0 0 0-9-9" />
              </motion.svg>

              {/* Label + titik animasi */}
              <div className="text-sm font-medium text-gray-800 dark:text-gray-100">
                {label}
                <span className="inline-flex ml-1 text-gray-600 dark:text-gray-300">
                  <motion.span
                    className="w-1 h-1 rounded-full bg-current mx-[2px]"
                    animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: 0 }}
                  />
                  <motion.span
                    className="w-1 h-1 rounded-full bg-current mx-[2px]"
                    animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                    transition={{
                      duration: 0.9,
                      repeat: Infinity,
                      delay: 0.15,
                    }}
                  />
                  <motion.span
                    className="w-1 h-1 rounded-full bg-current mx-[2px]"
                    animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                    transition={{ duration: 0.9, repeat: Infinity, delay: 0.3 }}
                  />
                </span>
              </div>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body
  );
}
