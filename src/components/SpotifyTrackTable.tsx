"use client";

import { useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Heart,
  Pause,
  Play,
  MoreHorizontal,
  ListPlus,
  ListEnd,
  Radio,
  User,
  Disc3,
  Download,
  FolderDown,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import type { Playlist, Track } from "@/lib/types";
import { formatTime, formatTrackIndex } from "@/lib/utils";

interface SpotifyTrackTableProps {
  tracks: Track[];
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  playlists: Playlist[];
  onPlayTrack: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onRemoveFromList?: (track: Track) => void;
  onMoveTrack?: (index: number, delta: -1 | 1) => void;
  onOpenArtist?: (artistId: string) => void;
  onOpenAlbum?: (albumId: string) => void;
  onStartRadio?: (track: Track) => void;
  onSaveOffline?: (track: Track) => void;
  onDownloadMp3?: (track: Track) => void;
  onPlayNextInQueue?: (track: Track) => void;
  onAddToQueue?: (track: Track) => void;
  onSearchArtist?: (artistName: string) => void;
  onCopied?: (track: Track) => void;
  compact?: boolean;
  emptyText?: string;
}

export function SpotifyTrackTable({
  tracks,
  currentTrackId,
  isPlaying,
  likedIds,
  playlists,
  onPlayTrack,
  onToggleLike,
  onAddToPlaylist,
  onRemoveFromList,
  onMoveTrack,
  onOpenArtist,
  onOpenAlbum,
  onStartRadio,
  onSaveOffline,
  onDownloadMp3,
  onPlayNextInQueue,
  onAddToQueue,
  onSearchArtist,
  onCopied,
  compact = false,
  emptyText = "Треков пока нет",
}: SpotifyTrackTableProps) {
  const [menuIdx, setMenuIdx] = useState<number | null>(null);
  const [menuUpward, setMenuUpward] = useState(false);
  const [showPlaylistsSub, setShowPlaylistsSub] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shouldVirtualize = tracks.length > 30;
  const rowVirtualizer = useVirtualizer({
    count: shouldVirtualize ? tracks.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 62,
    overscan: 8,
  });

  const openMenuAt = (idx: number, anchorEl: HTMLElement | null) => {
    if (anchorEl && typeof window !== "undefined") {
      const rect = anchorEl.getBoundingClientRect();
      const spaceBelow = window.innerHeight - 96 - rect.bottom;
      setMenuUpward(spaceBelow < 310);
    } else {
      setMenuUpward(idx >= tracks.length - 2 && tracks.length >= 3);
    }
    setMenuIdx(idx);
    setShowPlaylistsSub(false);
  };

  useEffect(() => {
    if (menuIdx === null) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuIdx(null);
        setShowPlaylistsSub(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuIdx(null);
        setShowPlaylistsSub(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onEsc);
    };
  }, [menuIdx]);

  if (tracks.length === 0) {
    return (
      <div className="rounded-md bg-surface/60 hairline-box px-6 py-12 text-center text-[13.5px] text-ink-muted">
        {emptyText}
      </div>
    );
  }

  const rowGridClass = compact
    ? "grid-cols-[28px_42px_minmax(0,1fr)_auto]"
    : "grid-cols-[30px_42px_minmax(0,1fr)_auto] lg:grid-cols-[36px_46px_minmax(0,1fr)_minmax(100px,170px)_56px_54px_100px]";

  return (
    <div ref={containerRef} className="w-full min-w-0 rounded-md bg-surface/70 hairline-box">
      <div
        className={`grid ${rowGridClass} items-center gap-3 px-3 sm:px-4 py-2.5 hairline-b font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted`}
      >
        <span>#</span>
        <span />
        <span>Название</span>
        {!compact && <span className="hidden lg:block">Альбом</span>}
        {!compact && <span className="hidden lg:block">Формат</span>}
        {!compact && <span className="hidden lg:block text-right">Время</span>}
        <span className="text-right">{compact ? "Время" : "Действ."}</span>
      </div>

      <div
        ref={scrollRef}
        className={
          shouldVirtualize
            ? "max-h-[68vh] overflow-y-auto overflow-x-hidden divide-y divide-[rgba(242,239,233,0.06)]"
            : "divide-y divide-[rgba(242,239,233,0.06)]"
        }
      >
        <div
          style={
            shouldVirtualize
              ? { height: `${rowVirtualizer.getTotalSize()}px`, position: "relative" }
              : undefined
          }
        >
        {(shouldVirtualize
          ? rowVirtualizer.getVirtualItems().map((vItem) => ({
              track: tracks[vItem.index],
              idx: vItem.index,
              style: {
                position: "absolute" as const,
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${vItem.start}px)`,
                animationDelay: "0ms",
              },
            }))
          : tracks.map((track, idx) => ({
              track,
              idx,
              style: { animationDelay: `${Math.min(idx, 14) * 22}ms` },
            }))
        ).map(({ track, idx, style }) => {
          const isActive = currentTrackId === track.id;
          const isLiked = likedIds.has(track.id);
          const isFull = Boolean(track.isFullStream || track.source === "local");
          const menuOpen = menuIdx === idx;

          return (
            <div
              key={`${track.id}-${idx}`}
              onClick={() => onPlayTrack(track)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenuAt(idx, e.currentTarget);
              }}
              style={style}
              className={`track-row-enter group relative grid ${rowGridClass} items-center gap-3 px-3 sm:px-4 py-2.5 cursor-pointer transition-all duration-200 ${
                isActive
                  ? "bg-gradient-to-r from-accent/[0.14] via-accent/[0.05] to-transparent"
                  : "hover:bg-ink/[0.045]"
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-accent shadow-[0_0_10px_rgba(var(--tint-rgb),0.75)]"
                />
              )}
              {/* Номер / анимированный индикатор */}
              <div className="font-mono text-[11px] tabular-mono">
                {isActive ? (
                  isPlaying ? (
                    <span className="inline-flex h-4 w-4 items-end justify-between gap-[2px] group-hover:hidden">
                      <span className="w-[3px] bg-accent animate-[eqBounce_0.8s_ease-in-out_infinite] h-[60%]" />
                      <span className="w-[3px] bg-accent animate-[eqBounce_0.6s_ease-in-out_infinite_0.15s] h-full" />
                      <span className="w-[3px] bg-accent animate-[eqBounce_0.9s_ease-in-out_infinite_0.3s] h-[45%]" />
                    </span>
                  ) : (
                    <span className="inline-flex h-5 w-5 items-center justify-center text-accent">
                      <Play className="h-3.5 w-3.5 fill-current" />
                    </span>
                  )
                ) : (
                  <span className="text-ink-muted group-hover:hidden">
                    {formatTrackIndex(idx)}
                  </span>
                )}
                {(!isActive || isPlaying) && (
                  <span className="hidden group-hover:inline-flex h-5 w-5 items-center justify-center text-ink">
                    {isActive && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current text-accent" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                  </span>
                )}
              </div>

              {/* Обложка */}
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-md bg-bg hairline-box shadow-[0_4px_12px_-6px_rgba(0,0,0,0.8)]">
                {track.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={track.coverUrl}
                    alt={track.title}
                    className="h-full w-full object-cover transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-110"
                    loading="lazy"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-mono text-[9px] text-ink-muted">
                    LP
                  </div>
                )}
              </div>

              {/* Название / кликабельный артист */}
              <div className="min-w-0">
                <div
                  className={`truncate text-[14px] font-medium ${
                    isActive ? "text-accent" : "text-ink"
                  }`}
                >
                  {track.title}
                </div>
                <div className="truncate text-[12px] text-ink-muted">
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
              </div>

              {/* Кликабельный альбом */}
              {!compact && (
                <div className="hidden lg:block truncate text-[12px] text-ink-muted">
                  {track.albumId && onOpenAlbum ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenAlbum(track.albumId!);
                      }}
                      className="hover:text-ink hover:underline text-left truncate max-w-full"
                    >
                      {track.album || track.genre || "—"}
                    </button>
                  ) : (
                    track.album || track.genre || "—"
                  )}
                </div>
              )}

              {/* Формат */}
              {!compact && (
                <div className="hidden lg:block">
                  <span
                    className={`inline-block rounded-sm px-1.5 py-0.5 font-mono text-[9px] tracking-[0.06em] hairline-box ${
                      isFull ? "text-ink border-ink/20" : "text-ink-muted"
                    }`}
                  >
                    {track.source === "local" ? "LOCAL" : isFull ? "FULL" : "30S"}
                  </span>
                </div>
              )}

              {/* Время */}
              {!compact && (
                <div className="hidden lg:block text-right font-mono text-[11px] tabular-mono text-ink-muted">
                  {formatTime(track.duration)}
                </div>
              )}

              {/* Действия */}
              <div
                className="flex items-center justify-end gap-0.5"
                onClick={(e) => e.stopPropagation()}
              >
                {onMoveTrack && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveTrack(idx, -1)}
                      className="hidden sm:flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted/60 hover:text-ink disabled:opacity-20"
                      title="Выше"
                      aria-label="Переместить выше"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === tracks.length - 1}
                      onClick={() => onMoveTrack(idx, 1)}
                      className="hidden sm:flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted/60 hover:text-ink disabled:opacity-20"
                      title="Ниже"
                      aria-label="Переместить ниже"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </>
                )}

                {compact && (
                  <span className="font-mono text-[10.5px] tabular-mono text-ink-muted mr-1 hidden sm:inline">
                    {formatTime(track.duration)}
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  className={`flex h-7 w-7 items-center justify-center rounded-sm transition-colors hover:bg-ink/5 ${
                    isLiked ? "text-accent" : "text-ink-muted hover:text-ink"
                  }`}
                  title="Любимые"
                  aria-label="Любимые"
                >
                  <Heart className="h-3.5 w-3.5" fill={isLiked ? "currentColor" : "none"} />
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={(e) => {
                      if (menuIdx === idx) {
                        setMenuIdx(null);
                        setShowPlaylistsSub(false);
                      } else {
                        openMenuAt(idx, e.currentTarget);
                      }
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted hover:bg-ink/5 hover:text-ink"
                    title="Ещё"
                    aria-label="Действия"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>

                  {menuOpen && (
                    <div
                      className={`absolute right-0 z-40 w-[216px] rounded-md bg-surface-elevated hairline-box py-1 text-[12.5px] shadow-2xl ${
                        menuUpward ? "bottom-8" : "top-8"
                      }`}
                    >
                      {onPlayNextInQueue && (
                        <button
                          type="button"
                          onClick={() => {
                            onPlayNextInQueue(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <Play className="h-3.5 w-3.5 text-ink-muted" />
                          Включить следующим
                        </button>
                      )}
                      {onAddToQueue && (
                        <button
                          type="button"
                          onClick={() => {
                            onAddToQueue(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <ListEnd className="h-3.5 w-3.5 text-ink-muted" />
                          Добавить в очередь
                        </button>
                      )}
                      {playlists.length > 0 && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setShowPlaylistsSub((v) => !v)}
                            className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                          >
                            <ListPlus className="h-3.5 w-3.5 text-ink-muted" />
                            <span className="flex-1">В плейлист…</span>
                          </button>
                          {showPlaylistsSub && (
                            <div className="bg-bg/80 hairline-t hairline-b py-1">
                              {playlists.map((pl) => (
                                <button
                                  key={pl.id}
                                  type="button"
                                  onClick={() => {
                                    onAddToPlaylist(pl.id, track);
                                    setMenuIdx(null);
                                    setShowPlaylistsSub(false);
                                  }}
                                  className="block w-full px-6 py-1.5 text-left text-[12px] text-ink-muted hover:text-ink hover:bg-ink/[0.05] truncate"
                                >
                                  {pl.name}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {onStartRadio && track.artistId && (
                        <button
                          type="button"
                          onClick={() => {
                            onStartRadio(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <Radio className="h-3.5 w-3.5 text-accent" />
                          Радио по треку
                        </button>
                      )}
                      {onOpenArtist && track.artistId && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenArtist(track.artistId!);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <User className="h-3.5 w-3.5 text-ink-muted" />
                          Перейти к артисту
                        </button>
                      )}
                      {onOpenAlbum && track.albumId && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenAlbum(track.albumId!);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <Disc3 className="h-3.5 w-3.5 text-ink-muted" />
                          Перейти к альбому
                        </button>
                      )}
                      {onSaveOffline && track.source !== "local" && (
                        <button
                          type="button"
                          onClick={() => {
                            onSaveOffline(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <FolderDown className="h-3.5 w-3.5 text-ink-muted" />
                          Сохранить офлайн
                        </button>
                      )}
                      {onDownloadMp3 && track.source !== "local" && (
                        <button
                          type="button"
                          onClick={() => {
                            onDownloadMp3(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                        >
                          <Download className="h-3.5 w-3.5 text-accent" />
                          Скачать MP3
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(`${track.artist} — ${track.title}`);
                          onCopied?.(track);
                          setMenuIdx(null);
                        }}
                        className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-ink hover:bg-ink/[0.06]"
                      >
                        <Copy className="h-3.5 w-3.5 text-ink-muted" />
                        Копировать название
                      </button>
                      {onRemoveFromList && (
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveFromList(track);
                            setMenuIdx(null);
                          }}
                          className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-accent hover:bg-ink/[0.06] hairline-t mt-1 pt-2"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Убрать из списка
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}
