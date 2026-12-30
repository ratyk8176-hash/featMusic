"use client";

import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const ITEMS = [
  ["Space", "Play / Pause"],
  ["Ctrl + K / /", "Быстрый поиск"],
  ["F", "Развернуть плеер (Текст / EQ / Очередь)"],
  ["← / →", "Перемотка ±5 сек."],
  ["Shift + ← / → · P / N", "Предыдущий / Скип (следующий трек)"],
  ["↑ / ↓ (или колесо)", "Громкость ±5%"],
  ["M", "Выключить / включить звук"],
  ["L", "Лайк текущего трека (или 2× клик по обложке)"],
  ["Y / Q", "Текст трека / Очередь"],
  ["[ / ] · \\", "Скорость −0.05x / +0.05x / Сброс 1.0x"],
  ["S", "Перемешать очередь (Shuffle)"],
  ["?", "Показать эту справку"],
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/65"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="relative z-10 w-full max-w-md rounded-md bg-surface hairline-box p-5 space-y-4"
            role="dialog"
            aria-label="Горячие клавиши"
          >
            <div className="flex items-center justify-between hairline-b pb-3">
              <h3 className="text-[16px] font-semibold text-ink">Горячие клавиши</h3>
              <button
                type="button"
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted hover:text-ink"
                aria-label="Закрыть"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="divide-y divide-[rgba(242,239,233,0.06)]">
              {ITEMS.map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between py-2 text-[13px]">
                  <span className="text-ink-muted">{desc}</span>
                  <kbd className="rounded-sm bg-bg px-2 py-0.5 font-mono text-[10.5px] text-ink hairline-box">
                    {key}
                  </kbd>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
