"use client";

import { memo, useRef } from "react";
import { motion } from "framer-motion";
import { Play, Pause } from "lucide-react";
import type { Track } from "@/lib/types";

interface MediaCardProps {
  track: Track;
  isActive: boolean;
  isPlaying: boolean;
  index?: number;
  rank?: number;
  onPlay: () => void;
  onOpenArtist?: (artistId: string) => void;
  onSearchArtist?: (artistName: string) => void;
}

export const MediaCard = memo(function MediaCard({
  track,
  isActive,
  isPlaying,
  index = 0,
  rank,
  onPlay,
  onOpenArtist,
  onSearchArtist,
}: MediaCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const glareRef = useRef<HTMLDivElement | null>(null);
  const delay = Math.min(index, 11) * 0.026;

  // Прямая мутация DOM вместо setState — 0 лишних React-ререндеров и GC на hover!
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 6;
    const ry = (px - 0.5) * 6;
    el.style.transition = "transform 0.09s ease-out, box-shadow 0.25s ease, border-color 0.25s ease";
    el.style.transform = `perspective(680px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-4px)`;
    if (glareRef.current) {
      glareRef.current.style.opacity = "1";
      glareRef.current.style.background = `radial-gradient(210px circle at ${(px * 100).toFixed(1)}% ${(py * 100).toFixed(1)}%, rgba(var(--tint-rgb),0.14), transparent 62%)`;
    }
  };

  const handleMouseLeave = () => {
    const el = cardRef.current;
    if (el) {
      el.style.transition = "transform 0.38s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.32s ease, border-color 0.26s ease";
      el.style.transform = "";
    }
    if (glareRef.current) {
      glareRef.current.style.opacity = "0";
    }
  };

  const isTop3 = typeof rank === "number" && rank <= 3;

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.32, delay, ease: [0.22, 1, 0.36, 1] }}
      whileTap={{ scale: 0.97 }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onPlay}
      className={`group relative flex flex-col overflow-hidden rounded-lg bg-surface/95 p-3 hairline-box cursor-pointer hover:bg-surface-elevated ${
        isActive
          ? isPlaying
            ? "border-accent/60 bg-surface-elevated playing-halo"
            : "border-accent/45 bg-surface-elevated/95"
          : "hover:border-accent/25 hover:shadow-[0_16px_32px_-18px_rgba(0,0,0,0.85)]"
      }`}
    >
      {/* Тёплый динамический блик за курсором */}
      <div
        ref={glareRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-250"
      />

      <div className="relative aspect-square w-full overflow-hidden rounded-md bg-bg mb-3 shadow-[0_8px_20px_-10px_rgba(0,0,0,0.75)]">
        {track.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={track.coverUrl}
            alt={track.title}
            className={`h-full w-full object-cover transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isActive && isPlaying ? "scale-[1.04] saturate-[1.08]" : "group-hover:scale-[1.08] group-hover:saturate-[1.1]"
            }`}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center font-mono text-[11px] text-ink-muted">
            LP
          </div>
        )}

        {/* Мягкая виньетка снизу на обложке */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/15 opacity-60 group-hover:opacity-80 transition-opacity"
        />

        {/* Позиция в чарте (#01, #02, ...) */}
        {typeof rank === "number" ? (
          <span
            className={`absolute left-2 top-2 rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-mono backdrop-blur-md hairline-box ${
              isTop3
                ? "bg-accent text-ink border-accent/80 shadow-[0_4px_14px_rgba(var(--tint-rgb),0.45)]"
                : "bg-bg/80 text-ink"
            }`}
          >
            {String(rank).padStart(2, "0")}
          </span>
        ) : (
          (track.isFullStream || track.source === "local") && (
            <span className="absolute left-2 top-2 rounded-sm bg-bg/80 backdrop-blur-md px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] text-ink hairline-box">
              {track.source === "local" ? "LOCAL" : "FULL"}
            </span>
          )
        )}

        {/* Живой индикатор воспроизведения на активной карточке */}
        {isActive && isPlaying && (
          <span className="absolute right-2 top-2 flex h-6 w-6 items-end justify-center gap-[2px] rounded-sm bg-bg/85 backdrop-blur-md px-1.5 pb-1.5 hairline-box border-accent/40">
            <span className="w-[2.5px] rounded-full bg-accent animate-[eqBounce_0.75s_ease-in-out_infinite] h-[65%]" />
            <span className="w-[2.5px] rounded-full bg-accent animate-[eqBounce_0.52s_ease-in-out_0.15s_infinite] h-[95%]" />
            <span className="w-[2.5px] rounded-full bg-accent animate-[eqBounce_0.85s_ease-in-out_0.3s_infinite] h-[50%]" />
          </span>
        )}

        <motion.button
          type="button"
          whileHover={{ scale: 1.09 }}
          whileTap={{ scale: 0.9 }}
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
          className={`absolute bottom-2.5 right-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-accent text-ink shadow-[0_10px_24px_-4px_rgba(var(--tint-rgb),0.75)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isActive
              ? "opacity-100 translate-y-0 scale-100"
              : "opacity-0 translate-y-3 scale-75 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100"
          }`}
          aria-label={isActive && isPlaying ? "Пауза" : "Слушать"}
        >
          {isActive && isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 fill-current translate-x-[1px]" />
          )}
        </motion.button>
      </div>

      <div
        className={`relative truncate text-[14px] font-medium tracking-[-0.01em] transition-colors ${
          isActive ? "text-accent" : "text-ink group-hover:text-ink"
        }`}
      >
        {track.title}
      </div>
      <div className="relative mt-0.5 truncate text-[12px] text-ink-muted">
        {track.artistId && onOpenArtist ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenArtist(track.artistId!);
            }}
            className="hover:text-ink hover:underline text-left truncate max-w-full"
          >
            {track.artist}
          </button>
        ) : onSearchArtist && track.source !== "local" ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSearchArtist(track.artist.split(",")[0].trim());
            }}
            className="hover:text-ink hover:underline text-left truncate max-w-full"
          >
            {track.artist}
          </button>
        ) : (
          track.artist
        )}
      </div>
    </motion.div>
  );
});
