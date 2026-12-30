"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  AlignLeft,
  ListMusic,
  Shuffle,
  Repeat,
  Repeat1,
  Maximize2,
  Sliders,
} from "lucide-react";
import type { RepeatMode, StreamResolution, Track } from "@/lib/types";
import { formatTime } from "@/lib/utils";
import { Visualizer } from "./Visualizer";

interface PlayerBarProps {
  track: Track | null;
  streamKind: StreamResolution["kind"] | null;
  isPreview: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  sleepRemainingSec: number | null;
  vibeLabel?: string | null;
  isLiked: boolean;
  lyricsOpen: boolean;
  queueOpen: boolean;
  error: string | null;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  isRealSpectrum: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onToggleLyrics: () => void;
  onToggleQueue: () => void;
  onExpandNowPlaying: () => void;
  onOpenArtist?: (artistId: string) => void;
  onSearchArtist?: (artistName: string) => void;
}

const SOURCE_LABELS: Record<StreamResolution["kind"], string> = {
  "yt-dlp": "FULL · YT",
  hitmo: "FULL MP3",
  muzofond: "FULL MP3",
  archive: "FULL",
  audius: "FULL",
  jamendo: "FULL",
  "itunes-preview": "30S PREVIEW",
  "deezer-preview": "30S PREVIEW",
  local: "LOCAL",
};

const SOURCE_TITLES: Record<StreamResolution["kind"], string> = {
  "yt-dlp": "Полный трек через YouTube Music (yt-dlp)",
  hitmo: "Полный студийный MP3 с поддержкой EQ и перемотки Range 206",
  muzofond: "Полный студийный MP3 (Muzofond) с поддержкой EQ, изолятора голоса и Range 206",
  archive: "Полный трек из открытого каталога Archive.org",
  audius: "Полный трек из Audius",
  jamendo: "Полный трек по лицензии Jamendo CC",
  "itunes-preview": "30-секундное превью iTunes (полный поток не найден)",
  "deezer-preview": "30-секундное превью Deezer (полный поток не найден)",
  local: "Локальный файл из IndexedDB (100% офлайн)",
};

