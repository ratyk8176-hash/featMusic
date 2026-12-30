"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, Check, Copy, Lock, LocateFixed } from "lucide-react";
import type { LrcLine, LyricsResult, Track } from "@/lib/types";
import { loadLyricsOffset, saveLyricsOffset } from "@/lib/db";
import { findActiveLrcIndex } from "@/lib/lrc";
import { formatTime } from "@/lib/utils";

interface LyricsPanelProps {
  track: Track | null;
  currentTime: number;
  isPlaying?: boolean;
  getCurrentTime?: () => number;
  onSeek: (seconds: number) => void;
  layoutScope?: string;
}

const LYRICS_CLIENT_CACHE = new Map<string, { value: LyricsResult; expiresAt: number }>();
const LYRICS_CLIENT_INFLIGHT = new Set<string>();
const CLIENT_HIT_TTL = 60 * 60 * 1000;
const CLIENT_MISS_TTL = 15 * 1000;
const LIQUID_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
const AUTO_RESUME_MS = 4500;

function readClientLyricsCache(key: string): LyricsResult | null {
  const entry = LYRICS_CLIENT_CACHE.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    LYRICS_CLIENT_CACHE.delete(key);
    return null;
  }
  return entry.value;
}

function writeClientLyricsCache(key: string, data: LyricsResult): void {
  if (LYRICS_CLIENT_CACHE.size >= 60) {
    const first = LYRICS_CLIENT_CACHE.keys().next().value;
    if (first !== undefined) LYRICS_CLIENT_CACHE.delete(first);
  }
  LYRICS_CLIENT_CACHE.set(key, {
    value: data,
    expiresAt: Date.now() + (data.source !== "none" ? CLIENT_HIT_TTL : CLIENT_MISS_TTL),
  });
}

/**
 * Фоновая предзагрузка текста (вызывается при старте трека и для следующего трека очереди),
 * чтобы вкладка «Текст» открывалась за 0 мс мгновенно.
 */
export function prefetchLyrics(track: Track | null | undefined): void {
  if (!track || track.source === "local") return;
  const cacheKey = `${track.id}::${Math.round(track.duration || 0)}`;
  if (readClientLyricsCache(cacheKey) || LYRICS_CLIENT_INFLIGHT.has(cacheKey)) return;
  LYRICS_CLIENT_INFLIGHT.add(cacheKey);

  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
    duration: String(Math.round(track.duration || 0)),
  });

  fetch(`/api/lyrics?${params.toString()}`)
    .then((res) => (res.ok ? (res.json() as Promise<LyricsResult>) : null))
    .then((data) => {
      if (!data) return;
      writeClientLyricsCache(cacheKey, data);
    })
    .catch(() => {})
    .finally(() => {
      LYRICS_CLIENT_INFLIGHT.delete(cacheKey);
    });
}

const SOURCE_LABELS: Record<LyricsResult["source"], string> = {
  lrclib: "LRCLIB",
  ovh: "lyrics.ovh",
  megalobiz: "Megalobiz",
  karalyr: "Karalyr",
  none: "",
};

