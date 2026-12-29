"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Play, Radio, Disc3, Users } from "lucide-react";
import type { ArtistDetails, Playlist, Track } from "@/lib/types";
import { SpotifyTrackTable } from "./SpotifyTrackTable";

interface ArtistViewProps {
  artistId: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  playlists: Playlist[];
  onPlayTrack: (track: Track, list: Track[]) => void;
  onStartRadio: (artistId: string, name: string) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenAlbum: (albumId: string) => void;
  onOpenArtist: (artistId: string) => void;
  onSaveOffline: (track: Track) => void;
  onDownloadMp3?: (track: Track) => void;
  onPlayNextInQueue: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
}

function formatFans(fans?: number): string {
  if (!fans) return "";
  if (fans >= 1_000_000) return `${(fans / 1_000_000).toFixed(1)}M слушателей`;
  if (fans >= 1_000) return `${Math.round(fans / 1_000)}K слушателей`;
  return `${fans} слушателей`;
}

export function ArtistView({
  artistId,
  currentTrackId,
  isPlaying,
  likedIds,
  playlists,
  onPlayTrack,
  onStartRadio,
  onToggleLike,
  onAddToPlaylist,
  onOpenAlbum,
  onOpenArtist,
  onSaveOffline,
  onDownloadMp3,
  onPlayNextInQueue,
  onAddToQueue,
}: ArtistViewProps) {
  const [data, setData] = useState<ArtistDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    fetch(`/api/artist?id=${encodeURIComponent(artistId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fail"))))
      .then((json: ArtistDetails) => {
        if (!cancelled) setData(json);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [artistId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-end gap-5">
          <div className="h-32 w-32 sm:h-40 sm:w-40 rounded-full skeleton-shimmer" />
          <div className="space-y-3 flex-1">
            <div className="h-3 w-20 rounded-sm skeleton-shimmer" />
            <div className="h-10 w-64 rounded-sm skeleton-shimmer" />
            <div className="h-8 w-40 rounded-full skeleton-shimmer" />
          </div>
        </div>
        <div className="h-64 rounded-md skeleton-shimmer" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-md bg-surface p-10 text-center hairline-box text-[14px] text-ink-muted">
        Не удалось загрузить профиль артиста.
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-8 pb-8"
    >
      {/* Шапка артиста */}
      <div className="flex flex-col sm:flex-row sm:items-end gap-5 rounded-md bg-gradient-to-b from-accent/[0.14] to-surface p-6 hairline-box">
        <div className="h-28 w-28 sm:h-36 sm:w-36 shrink-0 overflow-hidden rounded-full bg-bg hairline-box">
          {data.pictureUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={data.pictureUrl} alt={data.name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-ink-muted">
              <Users className="h-10 w-10" />
            </div>
          )}
        </div>
        <div className="min-w-0 space-y-2.5">
          <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-ink-muted">
            Исполнитель
          </div>
          <h1 className="text-[32px] sm:text-[46px] font-semibold leading-none tracking-[-0.03em] text-ink truncate">
            {data.name}
          </h1>
          {data.fans ? (
            <div className="font-mono text-[11px] text-ink-muted">{formatFans(data.fans)}</div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {data.topTracks.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayTrack(data.topTracks[0], data.topTracks)}
                className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-[13px] font-medium text-ink hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Слушать
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartRadio(data.id, data.name)}
              className="inline-flex items-center gap-2 rounded-full bg-bg px-4 py-2 text-[13px] text-ink hairline-box hover:border-hairline-strong"
            >
              <Radio className="h-3.5 w-3.5 text-accent" />
              Радио
            </button>
          </div>
        </div>
      </div>

      {/* Популярные треки */}
      <section className="space-y-3">
        <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">Популярные треки</h2>
        <SpotifyTrackTable
          tracks={data.topTracks}
          currentTrackId={currentTrackId}
          isPlaying={isPlaying}
          likedIds={likedIds}
          playlists={playlists}
          onPlayTrack={(t) => onPlayTrack(t, data.topTracks)}
          onToggleLike={onToggleLike}
          onAddToPlaylist={onAddToPlaylist}
          onOpenAlbum={onOpenAlbum}
          onOpenArtist={onOpenArtist}
          onStartRadio={(t) => t.artistId && onStartRadio(t.artistId, t.artist)}
          onSaveOffline={onSaveOffline}
          onDownloadMp3={onDownloadMp3}
          onPlayNextInQueue={onPlayNextInQueue}
          onAddToQueue={onAddToQueue}
        />
      </section>

      {/* Альбомы и синглы */}
      {data.albums.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">Альбомы и синглы</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {data.albums.slice(0, 12).map((alb) => (
              <button
                key={alb.id}
                type="button"
                onClick={() => onOpenAlbum(alb.id)}
                className="group flex flex-col rounded-md bg-surface p-3 hairline-box text-left transition-colors hover:bg-surface-elevated"
              >
                <div className="aspect-square w-full overflow-hidden rounded-sm bg-bg mb-2.5">
                  {alb.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={alb.coverUrl}
                      alt={alb.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-ink-muted">
                      <Disc3 className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="truncate w-full text-[13.5px] font-medium text-ink">{alb.title}</div>
                <div className="mt-0.5 font-mono text-[10px] text-ink-muted">
                  {(alb.releaseDate || "").slice(0, 4)}
                  {alb.recordType ? ` · ${alb.recordType.toUpperCase()}` : ""}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Похожие артисты */}
      {data.related.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">Похожие исполнители</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {data.related.slice(0, 6).map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => onOpenArtist(rel.id)}
                className="group flex flex-col items-center rounded-md bg-surface p-3.5 hairline-box text-center transition-colors hover:bg-surface-elevated"
              >
                <div className="aspect-square w-full max-w-[120px] overflow-hidden rounded-full bg-bg mb-2.5 hairline-box">
                  {rel.pictureUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={rel.pictureUrl}
                      alt={rel.name}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                      loading="lazy"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-ink-muted">
                      <Users className="h-6 w-6" />
                    </div>
                  )}
                </div>
                <div className="truncate w-full text-[13.5px] font-medium text-ink">{rel.name}</div>
                <div className="text-[11px] text-ink-muted">Исполнитель</div>
              </button>
            ))}
          </div>
        </section>
      )}
    </motion.div>
  );
}
