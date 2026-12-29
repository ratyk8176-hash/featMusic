"use client";

import { ListMusic } from "lucide-react";
import type { Track } from "@/lib/types";

interface PlaylistMosaicProps {
  tracks: Track[];
  className?: string;
}

/**
 * Обложка-мозаика 2×2 в стиле Spotify из первых 4 треков плейлиста.
 */
export function PlaylistMosaic({ tracks, className = "h-32 w-32 sm:h-36 sm:w-36" }: PlaylistMosaicProps) {
  const covers = tracks
    .map((t) => t.coverUrl)
    .filter((u): u is string => Boolean(u))
    .slice(0, 4);

  if (covers.length === 0) {
    return (
      <div className={`flex shrink-0 items-center justify-center rounded-md bg-surface hairline-box ${className}`}>
        <ListMusic className="h-10 w-10 text-ink-muted" />
      </div>
    );
  }

  if (covers.length < 4) {
    return (
      <div className={`shrink-0 overflow-hidden rounded-md bg-bg hairline-box ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={covers[0]} alt="" className="h-full w-full object-cover" />
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-2 grid-rows-2 shrink-0 overflow-hidden rounded-md bg-bg hairline-box ${className}`}>
      {covers.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} src={src} alt="" className="h-full w-full object-cover" />
      ))}
    </div>
  );
}
