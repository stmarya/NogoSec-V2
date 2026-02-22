import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useLoading } from "../context/LoadingContext";

export default function TopProgressBar() {
  const { visible } = useLoading();

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          key="topbar"
          className="fixed top-0 left-0 right-0 z-[1100]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="h-0.5 bg-blue-600 dark:bg-cyan-400 origin-left"
            initial={{ scaleX: 0.15 }}
            animate={{ scaleX: 0.85 }}
            exit={{ scaleX: 1 }}
            transition={{
              duration: 0.8,
              ease: "easeInOut",
              repeat: Infinity,
              repeatType: "reverse",
            }}
          />
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
