import React, { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CheckIcon, ChevronDownIcon } from "@heroicons/react/24/outline";

export default function FilterDropdown({
  label,
  options,
  multi = false,
  selected,
  onChange,
  buttonClass = "",
  panelClass = "",
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  // Close dropdown when clicking outside
  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  const handleSelect = (opt) => {
    if (multi) {
      onChange(
        selected.includes(opt)
          ? selected.filter((x) => x !== opt)
          : [...selected, opt]
      );
    } else {
      onChange(opt === selected ? "" : opt);
      setOpen(false);
    }
  };

  const isSelected = (opt) => (multi ? selected.includes(opt) : selected === opt);

  return (
    <div className="relative" ref={ref}>
      {/* Modern trigger button */}
      <button
        onClick={() => setOpen((o) => !o)}
        className={`
          group relative px-4 py-2.5 rounded-xl
          bg-white/80 dark:bg-gray-800/80 backdrop-blur-sm
          border border-gray-200/50 dark:border-gray-700/50
          hover:border-cyan-400/50 dark:hover:border-cyan-500/50
          hover:shadow-lg hover:shadow-cyan-500/10
          transition-all duration-300
          flex items-center gap-2 text-sm font-medium
          ${buttonClass}
        `}
      >
        <span>{label}</span>
        <motion.div
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.3, ease: "easeInOut" }}
        >
          <ChevronDownIcon className="w-4 h-4 text-gray-500 group-hover:text-cyan-500 transition-colors" />
        </motion.div>
      </button>

      {/* Dropdown panel with modern styling */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className={`
              absolute right-0 mt-2 min-w-[200px]
              bg-white/95 dark:bg-gray-800/95 backdrop-blur-xl
              border border-gray-200/50 dark:border-gray-700/50
              rounded-2xl shadow-2xl shadow-gray-900/10
              overflow-hidden z-50 max-h-80 overflow-y-auto
              ${panelClass}
            `}
          >
            {/* Options list */}
            <div className="py-2">
              {options.map((opt, idx) => (
                <motion.div
                  key={opt}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: idx * 0.05, duration: 0.2 }}
                  className={`
                    group flex items-center justify-between px-4 py-2.5
                    hover:bg-gradient-to-r hover:from-cyan-50 hover:to-blue-50
                    dark:hover:from-cyan-900/20 dark:hover:to-blue-900/20
                    cursor-pointer transition-all duration-200
                    ${
                      isSelected(opt)
                        ? "bg-gradient-to-r from-cyan-50 to-blue-50 dark:from-cyan-900/20 dark:to-blue-900/20"
                        : ""
                    }
                  `}
                  onClick={() => handleSelect(opt)}
                  tabIndex={0}
                  role="option"
                  aria-selected={isSelected(opt)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleSelect(opt);
                    }
                  }}
                >
                  <span
                    className={`
                      text-sm font-medium transition-colors
                      ${
                        isSelected(opt)
                          ? "text-cyan-600 dark:text-cyan-400"
                          : "text-gray-700 dark:text-gray-300 group-hover:text-cyan-600 dark:group-hover:text-cyan-400"
                      }
                    `}
                  >
                    {opt}
                  </span>
                  
                  {/* Checkmark indicator */}
                  <AnimatePresence>
                    {isSelected(opt) && (
                      <motion.div
                        initial={{ scale: 0, rotate: -180 }}
                        animate={{ scale: 1, rotate: 0 }}
                        exit={{ scale: 0, rotate: 180 }}
                        transition={{ duration: 0.2, ease: "backOut" }}
                      >
                        <CheckIcon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
