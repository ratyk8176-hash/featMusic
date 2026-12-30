"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Download,
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Timer,
  Radio,
} from "lucide-react";
import type {
  AudioFxSettings,
  EqSettings,
  RepeatMode,
  StreamResolution,
  Track,
  VibeMode,
} from "@/lib/types";
import type { SleepMode } from "@/hooks/useAudioEngine";
import { formatTime } from "@/lib/utils";
import { LyricsPanel } from "./LyricsPanel";
import { EqualizerPanel } from "./EqualizerPanel";
import { QueuePanel } from "./QueuePanel";

interface NowPlayingOverlayProps {
  open: boolean;
  track: Track | null;
  queue: Track[];
  streamKind: StreamResolution["kind"] | null;
  isPreview: boolean;
  isRealSpectrum: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  getCurrentTime?: () => number;
  duration: number;
  volume?: number;
  muted?: boolean;
  autoplayLoading?: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeat: RepeatMode;
  isLiked: boolean;
  eq: EqSettings;
  audioFx: AudioFxSettings;
  isRampingFx?: boolean;
  fxTransitionMs?: number;
  liveAccentHex?: string;
  accentLocked?: boolean;
  coverThemeEnabled?: boolean;
  onFxTransitionChange?: (ms: number) => void;
  onToggleLockAccent?: () => void;
  loopA: number | null;
  loopB: number | null;
  sleepMode: SleepMode;
  sleepRemainingSec: number | null;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onEqChange: (next: EqSettings) => void;
  onAudioFxChange: (next: AudioFxSettings) => void;
  onApplyVibeMode: (mode: VibeMode) => void;
  onSetLoopA: () => void;
  onSetLoopB: () => void;
  onClearLoop: () => void;
  onSleepChange: (mode: SleepMode) => void;
  onSaveOffline: (track: Track) => void;
  onPlayQueueTrack: (track: Track) => void;
  onRemoveQueueTrack?: (trackId: string) => void;
  onMoveQueueTrack?: (index: number, delta: -1 | 1) => void;
  onShuffleQueue?: () => void;
  onClearQueue?: () => void;
  onSaveQueueAsPlaylist?: () => void;
  onOpenArtist?: (artistId: string) => void;
  onOpenAlbum?: (albumId: string) => void;
  onStartRadio?: (track: Track) => void;
}

type SideTab = "lyrics" | "eq" | "queue";

const SPEEDS = [0.75, 1, 1.25, 1.5];
const SLEEP_OPTIONS: Array<{ id: SleepMode; label: string }> = [
  { id: "off", label: "Выкл" },
  { id: "15", label: "15м" },
  { id: "30", label: "30м" },
  { id: "45", label: "45м" },
  { id: "60", label: "60м" },
  { id: "track-end", label: "Конец трека" },
];

const SOURCE_LABELS: Record<StreamResolution["kind"], string> = {
  "yt-dlp": "FULL · YouTube Music",
  hitmo: "FULL · MP3 (320/128 kbps)",
  muzofond: "FULL · MP3 (320 kbps)",
  archive: "FULL · Archive.org MP3",
  audius: "FULL · Audius",
  jamendo: "FULL · Jamendo CC",
  "itunes-preview": "30S PREVIEW · iTunes",
  "deezer-preview": "30S PREVIEW · Deezer",
  local: "LOCAL · IndexedDB",
};