export function PlayerBar({
  track,
  streamKind,
  isPreview,
  isPlaying,
  isLoading,
  currentTime,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  sleepRemainingSec,
  vibeLabel = null,
  isLiked,
  lyricsOpen,
  queueOpen,
  error,
  analyserRef,
  isRealSpectrum,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onToggleLyrics,
  onToggleQueue,
  onExpandNowPlaying,
  onOpenArtist,
  onSearchArtist,
}: PlayerBarProps) {
  const [likeBurstKey, setLikeBurstKey] = useState(0);
  const [showRemaining, setShowRemaining] = useState(false);
  const [hoverSeek, setHoverSeek] = useState<{ pct: number; sec: number } | null>(null);
  const safeDuration = duration > 0 ? duration : track?.duration || 0;
  const progressPct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const volDisplay = muted ? 0 : volume;
  const remainingSec = Math.max(0, safeDuration - currentTime);

  const handleTopBarSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!track || safeDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(ratio * safeDuration);
  };

  const handleTopBarMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!track || safeDuration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverSeek({ pct: ratio * 100, sec: ratio * safeDuration });
  };

  const handleVolumeWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.04 : -0.04;
    onVolumeChange(Math.max(0, Math.min(1, Number((volume + step).toFixed(2)))));
  };

  return (
    <footer className="fixed bottom-0 left-0 right-0 z-30 h-[80px] bg-[#161614]/92 backdrop-blur-xl hairline-t select-none shadow-[0_-12px_36px_-18px_rgba(0,0,0,0.85)]">
      {/* Живая цветная дымка из обложки прямо внутри полосы плеера */}
      {track?.coverUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden"
        >
          <motion.div
            key={track.coverUrl}
            initial={{ opacity: 0 }}
            animate={{ opacity: isPlaying ? 0.18 : 0.08 }}
            transition={{ duration: 0.7 }}
            className="absolute -inset-x-8 -inset-y-12 blur-3xl scale-110"
            style={{
              backgroundImage: `url(${track.coverUrl})`,
              backgroundSize: "cover",
              backgroundPosition: "center",
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#161614]/75 via-[#161614]/88 to-[#161614]/82" />
        </div>
      )}

      {/* Кликабельная полоса прогресса сверху с hover-предпросмотром времени и бегунком */}
      <div
        onClick={handleTopBarSeek}
        onMouseMove={handleTopBarMove}
        onMouseLeave={() => setHoverSeek(null)}
        className="group absolute -top-[5px] left-0 right-0 z-10 h-[10px] cursor-pointer flex items-center"
        title="Перемотка"
      >
        {hoverSeek && (
          <div
            className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-sm bg-surface-elevated px-1.5 py-0.5 font-mono text-[10px] tabular-mono text-ink hairline-box shadow-[0_6px_16px_rgba(0,0,0,0.65)]"
            style={{ left: `clamp(24px, ${hoverSeek.pct}%, calc(100% - 24px))` }}
          >
            {formatTime(hoverSeek.sec)}
          </div>
        )}
        <div className="relative h-[2px] w-full bg-ink/[0.06] group-hover:h-[4px] transition-all">
          <div
            className={`relative h-full bg-accent transition-[width] duration-150 ease-linear ${
              isPlaying ? "shadow-[0_0_12px_rgba(var(--tint-rgb),0.75)]" : ""
            }`}
            style={{ width: `${progressPct}%` }}
          >
            {track && (
              <span className="absolute right-0 top-1/2 h-2.5 w-2.5 -translate-y-1/2 translate-x-1/2 rounded-full bg-ink opacity-0 scale-50 shadow-[0_0_10px_rgba(var(--tint-rgb),0.9)] transition-all group-hover:opacity-100 group-hover:scale-100" />
            )}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex h-full items-center justify-between gap-3 px-4 sm:px-5">
        {/* Левый блок */}
        <div className="flex min-w-0 flex-1 items-center gap-3 md:max-w-[340px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.button
              key={track?.id || "empty-cover"}
              type="button"
              disabled={!track}
              onClick={onExpandNowPlaying}
              initial={{ opacity: 0.4, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0.4, scale: 0.92 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className={`group relative h-12 w-12 shrink-0 overflow-hidden rounded-md bg-bg hairline-box disabled:cursor-default transition-shadow duration-500 ${
                isPlaying ? "border-accent/55 shadow-[0_0_18px_-4px_rgba(var(--tint-rgb),0.55)]" : ""
              }`}
              title="Развернуть плеер (F)"
              aria-label="Развернуть плеер"
            >
              {track?.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <span className={`h-2 w-2 rounded-full bg-accent/70 ${isLoading ? "pulse-dot" : ""}`} />
                </div>
              )}
              {track && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Maximize2 className="h-4 w-4 text-ink" />
                </span>
              )}
            </motion.button>
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={track?.id || "empty-meta"}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="min-w-0 flex-1"
            >
            {track ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={onExpandNowPlaying}
                    className="truncate text-[13.5px] font-medium text-ink hover:underline text-left"
                  >
                    {track.title}
                  </button>
                  {streamKind && (
                    <span
                      title={SOURCE_TITLES[streamKind]}
                      className={`hidden sm:inline-block shrink-0 rounded-sm px-1.5 py-px font-mono text-[9px] tracking-[0.06em] hairline-box ${
                        isPreview ? "text-accent border-accent/40" : "text-ink-muted"
                      }`}
                    >
                      {SOURCE_LABELS[streamKind]}
                    </span>
                  )}
                </div>
                <div className="truncate text-[12px] text-ink-muted">
                  {error ? (
                    <span className="text-accent">{error}</span>
                  ) : track.artistId && onOpenArtist ? (
                    <button
                      type="button"
                      onClick={() => onOpenArtist(track.artistId!)}
                      className="hover:text-ink hover:underline truncate max-w-full text-left"
                    >
                      {track.artist}
                    </button>
                  ) : onSearchArtist && track.source !== "local" ? (
                    <button
                      type="button"
                      onClick={() => onSearchArtist(track.artist.split(",")[0].trim())}
                      className="hover:text-ink hover:underline truncate max-w-full text-left"
                    >
                      {track.artist}
                    </button>
                  ) : (
                    track.artist
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="text-[13px] font-medium text-ink-muted">Ничего не играет</div>
                <div className="text-[11px] text-ink-muted/60">Выбери трек из ленты</div>
              </>
            )}
            </motion.div>
          </AnimatePresence>

          {track && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.72 }}
              whileHover={{ scale: 1.1 }}
              onClick={() => {
                if (!isLiked) setLikeBurstKey((k) => k + 1);
                onToggleLike();
              }}
              className={`relative hidden sm:flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-ink/5 ${
                isLiked ? "text-accent" : "text-ink-muted hover:text-ink"
              }`}
              title="Любимые (L)"
              aria-label="Любимые"
            >
              {likeBurstKey > 0 && (
                <span
                  key={likeBurstKey}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-accent heart-burst"
                />
              )}
              <Heart className="h-4 w-4" fill={isLiked ? "currentColor" : "none"} />
            </motion.button>
          )}
        </div>

        {/* Центр: транспорт */}
        <div className="flex flex-col items-center justify-center gap-1.5 sm:flex-1 sm:max-w-[520px]">
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-sm transition-colors ${
                shuffle ? "text-accent" : "text-ink-muted hover:text-ink"
              }`}
              title="Перемешать (S)"
              aria-label="Перемешать"
            >
              <Shuffle className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!track}
              className="flex h-8 w-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:text-ink disabled:opacity-30"
              title="Назад (Shift+←)"
              aria-label="Предыдущий трек"
            >
              <SkipBack className="h-4 w-4 fill-current" />
            </button>

            <motion.button
              type="button"
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.88 }}
              onClick={onTogglePlay}
              disabled={!track}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition-all disabled:opacity-30 ${
                isPlaying
                  ? "bg-accent text-ink shadow-[0_0_22px_-4px_rgba(var(--tint-rgb),0.75)] hover:brightness-110"
                  : "bg-ink text-bg hover:bg-accent hover:text-ink"
              }`}
              title="Play / Pause (Space)"
              aria-label={isPlaying ? "Пауза" : "Воспроизвести"}
            >
              {isLoading ? (
                <span
                  className={`h-3.5 w-3.5 rounded-full border-2 animate-spin ${
                    isPlaying ? "border-ink/30 border-t-ink" : "border-bg/30 border-t-bg"
                  }`}
                />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current translate-x-[1px]" />
              )}
            </motion.button>

            <button
              type="button"
              onClick={onNext}
              disabled={!track}
              className="flex h-8 w-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:text-ink disabled:opacity-30"
              title="Скипнуть трек (Shift+→)"
              aria-label="Скипнуть трек"
            >
              <SkipForward className="h-4 w-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-sm transition-colors ${
                repeat !== "off" ? "text-accent" : "text-ink-muted hover:text-ink"
              }`}
              title={`Повтор: ${repeat === "off" ? "выкл (∞ авто)" : repeat === "all" ? "очередь" : "трек"}`}
              aria-label="Повтор"
            >
              {repeat === "one" ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="hidden sm:flex w-full items-center gap-2.5">
            <span className="w-9 text-right font-mono text-[10px] tabular-mono text-ink-muted">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={safeDuration || 1}
              step={0.1}
              value={Math.min(currentTime, safeDuration || 1)}
              disabled={!track || safeDuration <= 0}
              onChange={(e) => onSeek(Number(e.target.value))}
              style={{
                ["--fill" as string]: `${progressPct}%`,
                ["--thumb-color" as string]: "var(--accent)",
              }}
              className="braun-mini"
              aria-label="Позиция"
            />
            <button
              type="button"
              onClick={() => setShowRemaining((v) => !v)}
              className="w-10 text-left font-mono text-[10px] tabular-mono text-ink-muted hover:text-ink transition-colors"
              title="Нажми, чтобы переключить оставшееся / общее время"
            >
              {showRemaining && safeDuration > 0 ? `-${formatTime(remainingSec)}` : formatTime(safeDuration)}
            </button>
          </div>
        </div>

        {/* Правый блок */}
        <div className="hidden md:flex flex-1 max-w-[360px] items-center justify-end gap-2">
          {sleepRemainingSec !== null && (
            <span className="font-mono text-[10px] text-accent tabular-mono mr-1">
              {formatTime(sleepRemainingSec)}
            </span>
          )}

          <Visualizer
            analyserRef={analyserRef}
            isPlaying={isPlaying}
            isRealSpectrum={isRealSpectrum}
            energy={track?.energy}
            bpm={track?.bpm}
          />

          {vibeLabel && (
            <button
              type="button"
              onClick={onExpandNowPlaying}
              className="hidden sm:inline-flex items-center rounded-sm bg-accent/15 border border-accent/40 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.06em] text-accent"
              title="Активный режим воспроизведения — открыть настройки"
            >
              {vibeLabel}
            </button>
          )}

          <button
            type="button"
            disabled={!track}
            onClick={onExpandNowPlaying}
            className="flex h-8 w-8 items-center justify-center rounded-sm bg-bg text-ink-muted hairline-box hover:text-ink disabled:opacity-30"
            title="Эквалайзер / полный плеер (F)"
            aria-label="Эквалайзер и полный плеер"
          >
            <Sliders className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleLyrics}
            className={`flex h-8 w-8 items-center justify-center rounded-sm hairline-box transition-colors ${
              lyricsOpen
                ? "bg-accent/15 border-accent/60 text-accent"
                : "bg-bg text-ink-muted hover:text-ink"
            }`}
            title="Текст трека (Y)"
            aria-label="Текст трека"
          >
            <AlignLeft className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleQueue}
            className={`flex h-8 w-8 items-center justify-center rounded-sm hairline-box transition-colors ${
              queueOpen
                ? "bg-accent/15 border-accent/60 text-accent"
                : "bg-bg text-ink-muted hover:text-ink"
            }`}
            title="Очередь"
            aria-label="Очередь"
          >
            <ListMusic className="h-3.5 w-3.5" />
          </button>

          <div
            className="flex w-[104px] items-center gap-1.5 ml-1"
            onWheel={handleVolumeWheel}
            title="Громкость (колесо мыши ±4%)"
          >
            <button
              type="button"
              onClick={onToggleMute}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:text-ink"
              title="Звук (M)"
              aria-label="Звук"
            >
              {muted || volume <= 0.01 ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volDisplay}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              style={{
                ["--fill" as string]: `${Math.round(volDisplay * 100)}%`,
                ["--thumb-color" as string]: "#F2EFE9",
              }}
              className="braun-mini"
              aria-label="Громкость"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