export function LyricsPanel({
  track,
  currentTime,
  isPlaying = false,
  getCurrentTime,
  onSeek,
  layoutScope = "lyrics",
}: LyricsPanelProps) {
  const [lyrics, setLyrics] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [offsetSec, setOffsetSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const [liveTime, setLiveTime] = useState(currentTime);
  const [retryNonce, setRetryNonce] = useState(0);
  // autoFollowEnabled — глобальный переключатель (ВКЛ по умолчанию: всегда следуем за текстом!)
  const [autoFollowEnabled, setAutoFollowEnabled] = useState(true);
  // userPeeking — временная пауза на 4.5с, когда пользователь сам пролистал текст, затем плавно возвращаемся к активной строке
  const [userPeeking, setUserPeeking] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const autoFollowRef = useRef(true);
  const userPeekingRef = useRef(false);
  const activeIdxRef = useRef(-1);
  const resumeTimerRef = useRef<number | null>(null);

  autoFollowRef.current = autoFollowEnabled;
  userPeekingRef.current = userPeeking;

  const clearResumeTimer = () => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!track) {
      setLyrics(null);
      return;
    }

    clearResumeTimer();
    setOffsetSec(loadLyricsOffset(track.id));
    setCopied(false);
    setUserPeeking(false);
    userPeekingRef.current = false;

    const cacheKey = `${track.id}::${Math.round(track.duration || 0)}`;
    const cached = retryNonce === 0 ? readClientLyricsCache(cacheKey) : null;
    if (cached) {
      setLyrics(cached);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setLoading(true);
    setLyrics(null);

    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      duration: String(Math.round(track.duration || 0)),
    });

    fetch(`/api/lyrics?${params.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data: LyricsResult) => {
        if (cancelled) return;
        writeClientLyricsCache(cacheKey, data);
        setLyrics(data);
      })
      .catch((err) => {
        if (!cancelled && err?.name !== "AbortError") {
          setLyrics({ synced: [], plain: null, source: "none" });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
      clearResumeTimer();
    };
  }, [track?.id, retryNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const activeSynced: LrcLine[] = useMemo(() => lyrics?.synced || [], [lyrics?.synced]);
  const activePlain: string | null = lyrics?.plain || null;

  // Точный 65мс таймер синхронизации без пересоздания на каждом тике currentTime
  useEffect(() => {
    setLiveTime(getCurrentTime ? getCurrentTime() : currentTimeRef.current);
    if (!isPlaying || !getCurrentTime || activeSynced.length === 0) return;
    const id = window.setInterval(() => {
      setLiveTime(getCurrentTime());
    }, 65);
    return () => window.clearInterval(id);
  }, [isPlaying, getCurrentTime, activeSynced.length, track?.id]);

  useEffect(() => {
    if (!isPlaying || !getCurrentTime) setLiveTime(currentTime);
  }, [currentTime, isPlaying, getCurrentTime]);

  const activeIdx = useMemo(
    () => (activeSynced.length > 0 ? findActiveLrcIndex(activeSynced, liveTime + offsetSec) : -1),
    [activeSynced, liveTime, offsetSec]
  );
  activeIdxRef.current = activeIdx;

  const nudgeOffset = (delta: number) => {
    if (!track) return;
    setOffsetSec((prev) => {
      const next = Math.max(-30, Math.min(30, Number((prev + delta).toFixed(1))));
      saveLyricsOffset(track.id, next);
      return next;
    });
  };

  const resetOffset = () => {
    if (!track) return;
    setOffsetSec(0);
    saveLyricsOffset(track.id, 0);
  };

  const handleCopyLyrics = async () => {
    const text =
      activeSynced.length > 0
        ? activeSynced.map((l) => l.text).join("\n")
        : activePlain || "";
    if (!text) return;
    let ok = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  const scrollToActive = useCallback((idx?: number, behavior: ScrollBehavior = "smooth") => {
    const targetIdx = typeof idx === "number" ? idx : activeIdxRef.current;
    const container = containerRef.current;
    if (targetIdx < 0 || !container) return;
    const btn = container.querySelector<HTMLElement>(`[data-lyric-idx="${targetIdx}"]`);
    const scrollParent = container.closest(".overflow-y-auto") as HTMLElement | null;
    if (!btn || !scrollParent) return;
    const parentRect = scrollParent.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    // Позиционируем поющую строку на ~40% высоты видимой области — следующие строки отлично видны!
    const targetOffset = scrollParent.clientHeight * 0.4;
    const targetTop = Math.max(
      0,
      scrollParent.scrollTop + (btnRect.top - parentRect.top) - targetOffset + btnRect.height / 2
    );
    scrollParent.scrollTo({ top: targetTop, behavior });
  }, []);

  // Всегда плавно следуем за активной строкой (при смене строки, возврате из peek или включении «Авто»)
  useEffect(() => {
    if (!autoFollowEnabled || userPeeking || activeIdx < 0) return;
    const raf = window.requestAnimationFrame(() => scrollToActive(activeIdx, "smooth"));
    return () => window.cancelAnimationFrame(raf);
  }, [activeIdx, autoFollowEnabled, userPeeking, scrollToActive]);

  // Перехватываем ТОЛЬКО реальные действия пользователя (wheel / touch / скроллбар / клавиши прокрутки),
  // НЕ событие scroll — иначе наш собственный smooth-scroll сам себе ставит userPeeking и ломает слежение!
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const scrollParent = el.closest(".overflow-y-auto") as HTMLElement | null;
    if (!scrollParent) return;

    const onUserInteract = () => {
      if (!autoFollowRef.current) return;
      if (!userPeekingRef.current) {
        userPeekingRef.current = true;
        setUserPeeking(true);
      }
      clearResumeTimer();
      resumeTimerRef.current = window.setTimeout(() => {
        resumeTimerRef.current = null;
        if (!autoFollowRef.current) return;
        userPeekingRef.current = false;
        setUserPeeking(false);
      }, AUTO_RESUME_MS);
    };

    const onScrollbarPointerDown = (e: PointerEvent) => {
      if (e.target === scrollParent) onUserInteract();
    };

    const onKeyScroll = (e: KeyboardEvent) => {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(e.key)) {
        onUserInteract();
      }
    };

    scrollParent.addEventListener("wheel", onUserInteract, { passive: true });
    scrollParent.addEventListener("touchmove", onUserInteract, { passive: true });
    scrollParent.addEventListener("pointerdown", onScrollbarPointerDown, { passive: true });
    scrollParent.addEventListener("keydown", onKeyScroll, { passive: true });
    return () => {
      scrollParent.removeEventListener("wheel", onUserInteract);
      scrollParent.removeEventListener("touchmove", onUserInteract);
      scrollParent.removeEventListener("pointerdown", onScrollbarPointerDown);
      scrollParent.removeEventListener("keydown", onKeyScroll);
      clearResumeTimer();
    };
  }, [lyrics]);

  if (!track) {
    return (
      <div className="py-12 text-center text-[13px] text-ink-muted">
        Запусти любой трек — здесь появится синхронный текст.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-3.5 py-6">
        {Array.from({ length: 10 }).map((_, i) => (
          <div
            key={i}
            className="h-4 rounded-sm skeleton-shimmer"
            style={{ width: `${52 + ((i * 19) % 40)}%` }}
          />
        ))}
      </div>
    );
  }

  const contentKey = track.id;

  if (activeSynced.length > 0) {
    const showJumpPill = (!autoFollowEnabled || userPeeking) && activeIdx >= 0;

    return (
      <div ref={containerRef} className="relative pb-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                clearResumeTimer();
                const next = !autoFollowEnabled;
                setAutoFollowEnabled(next);
                setUserPeeking(false);
                userPeekingRef.current = false;
                if (next) scrollToActive(activeIdx, "smooth");
              }}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.08em] hairline-box transition-colors ${
                autoFollowEnabled
                  ? "bg-accent/15 text-accent border-accent/45"
                  : "bg-bg/80 text-ink-muted hover:text-ink"
              }`}
              title={
                autoFollowEnabled
                  ? "Автоследование включено: камера всегда возвращается к поющей строке"
                  : "Автоследование на паузе: читай свободно, нажми чтобы вернуть"
              }
            >
              {autoFollowEnabled ? (
                <>
                  <LocateFixed className="h-3 w-3" />
                  <span>Авто</span>
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" />
                  <span>Стоп</span>
                </>
              )}
            </button>
            <span className="hidden sm:inline font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted">
              Синхронный текст
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => nudgeOffset(-2)}
              className="rounded-sm bg-bg/80 px-1.5 py-0.5 text-ink-muted hairline-box transition-colors hover:text-ink hover:border-hairline-strong"
              title="Текст позже на 2 секунды"
            >
              −2с
            </button>
            <button
              type="button"
              onClick={() => nudgeOffset(-0.5)}
              className="rounded-sm bg-bg/80 px-1.5 py-0.5 text-ink-muted hairline-box transition-colors hover:text-ink hover:border-hairline-strong"
              title="Текст позже на 0.5 секунды"
            >
              −0.5с
            </button>
            <button
              type="button"
              onClick={resetOffset}
              className={`rounded-sm bg-bg/80 px-1.5 py-0.5 hairline-box tabular-mono transition-colors ${
                offsetSec !== 0 ? "text-accent border-accent/40" : "text-ink-muted"
              }`}
              title="Сбросить смещение для этого трека"
            >
              {offsetSec > 0 ? `+${offsetSec.toFixed(1)}с` : `${offsetSec.toFixed(1)}с`}
            </button>
            <button
              type="button"
              onClick={() => nudgeOffset(0.5)}
              className="rounded-sm bg-bg/80 px-1.5 py-0.5 text-ink-muted hairline-box transition-colors hover:text-ink hover:border-hairline-strong"
              title="Текст раньше на 0.5 секунды"
            >
              +0.5с
            </button>
            <button
              type="button"
              onClick={() => nudgeOffset(2)}
              className="rounded-sm bg-bg/80 px-1.5 py-0.5 text-ink-muted hairline-box transition-colors hover:text-ink hover:border-hairline-strong"
              title="Текст раньше на 2 секунды"
            >
              +2с
            </button>
            <button
              type="button"
              onClick={handleCopyLyrics}
              className="ml-1 inline-flex items-center gap-1 rounded-sm bg-bg/80 px-2 py-0.5 text-ink-muted hairline-box transition-colors hover:text-ink hover:border-hairline-strong"
              title="Копировать текст"
            >
              {copied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? "Готово" : "Копировать"}</span>
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={contentKey}
            initial={{ opacity: 0, y: 12, filter: "blur(3px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -8, filter: "blur(2px)" }}
            transition={{ duration: 0.34, ease: LIQUID_EASE }}
            className="space-y-1.5 lyrics-fade-mask pt-4 pb-32"
          >
            {activeSynced.map((line, idx) => {
              const isActive = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;
              const dist = activeIdx >= 0 ? Math.abs(idx - activeIdx) : 1;
              const isFar = activeIdx >= 0 && dist >= 4;
              const targetOpacity = isActive ? 1 : dist === 1 ? 0.78 : dist === 2 ? 0.56 : isPast ? 0.34 : 0.44;
              const targetBlur = isActive ? "blur(0px)" : isFar ? "blur(0.6px)" : "blur(0px)";

              return (
                <motion.button
                  key={`${line.time}-${idx}`}
                  data-lyric-idx={idx}
                  type="button"
                  onClick={() => {
                    clearResumeTimer();
                    onSeek(Math.max(0, line.time - offsetSec));
                    setUserPeeking(false);
                    userPeekingRef.current = false;
                    setAutoFollowEnabled(true);
                  }}
                  initial={false}
                  animate={{
                    opacity: targetOpacity,
                    scale: isActive ? 1.03 : 1,
                    x: isActive ? 7 : 0,
                  }}
                  whileHover={{ opacity: 0.98, x: isActive ? 7 : 3, filter: "blur(0px)" }}
                  transition={{ duration: 0.42, ease: LIQUID_EASE }}
                  style={{
                    transformOrigin: "left center",
                    filter: targetBlur,
                    transition:
                      "filter 0.44s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.34s ease, box-shadow 0.4s ease",
                  }}
                  className={`group relative flex w-full items-baseline gap-3 overflow-hidden rounded-lg px-3.5 py-2.5 text-left ${
                    isActive
                      ? "bg-gradient-to-r from-accent/[0.2] via-accent/[0.08] to-transparent shadow-[0_10px_28px_-14px_rgba(var(--tint-rgb),0.55),inset_0_0_0_1px_rgba(var(--tint-rgb),0.22)]"
                      : "hover:bg-ink/[0.04]"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId={`${layoutScope}-active-bar`}
                      transition={{ type: "spring", stiffness: 360, damping: 30, mass: 0.8 }}
                      className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-accent shadow-[0_0_18px_rgba(var(--tint-rgb),0.85)]"
                    />
                  )}
                  <span
                    className={`w-10 shrink-0 font-mono text-[10px] tabular-mono transition-colors duration-300 ${
                      isActive ? "text-accent font-medium" : "text-ink-muted/60"
                    }`}
                  >
                    {formatTime(line.time)}
                  </span>
                  <span
                    className={`leading-[1.34] transition-all duration-300 ${
                      isActive
                        ? "text-[18.5px] sm:text-[19.5px] font-semibold tracking-[-0.02em] text-ink"
                        : "text-[15px] text-ink/90"
                    }`}
                  >
                    {line.text}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        </AnimatePresence>

        {/* Плавающая кнопка возврата (показывается, пока автоследование временно на паузе 4.5с или выключено) */}
        <AnimatePresence>
          {showJumpPill && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.94 }}
              transition={{ duration: 0.22, ease: LIQUID_EASE }}
              className="sticky bottom-2 z-20 flex justify-center pointer-events-none pt-3"
            >
              <button
                type="button"
                onClick={() => {
                  clearResumeTimer();
                  userPeekingRef.current = false;
                  setUserPeeking(false);
                  setAutoFollowEnabled(true);
                  scrollToActive(activeIdx, "smooth");
                }}
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-surface-elevated/95 backdrop-blur-md px-4 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink hairline-box border-accent/55 shadow-[0_10px_28px_rgba(0,0,0,0.75)] hover:bg-accent hover:text-ink transition-colors"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-accent pulse-dot" />
                <ArrowDown className="h-3 w-3" />
                {userPeeking ? `Вернуться сейчас (авто через ${(AUTO_RESUME_MS / 1000).toFixed(1)}с)` : "Следовать за текстом"}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  if (activePlain) {
    return (
      <motion.div
        ref={containerRef}
        key={contentKey}
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.34, ease: LIQUID_EASE }}
        className="space-y-3 pb-12"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
            Текст без таймкодов{lyrics?.source && SOURCE_LABELS[lyrics.source] ? ` · ${SOURCE_LABELS[lyrics.source]}` : ""}
          </p>
          <button
            type="button"
            onClick={handleCopyLyrics}
            className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-0.5 font-mono text-[10px] text-ink-muted hairline-box hover:text-ink"
          >
            {copied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? "Готово" : "Копировать"}</span>
          </button>
        </div>
        <pre className="whitespace-pre-wrap font-sans text-[14.5px] leading-relaxed text-ink/90">
          {activePlain}
        </pre>
      </motion.div>
    );
  }

  return (
    <div className="py-12 text-center space-y-3">
      <p className="text-[14px] text-ink">Текст не найден</p>
      <p className="text-[12px] text-ink-muted">
        Возможно, сервис текстов не ответил вовремя или это инструментал.
      </p>
      {track.source !== "local" && (
        <button
          type="button"
          onClick={() => {
            LYRICS_CLIENT_CACHE.delete(`${track.id}::${Math.round(track.duration || 0)}`);
            setRetryNonce((n) => n + 1);
          }}
          className="inline-flex items-center rounded-sm bg-surface px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink hairline-box hover:border-accent hover:text-accent transition-colors"
        >
          Повторить поиск
        </button>
      )}
    </div>
  );
}
