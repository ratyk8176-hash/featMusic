"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Play, Disc3 } from "lucide-react";
import type { AlbumDetails, Playlist, Track } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { SpotifyTrackTable } from "./SpotifyTrackTable";

interface AlbumViewProps {
  albumId: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  playlists: Playlist[];
  onPlayTrack: (track: Track, list: Track[]) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist: (artistId: string) => void;
  onStartRadio: (artistId: string, name: string) => void;
  onSaveOffline: (track: Track) => void;
  onDownloadMp3?: (track: Track) => void;
  onPlayNextInQueue: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

export function AlbumView({
  albumId,
  currentTrackId,
  isPlaying,
  likedIds,
  playlists,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onOpenArtist,
  onStartRadio,
  onSaveOffline,
  onDownloadMp3,
  onPlayNextInQueue,
  onAddToQueue,
}: AlbumViewProps) {
  const [data, setData] = useState<AlbumDetails | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/album?id=${encodeURIComponent(albumId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fail"))))
      .then((json: AlbumDetails) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [albumId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-end gap-5">
          <div className="h-36 w-36 rounded-md skeleton-shimmer" />
          <div className="space-y-3 flex-1">
            <div className="h-3 w-20 rounded-sm skeleton-shimmer" />
            <div className="h-9 w-72 rounded-sm skeleton-shimmer" />
          </div>
        </div>
        <div className="h-64 rounded-md skeleton-shimmer" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-md bg-surface p-10 text-center hairline-box text-[14px] text-ink-muted">
        Не удалось загрузить альбом.
      </div>
    );
  }

  const totalSec = data.tracks.reduce((sum, t) => sum + (t.duration || 0), 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-8"
    >
      <div className="flex flex-col sm:flex-row sm:items-end gap-5 rounded-md bg-gradient-to-b from-ink/[0.06] to-surface p-6 hairline-box">
        <div className="h-32 w-32 sm:h-40 sm:w-40 shrink-0 overflow-hidden rounded-md bg-bg hairline-box">
          {data.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.coverUrl} alt={data.title} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-ink-muted">
              <Disc3 className="h-10 w-10" />
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Альбом {data.genre ? `· ${data.genre}` : ""}
          </div>
          <h1 className="text-[30px] sm:text-[42px] font-semibold leading-tight tracking-[-0.03em] text-ink">
            {data.title}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-muted">
            {data.artistId ? (
              <button
                type="button"
                onClick={() => onOpenArtist(data.artistId!)}
                className="font-medium text-ink hover:underline"
              >
                {data.artist}
              </button>
            ) : (
              <span className="font-medium text-ink">{data.artist}</span>
            )}
            {data.releaseDate && <span>· {data.releaseDate.slice(0, 4)}</span>}
            <span className="font-mono text-[11px]">
              · {data.tracks.length} треков · {formatTime(totalSec)}
            </span>
          </div>
          {data.tracks.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onPlayTrack(data.tracks[0], data.tracks)}
                className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-[13px] font-medium text-ink hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Слушать альбом
              </button>
            </div>
          )}
        </div>
      </div>

      <SpotifyTrackTable
        tracks={data.tracks}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        likedIds={likedIds}
        playlists={playlists}
        onPlayTrack={(t) => onPlayTrack(t, data.tracks)}
        onToggleLike={onToggleLike}
        onAddToPlaylist={onAddToPlaylist}
        onOpenArtist={onOpenArtist}
        onStartRadio={(t) => t.artistId && onStartRadio(t.artistId, t.artist)}
        onSaveOffline={onSaveOffline}
        onDownloadMp3={onDownloadMp3}
        onPlayNextInQueue={onPlayNextInQueue}
        onAddToQueue={onAddToQueue}
      />
    </motion.div>
  );
}
