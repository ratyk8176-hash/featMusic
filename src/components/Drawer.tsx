"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export function Drawer({ open, title, subtitle, onClose, children }: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.24 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[3px]"
          />
          <motion.aside
            initial={{ x: "102%", opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "102%", opacity: 0.7 }}
            transition={{ type: "spring", stiffness: 310, damping: 32, mass: 0.9 }}
            className="fixed right-0 top-0 bottom-[80px] z-50 flex w-full max-w-[430px] flex-col bg-surface/[0.94] backdrop-blur-xl hairline-l shadow-[-24px_0_60px_-20px_rgba(0,0,0,0.85)]"
            role="dialog"
            aria-label={title}
          >
            <header className="flex items-start justify-between gap-4 px-5 py-4 hairline-b shrink-0 bg-gradient-to-b from-accent/[0.06] to-transparent">
              <div className="min-w-0">
                <h3 className="truncate text-[16px] font-semibold tracking-[-0.02em] text-ink">
                  {title}
                </h3>
                {subtitle && (
                  <p className="mt-0.5 truncate font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                    {subtitle}
                  </p>
                )}
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.06, rotate: 90 }}
                whileTap={{ scale: 0.92 }}
                onClick={onClose}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg hairline-box text-ink-muted transition-colors hover:text-ink hover:border-hairline-strong"
                aria-label="Закрыть панель"
              >
                <X className="h-4 w-4" />
              </motion.button>
            </header>
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