export function NowPlayingOverlay({
  open,
  track,
  queue,
  streamKind,
  isPreview,
  isRealSpectrum,
  isPlaying,
  isLoading,
  currentTime,
  getCurrentTime,
  duration,
  volume = 0.82,
  muted = false,
  autoplayLoading = false,
  playbackRate,
  shuffle,
  repeat,
  isLiked,
  eq,
  audioFx,
  isRampingFx = false,
  fxTransitionMs = 780,
  liveAccentHex = "#FF5A1F",
  accentLocked = false,
  coverThemeEnabled = true,
  onFxTransitionChange,
  onToggleLockAccent,
  loopA,
  loopB,
  sleepMode,
  sleepRemainingSec,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onPlaybackRateChange,
  onEqChange,
  onAudioFxChange,
  onApplyVibeMode,
  onSetLoopA,
  onSetLoopB,
  onClearLoop,
  onSleepChange,
  onSaveOffline,
  onPlayQueueTrack,
  onRemoveQueueTrack,
  onMoveQueueTrack,
  onShuffleQueue,
  onClearQueue,
  onSaveQueueAsPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onStartRadio,
}: NowPlayingOverlayProps) {
  const [tab, setTab] = useState<SideTab>("lyrics");
  const [showRemaining, setShowRemaining] = useState(false);
  const [coverBurstKey, setCoverBurstKey] = useState(0);
  const safeDuration = duration > 0 ? duration : track?.duration || 0;
  const pct = safeDuration > 0 ? Math.min(100, (currentTime / safeDuration) * 100) : 0;
  const remainingSec = Math.max(0, safeDuration - currentTime);
  const hasFxActive =
    audioFx.mode !== "normal" ||
    Math.abs(playbackRate - 1) > 0.01 ||
    audioFx.reverb > 0.01 ||
    loopA !== null ||
    loopB !== null;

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
      {open && track && (
        <motion.div
          initial={{ y: "100%", opacity: 0.6 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "100%", opacity: 0.6 }}
          transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-50 flex flex-col bg-[#121210] overflow-hidden"
        >
          {/* Лёгкий тёплый атмосферный фон из обложки (1 слой вместо 2× blur-3xl — экономит GPU RAM) */}
          {track.coverUrl && (
            <div
              key={track.coverUrl}
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 blur-xl transition-opacity duration-700"
              style={{
                backgroundImage: `url(${track.coverUrl})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                opacity: isPlaying ? 0.2 : 0.12,
                transform: "translateZ(0)",
              }}
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#121210]/65 via-[#121210]/85 to-[#121210]/97" />

          {/* Верхняя полоса */}
          <header className="relative z-10 flex h-[60px] items-center justify-between gap-2 px-4 sm:px-8 hairline-b shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-sm px-2 py-1.5 text-[13px] text-ink-muted hover:text-ink hover:bg-ink/5"
            >
              <ChevronDown className="h-4 w-4" />
              <span className="hidden sm:inline">Свернуть</span>
            </button>

            <div className="min-w-0 truncate font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted text-center">
              {streamKind ? SOURCE_LABELS[streamKind] : "NOW PLAYING"}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {coverThemeEnabled && onToggleLockAccent && (
                <button
                  type="button"
                  onClick={onToggleLockAccent}
                  className={`inline-flex items-center gap-1.5 rounded-sm bg-surface px-2.5 py-1.5 font-mono text-[10px] hairline-box hover:border-hairline-strong ${
                    accentLocked ? "border-accent/60 text-accent" : "text-ink-muted"
                  }`}
                  title={accentLocked ? "Цвет закреплён (нажми для снятия)" : "Закрепить цвет из обложки"}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full ring-1 ring-white/20"
                    style={{ backgroundColor: liveAccentHex }}
                  />
                  <span className="hidden sm:inline">{accentLocked ? "LOCK " : ""}{liveAccentHex}</span>
                </button>
              )}
              {track.source !== "local" && (
                <button
                  type="button"
                  onClick={() => onSaveOffline(track)}
                  className="inline-flex items-center gap-1.5 rounded-sm bg-surface px-3 py-1.5 text-[12px] text-ink hairline-box hover:border-hairline-strong"
                  title="Сохранить MP3 в локальную медиатеку (офлайн)"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Офлайн</span>
                </button>
              )}
              {track.artistId && onStartRadio && (
                <button
                  type="button"
                  onClick={() => {
                    onStartRadio(track);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-sm bg-surface px-3 py-1.5 text-[12px] text-ink hairline-box hover:border-hairline-strong"
                >
                  <Radio className="h-3.5 w-3.5 text-accent" />
                  <span className="hidden sm:inline">Радио</span>
                </button>
              )}
            </div>
          </header>

          {/* Тело: слева обложка и управление, справа текст / EQ / очередь */}
          <div className="relative z-10 flex-1 overflow-y-auto px-5 sm:px-10 py-6">
            <div className="mx-auto grid max-w-6xl grid-cols-1 lg:grid-cols-[400px_1fr] gap-8 lg:gap-12 items-start">
              {/* Левая колонка: обложка + выезжающий вращающийся винил */}
              <div className="space-y-5 lg:sticky lg:top-0">
                <div className="relative mx-auto max-w-[330px] lg:max-w-[370px] pr-8 lg:pr-12">
                  {/* Выезжающая виниловая пластинка позади конверта */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute top-[6%] bottom-[6%] right-0 aspect-square rounded-full transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      isPlaying ? "translate-x-[6%]" : "-translate-x-[18%] opacity-75"
                    }`}
                  >
                    <div
                      className={`h-full w-full rounded-full vinyl-disc ${
                        isPlaying ? "vinyl-spin" : "vinyl-spin-paused"
                      }`}
                    />
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={track.id}
                      initial={{ opacity: 0.35, scale: 0.94, rotate: -1.5 }}
                      animate={{ opacity: 1, scale: isPlaying ? 1 : 0.96, rotate: 0 }}
                      exit={{ opacity: 0.25, scale: 0.94, rotate: 1.5 }}
                      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                      onDoubleClick={() => {
                        setCoverBurstKey((k) => k + 1);
                        onToggleLike();
                      }}
                      title="Двойной клик — добавить / убрать лайк"
                      className="relative z-10 aspect-square overflow-hidden rounded-lg bg-surface hairline-box shadow-[0_28px_64px_-18px_rgba(0,0,0,0.9)] cursor-pointer select-none"
                    >
                      {coverBurstKey > 0 && (
                        <motion.div
                          key={coverBurstKey}
                          initial={{ opacity: 0.95, scale: 0.45 }}
                          animate={{ opacity: 0, scale: 1.45 }}
                          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
                        >
                          <Heart className="h-20 w-20 text-accent drop-shadow-[0_4px_18px_rgba(0,0,0,0.65)]" fill="currentColor" />
                        </motion.div>
                      )}
                      {track.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={track.coverUrl}
                          alt={track.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center font-mono text-ink-muted">
                          LP
                        </div>
                      )}
                      {/* Мягкий диагональный блик на конверте */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/[0.08] via-transparent to-black/25"
                      />
                    </motion.div>
                  </AnimatePresence>
                </div>

                <div className="flex items-start justify-between gap-3">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={track.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="min-w-0"
                    >
                      <h2 className="text-[22px] sm:text-[26px] font-semibold leading-tight tracking-[-0.025em] text-ink truncate">
                        {track.title}
                      </h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px] text-ink-muted">
                      {track.artistId && onOpenArtist ? (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenArtist(track.artistId!);
                            onClose();
                          }}
                          className="hover:text-ink hover:underline"
                        >
                          {track.artist}
                        </button>
                      ) : (
                        <span>{track.artist}</span>
                      )}
                      {track.album && (
                        <>
                          <span>·</span>
                          {track.albumId && onOpenAlbum ? (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenAlbum(track.albumId!);
                                onClose();
                              }}
                              className="hover:text-ink hover:underline truncate max-w-[180px]"
                            >
                              {track.album}
                            </button>
                          ) : (
                            <span className="truncate max-w-[180px]">{track.album}</span>
                          )}
                        </>
                      )}
                    </div>
                    </motion.div>
                  </AnimatePresence>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.72 }}
                    whileHover={{ scale: 1.12 }}
                    onClick={onToggleLike}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-ink/5 ${
                      isLiked ? "text-accent" : "text-ink-muted hover:text-ink"
                    }`}
                    aria-label="Лайк"
                  >
                    <Heart className="h-5 w-5" fill={isLiked ? "currentColor" : "none"} />
                  </motion.button>
                </div>

                {/* Прогресс */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={0}
                    max={safeDuration || 1}
                    step={0.1}
                    value={Math.min(currentTime, safeDuration || 1)}
                    onChange={(e) => onSeek(Number(e.target.value))}
                    style={{
                      ["--fill" as string]: `${pct}%`,
                      ["--thumb-color" as string]: "var(--accent)",
                    }}
                    className="braun-mini"
                  />
                  <div className="flex justify-between font-mono text-[11px] tabular-mono text-ink-muted">
                    <span>{formatTime(currentTime)}</span>
                    {isPreview && <span className="text-accent">30s preview</span>}
                    <button
                      type="button"
                      onClick={() => setShowRemaining((v) => !v)}
                      className="hover:text-ink transition-colors"
                      title="Нажми для переключения оставшегося времени"
                    >
                      {showRemaining && safeDuration > 0 ? `-${formatTime(remainingSec)}` : formatTime(safeDuration)}
                    </button>
                  </div>
                </div>

                {/* Транспорт */}
                <div className="flex items-center justify-center gap-5">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    className={`p-1.5 ${shuffle ? "text-accent" : "text-ink-muted hover:text-ink"}`}
                    aria-label="Перемешать"
                  >
                    <Shuffle className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    className="p-2 text-ink-muted hover:text-ink"
                    aria-label="Назад"
                  >
                    <SkipBack className="h-5 w-5 fill-current" />
                  </button>
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.09 }}
                    whileTap={{ scale: 0.9 }}
                    onClick={onTogglePlay}
                    className={`flex h-12 w-12 items-center justify-center rounded-full bg-accent text-ink hover:opacity-95 ${
                      isPlaying ? "shadow-[0_0_28px_-2px_rgba(var(--tint-rgb),0.8)]" : ""
                    }`}
                    aria-label={isPlaying ? "Пауза" : "Играть"}
                  >
                    {isLoading ? (
                      <span className="h-4 w-4 rounded-full border-2 border-ink/30 border-t-ink animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="h-5 w-5 fill-current" />
                    ) : (
                      <Play className="h-5 w-5 fill-current translate-x-[1px]" />
                    )}
                  </motion.button>
                  <button
                    type="button"
                    onClick={onNext}
                    className="p-2 text-ink-muted hover:text-ink"
                    aria-label="Вперёд"
                  >
                    <SkipForward className="h-5 w-5 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    className={`p-1.5 ${repeat !== "off" ? "text-accent" : "text-ink-muted hover:text-ink"}`}
                    aria-label="Повтор"
                  >
                    {repeat === "one" ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
                  </button>
                </div>

                {/* Версия трека (Оригинал / Sped Up / Slowed + Reverb / Nightcore) + A-B Loop + Сон */}
                <div className="space-y-3 rounded-md bg-surface/75 p-3.5 hairline-box">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                        <span>Версия трека</span>
                        {isRampingFx && (
                          <span className="rounded-sm bg-accent/15 px-1 py-px text-[8.5px] text-accent">
                            ПЛАВНО…
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {hasFxActive && (
                          <button
                            type="button"
                            onClick={() => {
                              onApplyVibeMode("normal");
                              onAudioFxChange({ ...audioFx, mode: "normal", reverb: 0 });
                              onClearLoop();
                            }}
                            className="rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] bg-bg text-ink-muted hairline-box hover:text-accent hover:border-accent/45"
                            title="Плавно вернуть обычную скорость, убрать reverb и петлю"
                          >
                            Сброс FX
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onAudioFxChange({ ...audioFx, pitchLinked: !audioFx.pitchLinked })}
                          className={`rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] hairline-box ${
                            audioFx.pitchLinked
                              ? "border-accent/45 bg-accent/15 text-accent"
                              : "bg-bg text-ink-muted"
                          }`}
                          title="Связка высоты тона со скоростью (как на виниле / TikTok Sped Up и Slowed)"
                        >
                          {audioFx.pitchLinked ? "Тон связан" : "Тон сохранён"}
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: "normal", label: "Обычная" },
                          { id: "sped-up", label: "Sped Up" },
                          { id: "slowed", label: "Slowed+" },
                          { id: "nightcore", label: "Nightcore" },
                        ] as const
                      ).map((vm) => (
                        <button
                          key={vm.id}
                          type="button"
                          onClick={() => onApplyVibeMode(vm.id)}
                          className={`rounded-sm px-1.5 py-1 font-mono text-[9.5px] hairline-box transition-colors ${
                            audioFx.mode === vm.id
                              ? "bg-accent text-ink border-accent font-semibold"
                              : "bg-bg text-ink-muted hover:text-ink"
                          }`}
                        >
                          {vm.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted">
                      Скорость
                    </span>
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.02}
                      value={playbackRate}
                      onChange={(e) => onPlaybackRateChange(Number(e.target.value))}
                      className="braun-mini flex-1"
                      style={{ ["--fill" as string]: `${Math.round(((playbackRate - 0.6) / 1.0) * 100)}%` }}
                    />
                    <span className="w-10 shrink-0 text-right font-mono text-[10px] text-ink">
                      {playbackRate.toFixed(2)}x
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted">
                      Reverb
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={audioFx.reverb}
                      onChange={(e) => onAudioFxChange({ ...audioFx, reverb: Number(e.target.value) })}
                      className="braun-mini flex-1"
                      style={{ ["--fill" as string]: `${Math.round(audioFx.reverb * 100)}%` }}
                    />
                    <span className="w-10 shrink-0 text-right font-mono text-[10px] text-ink">
                      {Math.round(audioFx.reverb * 100)}%
                    </span>
                  </div>

                  {onFxTransitionChange && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-hairline">
                      <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted">
                        Плавный переход
                      </span>
                      <div className="flex items-center gap-1">
                        {[
                          { ms: 0, lbl: "0с" },
                          { ms: 500, lbl: "0.5с" },
                          { ms: 780, lbl: "0.8с" },
                          { ms: 1200, lbl: "1.2с" },
                        ].map((opt) => (
                          <button
                            key={opt.ms}
                            type="button"
                            onClick={() => onFxTransitionChange(opt.ms)}
                            className={`rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] hairline-box ${
                              fxTransitionMs === opt.ms
                                ? "bg-accent text-[#121210] border-accent font-semibold"
                                : "bg-bg text-ink-muted hover:text-ink"
                            }`}
                          >
                            {opt.lbl}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-hairline">
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                      A–B Петля
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={onSetLoopA}
                        className={`rounded-sm px-2 py-0.5 font-mono text-[10px] hairline-box ${
                          loopA !== null ? "bg-accent/15 border-accent/50 text-accent" : "bg-bg text-ink-muted hover:text-ink"
                        }`}
                      >
                        A{loopA !== null ? ` ${formatTime(loopA)}` : ""}
                      </button>
                      <button
                        type="button"
                        onClick={onSetLoopB}
                        className={`rounded-sm px-2 py-0.5 font-mono text-[10px] hairline-box ${
                          loopB !== null ? "bg-accent/15 border-accent/50 text-accent" : "bg-bg text-ink-muted hover:text-ink"
                        }`}
                      >
                        B{loopB !== null ? ` ${formatTime(loopB)}` : ""}
                      </button>
                      {(loopA !== null || loopB !== null) && (
                        <button
                          type="button"
                          onClick={onClearLoop}
                          className="rounded-sm px-1.5 py-0.5 font-mono text-[10px] bg-bg text-ink-muted hairline-box hover:text-ink"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-hairline">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
                      <Timer className="h-3 w-3" />
                      Сон {sleepRemainingSec !== null ? `(${formatTime(sleepRemainingSec)})` : ""}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {SLEEP_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onSleepChange(opt.id)}
                          className={`rounded-sm px-2 py-0.5 font-mono text-[10px] hairline-box ${
                            sleepMode === opt.id
                              ? "bg-accent text-ink border-accent"
                              : "bg-bg text-ink-muted hover:text-ink"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Правая колонка: вкладки Текст / Эквалайзер / Очередь с liquid-индикатором */}
              <div className="space-y-4">
                <div className="inline-flex rounded-sm bg-surface/85 p-0.5 hairline-box backdrop-blur-sm">
                  {(
                    [
                      { id: "lyrics", label: "Текст" },
                      { id: "eq", label: "Эквалайзер" },
                      { id: "queue", label: `Очередь (${queue.length})` },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`relative rounded-sm px-4 py-1.5 text-[12.5px] font-medium transition-colors ${
                        tab === item.id ? "text-ink" : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {tab === item.id && (
                        <motion.span
                          layoutId="nowPlayingTabPill"
                          transition={{ type: "spring", stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-sm bg-surface-elevated hairline-box"
                        />
                      )}
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  ))}
                </div>

                <div className="rounded-md bg-surface/60 backdrop-blur-sm p-5 pb-8 hairline-box min-h-[420px] lg:max-h-[calc(100vh-190px)] overflow-y-auto overflow-x-hidden">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={tab}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    >
                      {tab === "lyrics" && (
                        <LyricsPanel
                          track={track}
                          currentTime={currentTime}
                          isPlaying={isPlaying}
                          getCurrentTime={getCurrentTime}
                          onSeek={onSeek}
                          layoutScope="overlay-lyrics"
                        />
                      )}
                      {tab === "eq" && (
                        <EqualizerPanel
                          eq={eq}
                          isActive={isRealSpectrum}
                          volume={volume}
                          muted={muted}
                          onChange={onEqChange}
                        />
                      )}
                      {tab === "queue" && (
                        <QueuePanel
                          queue={queue}
                          currentTrackId={track.id}
                          isPlaying={isPlaying}
                          infiniteMode={repeat === "off"}
                          autoplayLoading={autoplayLoading}
                          onPlayTrack={onPlayQueueTrack}
                          onSkipCurrent={onNext}
                          onRemoveTrack={onRemoveQueueTrack}
                          onMoveTrack={onMoveQueueTrack}
                          onShuffleQueue={onShuffleQueue}
                          onClearQueue={onClearQueue}
                          onSaveAsPlaylist={onSaveQueueAsPlaylist}
                          onOpenArtist={
                            onOpenArtist
                              ? (aid) => {
                                  onOpenArtist(aid);
                                  onClose();
                                }
                              : undefined
                          }
                        />
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
