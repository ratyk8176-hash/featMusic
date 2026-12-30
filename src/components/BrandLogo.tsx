"use client";

import { motion } from "framer-motion";

interface BrandLogoProps {
  isPlaying?: boolean;
  size?: "sm" | "lg";
  onClick?: () => void;
}

/**
 * Живой минималистичный логотип featMusic:
 * сигнальная оранжевая точка записи (● #FF5A1F) слева от слова featMusic.
 */
export function BrandLogo({ isPlaying = false, size = "sm", onClick }: BrandLogoProps) {
  const isLg = size === "lg";
  const content = (
    <>
      <span className="relative inline-flex items-center justify-center shrink-0">
        {isPlaying && (
          <>
            <motion.span
              className="absolute rounded-full bg-accent/45"
              style={{
                width: isLg ? 14 : 9,
                height: isLg ? 14 : 9,
              }}
              animate={{ scale: [1, 2.25], opacity: [0.6, 0] }}
              transition={{ duration: 1.9, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
            />
            <motion.span
              className="absolute rounded-full border border-accent/55"
              style={{
                width: isLg ? 14 : 9,
                height: isLg ? 14 : 9,
              }}
              animate={{ scale: [1, 2.75], opacity: [0.45, 0] }}
              transition={{ duration: 1.9, delay: 0.45, repeat: Infinity, ease: [0.22, 1, 0.36, 1] }}
            />
          </>
        )}
        <motion.span
          className="relative block rounded-full bg-accent shadow-[0_0_12px_rgba(var(--tint-rgb),0.55)]"
          style={{
            width: isLg ? 12 : 8.5,
            height: isLg ? 12 : 8.5,
          }}
          animate={isPlaying ? { scale: [1, 1.18, 1], opacity: [1, 0.8, 1] } : { scale: 1, opacity: 1 }}
          transition={{ duration: 1.6, repeat: isPlaying ? Infinity : 0, ease: "easeInOut" }}
        />
      </span>
      <span
        className={`font-sans font-semibold tracking-[-0.03em] text-ink transition-all duration-200 group-hover:text-accent ${
          isLg ? "text-[26px] leading-none" : "text-[17.5px] leading-none"
        }`}
      >
        featMusic
      </span>
    </>
  );

  if (onClick) {
    return (
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={onClick}
        className={`inline-flex items-center select-none group cursor-pointer focus:outline-none ${
          isLg ? "gap-3.5" : "gap-2.5"
        }`}
        aria-label="featMusic"
      >
        {content}
      </motion.button>
    );
  }

  return (
    <div
      className={`inline-flex items-center select-none group ${isLg ? "gap-3.5" : "gap-2.5"}`}
      aria-label="featMusic"
    >
      {content}
    </div>
  );
}
