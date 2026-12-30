"use client";

import { Play, X, ArrowUp, ArrowDown, Trash2, SkipForward, Shuffle, Infinity as InfinityIcon, Loader2, ListPlus } from "lucide-react";
import type { Track } from "@/lib/types";
import { formatTime } from "@/lib/utils";

interface QueuePanelProps {
  queue: Track[];
  currentTrackId: string | null;
  isPlaying?: boolean;
  infiniteMode?: boolean;
  autoplayLoading?: boolean;
  onPlayTrack: (track: Track) => void;
  onSkipCurrent?: () => void;
  onShuffleQueue?: () => void;
  onRemoveTrack?: (trackId: string) => void;
  onMoveTrack?: (index: number, delta: -1 | 1) => void;
  onClearQueue?: () => void;
  onSaveAsPlaylist?: () => void;
  onOpenArtist?: (artistId: string) => void;
}

export function QueuePanel({
  queue,
  currentTrackId,
  isPlaying = false,
  infiniteMode = true,
  autoplayLoading = false,
  onPlayTrack,
  onSkipCurrent,
  onShuffleQueue,
  onRemoveTrack,
  onMoveTrack,
  onClearQueue,
  onSaveAsPlaylist,
  onOpenArtist,
}: QueuePanelProps) {
  if (queue.length === 0) {
    return (
      <div className="py-12 text-center text-[13px] text-ink-muted">
        Очередь пуста. Включи любой трек на главной или в поиске.
      </div>
    );
  }
  const totalSec = queue.reduce((sum, t) => sum + (Number.isFinite(t.duration) ? Math.max(0, t.duration) : 0), 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
          <span>{queue.length} в очереди{totalSec > 0 ? ` · ${formatTime(totalSec)}` : ""}</span>
          {infiniteMode && (
            <span
              className="inline-flex items-center gap-1 rounded-sm bg-accent/[0.1] px-1.5 py-px text-[9px] text-accent hairline-box border-accent/30"
              title="Очередь не зацикливается — похожие популярные треки подгружаются автоматически"
            >
              <InfinityIcon className="h-2.5 w-2.5" />
              Авто
            </span>
          )}
          {autoplayLoading && <Loader2 className="h-3 w-3 animate-spin text-accent" />}
        </div>

        <div className="flex items-center gap-1.5">
          {onShuffleQueue && queue.length >= 3 && (
            <button
              type="button"
              onClick={onShuffleQueue}
              className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted hairline-box hover:border-accent/50 hover:text-accent transition-colors"
              title="Перемешать следующие треки очереди"
            >
              <Shuffle className="h-3 w-3" />
              Микс
            </button>
          )}
          {onSaveAsPlaylist && queue.length > 0 && (
            <button
              type="button"
              onClick={onSaveAsPlaylist}
              className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted hairline-box hover:border-accent/50 hover:text-accent transition-colors"
              title="Сохранить текущую очередь как новый плейлист"
            >
              <ListPlus className="h-3 w-3" />
              В плейлист
            </button>
          )}
          {onSkipCurrent && (
            <button
              type="button"
              onClick={onSkipCurrent}
              className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-1 font-mono text-[10px] uppercase tracking-[0.06em] text-ink hairline-box hover:border-accent/50 hover:text-accent transition-colors"
              title="Пропустить текущий трек (Shift+→)"
            >
              <SkipForward className="h-3 w-3" />
              Скип
            </button>
          )}
          {onClearQueue && queue.length > 1 && (
            <button
              type="button"
              onClick={onClearQueue}
              className="inline-flex items-center gap-1 rounded-sm px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted hover:text-accent hover:bg-ink/5"
            >
              <Trash2 className="h-3 w-3" />
              Очистить
            </button>
          )}
        </div>
      </div>

      <div className="divide-y divide-[rgba(242,239,233,0.06)]">
        {queue.map((track, idx) => {
          const active = track.id === currentTrackId;
          return (
            <div
              key={`${track.id}-${idx}`}
              onClick={() => onPlayTrack(track)}
              className={`group flex items-center gap-2.5 px-2 py-2.5 cursor-pointer rounded-sm transition-colors ${
                active ? "bg-accent/[0.08]" : "hover:bg-ink/[0.03]"
              }`}
            >
              <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-sm bg-bg hairline-box flex items-center justify-center">
                {track.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover" />
                ) : (
                  <Play className="h-3 w-3 text-ink-muted" />
                )}
                {active && isPlaying && (
                  <div className="absolute inset-0 flex items-end justify-center gap-[2px] bg-black/55 p-2">
                    <span className="w-[3px] bg-accent animate-[eqBounce_0.8s_ease-in-out_infinite] h-[65%]" />
                    <span className="w-[3px] bg-accent animate-[eqBounce_0.6s_ease-in-out_infinite_0.15s] h-full" />
                    <span className="w-[3px] bg-accent animate-[eqBounce_0.9s_ease-in-out_infinite_0.3s] h-[45%]" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className={`truncate text-[13px] font-medium ${active ? "text-accent" : "text-ink"}`}>
                  {track.title}
                </div>
                <div className="truncate text-[11.5px] text-ink-muted">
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
                  ) : (
                    track.artist
                  )}
                </div>
              </div>

              <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                {active && onSkipCurrent && (
                  <button
                    type="button"
                    onClick={onSkipCurrent}
                    className="flex h-6 w-6 items-center justify-center rounded-sm text-accent hover:bg-accent/15"
                    title="Скипнуть этот трек"
                    aria-label="Скипнуть этот трек"
                  >
                    <SkipForward className="h-3 w-3" />
                  </button>
                )}
                {onMoveTrack && (
                  <>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveTrack(idx, -1)}
                      className="flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted/45 hover:text-ink disabled:opacity-15"
                      title="Выше"
                      aria-label="Выше"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queue.length - 1}
                      onClick={() => onMoveTrack(idx, 1)}
                      className="flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted/45 hover:text-ink disabled:opacity-15"
                      title="Ниже"
                      aria-label="Ниже"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </>
                )}
                <span className="font-mono text-[10px] tabular-mono text-ink-muted px-1">
                  {formatTime(track.duration)}
                </span>
                {onRemoveTrack && (
                  <button
                    type="button"
                    onClick={() => onRemoveTrack(track.id)}
                    className="flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted/60 hover:text-accent hover:bg-ink/5"
                    title="Убрать из очереди"
                    aria-label="Убрать из очереди"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {infiniteMode && (
        <div className="rounded-sm bg-bg/60 px-3 py-2 text-center font-mono text-[9.5px] text-ink-muted hairline-box">
          {autoplayLoading
            ? "Подбираем следующие треки под твой вкус…"
            : "∞ Бесконечный поток: новые треки добавятся автоматически"}
        </div>
      )}
    </div>
  );
}
