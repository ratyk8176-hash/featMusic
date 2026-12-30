"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioFxSettings, EqSettings, StreamResolution, Track, VibeMode } from "@/lib/types";
import { localProvider } from "@/lib/audio/providers/local";
import {
  DEFAULT_AUDIO_FX,
  DEFAULT_EQ,
  loadAudioFxSettings,
  loadEqSettings,
  loadPlayerState,
  saveAudioFxSettings,
  saveEqSettings,
  savePlayerState,
} from "@/lib/db";
import { clamp, normalizeText } from "@/lib/utils";

export type SleepMode = "off" | "15" | "30" | "45" | "60" | "track-end";

// Стандартные октавные полосы ISO 266 с точным Q = √2 (1.414) — ровное суммирование соседних полос
const EQ_BANDS: Array<{ freq: number; type: BiquadFilterType; label: string }> = [
  { freq: 31.5, type: "peaking", label: "31" },
  { freq: 63, type: "peaking", label: "62" },
  { freq: 125, type: "peaking", label: "125" },
  { freq: 250, type: "peaking", label: "250" },
  { freq: 500, type: "peaking", label: "500" },
  { freq: 1000, type: "peaking", label: "1k" },
  { freq: 2000, type: "peaking", label: "2k" },
  { freq: 4000, type: "peaking", label: "4k" },
  { freq: 8000, type: "peaking", label: "8k" },
  { freq: 16000, type: "peaking", label: "16k" },
];

export { EQ_BANDS };

interface AudioEngineOptions {
  crossfadeSeconds?: number;
  fxTransitionMs?: number;
  ecoMode?: boolean;
  prioritizeFullTracks?: boolean;
  autoSkipErrors?: boolean;
  onTrackStarted?: (track: Track) => void;
  onTrackEnded?: (track: Track) => void;
  onPrevRequest?: () => void;
  onNextRequest?: () => void;
  onError?: (message: string) => void;
}

export interface AudioEngineState {
  currentTrack: Track | null;
  streamKind: StreamResolution["kind"] | null;
  isPreview: boolean;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  crossfadeSeconds: number;
  eq: EqSettings;
  audioFx: AudioFxSettings;
  isRampingFx: boolean;
  loopA: number | null;
  loopB: number | null;
  sleepMode: SleepMode;
  sleepRemainingSec: number | null;
  error: string | null;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  isRealSpectrum: boolean;
  playTrack: (track: Track, useCrossfade?: boolean) => Promise<void>;
  prewarmTrack: (track: Track) => void;
  togglePlay: () => Promise<void>;
  pause: () => void;
  seek: (seconds: number) => void;
  getCurrentTime: () => number;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  setPlaybackRate: (rate: number) => void;
  setCrossfadeSeconds: (sec: number) => void;
  setEq: (next: EqSettings) => void;
  setAudioFx: (next: AudioFxSettings) => void;
  applyVibeMode: (mode: VibeMode, customTransitionMs?: number) => void;
  trimMemory: () => void;
  setLoopPointA: (sec?: number) => void;
  setLoopPointB: (sec?: number) => void;
  clearLoop: () => void;
  setSleepMode: (mode: SleepMode) => void;
}

const VIBE_PRESETS: Record<VibeMode, { rate: number; reverb: number; pitchLinked: boolean }> = {
  normal: { rate: 1, reverb: 0, pitchLinked: false },
  "sped-up": { rate: 1.24, reverb: 0, pitchLinked: true },
  slowed: { rate: 0.82, reverb: 0.42, pitchLinked: true },
  nightcore: { rate: 1.32, reverb: 0.08, pitchLinked: true },
};

function createReverbImpulse(ctx: AudioContext, durationSec = 2.3, decay = 2.6): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * durationSec);
  const impulse = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, decay) * Math.min(1, i / (sr * 0.015));
      const white = Math.random() * 2 - 1;
      last = last * 0.55 + white * 0.45;
      data[i] = last * env * 0.85;
    }
  }
  return impulse;
}

interface Deck {
  el: HTMLAudioElement;
  isCors: boolean;
  sourceNode?: MediaElementAudioSourceNode;
  gainNode?: GainNode;
}

function buildStreamParams(track: Track): URLSearchParams {
  return new URLSearchParams({
    artist: track.artist.replace(/,\s*/g, " "),
    title: track.title,
    duration: String(Math.round(track.duration || 0)),
    q: `${track.artist.replace(/,\s*/g, " ")} - ${track.title} audio`,
  });
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

async function resolveStreamCandidate(
  track: Track,
  prioritizeFullTracks: boolean,
  excludeKind?: string
): Promise<StreamResolution> {
  if (track.source === "local") {
    return localProvider.getStreamUrl(track);
  }
  if (track.source === "archive" && track.streamUrl) {
    return {
      url: track.streamUrl,
      kind: "archive",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: false,
    };
  }
  if (track.source === "audius" && track.streamUrl) {
    return {
      url: track.streamUrl,
      kind: "audius",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: false,
    };
  }
  if (track.source === "jamendo" && track.streamUrl) {
    return {
      url: track.streamUrl,
      kind: "jamendo",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: false,
    };
  }

  if (
    prioritizeFullTracks &&
    (track.source === "deezer" || track.source === "itunes" || track.source === "yandex")
  ) {
    const params = buildStreamParams(track);
    if (excludeKind) {
      params.set("exclude", excludeKind);
      params.set("refresh", "1");
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const check = await fetch(`/api/stream?mode=meta&${params.toString()}`, {
          signal: AbortSignal.timeout(12_000),
        });
        if (check.ok) {
          const meta = (await check.json()) as { kind?: "yt-dlp" | "hitmo" | "muzofond"; mimeType?: string };
          return {
            url: `/api/stream?${params.toString()}`,
            kind: meta.kind || "hitmo",
            mimeType: meta.mimeType || "audio/mpeg",
            isPreview: false,
            canAnalyzeCors: true,
          };
        }
        if (check.status === 404) break;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
      }
    }
  }

  if (
    prioritizeFullTracks &&
    (track.source === "itunes" || track.source === "deezer" || track.source === "yandex")
  ) {
    try {
      const q = `${track.artist.split(",")[0] || track.artist} ${track.title}`;
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=6&full=1`, {
        signal: AbortSignal.timeout(3_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { tracks?: Track[] };
        const normTitle = normalizeText(track.title);
        const normArtist = normalizeText(track.artist.split(",")[0] || track.artist);
        const fullMatch = (data.tracks || []).find((t) => {
          if (!t.streamUrl || (t.source !== "archive" && t.source !== "audius" && t.source !== "jamendo")) {
            return false;
          }
          const candTitle = normalizeText(t.title);
          const candArtist = normalizeText(t.artist);
          const titleOk =
            candTitle === normTitle ||
            (normTitle.length >= 6 && (candTitle.includes(normTitle) || normTitle.includes(candTitle)));
          const artistOk =
            normArtist.length >= 3 && (candArtist.includes(normArtist) || normArtist.includes(candArtist));
          return titleOk && artistOk;
        });
        if (fullMatch?.streamUrl) {
          return {
            url: fullMatch.streamUrl,
            kind:
              fullMatch.source === "archive"
                ? "archive"
                : fullMatch.source === "jamendo"
                ? "jamendo"
                : "audius",
            mimeType: "audio/mpeg",
            isPreview: false,
            canAnalyzeCors: false,
          };
        }
      }
    } catch {
      // Переходим к 30s превью
    }
  }

  if (track.previewUrl) {
    return {
      url: track.previewUrl,
      kind: track.source === "deezer" ? "deezer-preview" : "itunes-preview",
      mimeType: track.source === "deezer" ? "audio/mpeg" : "audio/mp4",
      isPreview: true,
      canAnalyzeCors: false,
    };
  }

  throw new Error("Аудиопоток недоступен");
}

export function useAudioEngine(options: AudioEngineOptions = {}): AudioEngineState {
  const {
    prioritizeFullTracks = true,
    autoSkipErrors = true,
    fxTransitionMs = 780,
    ecoMode = false,
    onTrackStarted,
    onTrackEnded,
    onPrevRequest,
    onNextRequest,
    onError,
  } = options;

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [streamKind, setStreamKind] = useState<StreamResolution["kind"] | null>(null);
  const [isPreview, setIsPreview] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.82);
  const [muted, setMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [crossfadeSeconds, setCrossfadeSeconds] = useState(options.crossfadeSeconds ?? 3);
  const [eq, setEqState] = useState<EqSettings>(DEFAULT_EQ);
  const [audioFx, setAudioFxState] = useState<AudioFxSettings>(DEFAULT_AUDIO_FX);
  const [isRampingFx, setIsRampingFx] = useState(false);
  const [loopA, setLoopA] = useState<number | null>(null);
  const [loopB, setLoopB] = useState<number | null>(null);
  const [sleepMode, setSleepModeState] = useState<SleepMode>("off");
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRealSpectrum, setIsRealSpectrum] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const subCutNodeRef = useRef<BiquadFilterNode | null>(null);
  const preampNodeRef = useRef<GainNode | null>(null);
  const eqNodesRef = useRef<BiquadFilterNode[]>([]);
  const loudnessLowRef = useRef<BiquadFilterNode | null>(null);
  const loudnessHighRef = useRef<BiquadFilterNode | null>(null);
  const reverbDryRef = useRef<GainNode | null>(null);
  const reverbWetRef = useRef<GainNode | null>(null);
  const msSideGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const corsDecksRef = useRef<[Deck, Deck] | null>(null);
  const remoteDecksRef = useRef<[Deck, Deck] | null>(null);
  const activeDeckRef = useRef<Deck | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const fxRampRafRef = useRef<number | null>(null);
  const currentReverbValRef = useRef(0);
  const fxTransitionMsRef = useRef(fxTransitionMs);
  const ecoModeRef = useRef(ecoMode);
  const endedFiredForRef = useRef<string | null>(null);
  const crossfadeTriggeredForRef = useRef<string | null>(null);
  const playSeqRef = useRef(0);
  const consecutiveErrorsRef = useRef(0);
  const prewarmedRef = useRef<Set<string>>(new Set());
  const prewarmCacheRef = useRef<Map<string, StreamResolution>>(new Map());
  const triedAltForRef = useRef<Set<string>>(new Set());
  const activeStreamKindRef = useRef<StreamResolution["kind"] | null>(null);

  const unloadDeck = (deck: Deck) => {
    deck.el.ontimeupdate = null;
    deck.el.onerror = null;
    deck.el.pause();
    deck.el.removeAttribute("src");
    deck.el.load();
  };

  const volumeRef = useRef(volume);
  const mutedRef = useRef(muted);
  const rateRef = useRef(playbackRate);
  const eqRef = useRef<EqSettings>(eq);
  const audioFxRef = useRef<AudioFxSettings>(audioFx);
  const loopARef = useRef<number | null>(null);
  const loopBRef = useRef<number | null>(null);
  const crossfadeRef = useRef(crossfadeSeconds);
  const prioritizeFullRef = useRef(prioritizeFullTracks);
  const autoSkipRef = useRef(autoSkipErrors);
  const sleepModeRef = useRef<SleepMode>("off");
  const onTrackStartedRef = useRef(onTrackStarted);
  const onTrackEndedRef = useRef(onTrackEnded);
  const onPrevRef = useRef(onPrevRequest);
  const onNextRef = useRef(onNextRequest);
  const onErrorRef = useRef(onError);
  const isLoadingRef = useRef(false);
  const playerStateTimerRef = useRef<number | null>(null);

  const persistPlayerState = useCallback(
    (vol: number, rate: number, lastTrack: Track | null, immediate = false) => {
      if (playerStateTimerRef.current !== null) {
        window.clearTimeout(playerStateTimerRef.current);
        playerStateTimerRef.current = null;
      }
      if (immediate) {
        savePlayerState({ volume: vol, playbackRate: rate, lastTrack });
        return;
      }
      playerStateTimerRef.current = window.setTimeout(() => {
        savePlayerState({ volume: vol, playbackRate: rate, lastTrack });
        playerStateTimerRef.current = null;
      }, 220);
    },
    []
  );

  useEffect(() => {
    const saved = loadPlayerState();
    setVolumeState(saved.volume);
    volumeRef.current = saved.volume;
    setPlaybackRateState(saved.playbackRate);
    rateRef.current = saved.playbackRate;
    if (saved.lastTrack) {
      setCurrentTrack(saved.lastTrack);
      setDuration(saved.lastTrack.duration || 0);
    }
    const savedEq = loadEqSettings();
    setEqState(savedEq);
    eqRef.current = savedEq;
    const savedFx = loadAudioFxSettings();
    setAudioFxState(savedFx);
    audioFxRef.current = savedFx;
    if (savedFx.mode !== "normal") {
      const vp = VIBE_PRESETS[savedFx.mode];
      setPlaybackRateState(vp.rate);
      rateRef.current = vp.rate;
    }
  }, []);

  useEffect(() => { loopARef.current = loopA; }, [loopA]);
  useEffect(() => { loopBRef.current = loopB; }, [loopB]);
  useEffect(() => { volumeRef.current = volume; }, [volume]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => {
    rateRef.current = playbackRate;
    if (activeDeckRef.current) {
      applyPlaybackRate(activeDeckRef.current.el, playbackRate, !audioFxRef.current.pitchLinked);
    }
  }, [playbackRate]);
  useEffect(() => { crossfadeRef.current = crossfadeSeconds; }, [crossfadeSeconds]);
  useEffect(() => { fxTransitionMsRef.current = fxTransitionMs; }, [fxTransitionMs]);
  useEffect(() => { ecoModeRef.current = ecoMode; }, [ecoMode]);
  useEffect(() => { prioritizeFullRef.current = prioritizeFullTracks; }, [prioritizeFullTracks]);
  useEffect(() => { autoSkipRef.current = autoSkipErrors; }, [autoSkipErrors]);
  useEffect(() => { sleepModeRef.current = sleepMode; }, [sleepMode]);
  useEffect(() => { onTrackStartedRef.current = onTrackStarted; }, [onTrackStarted]);
  useEffect(() => { onTrackEndedRef.current = onTrackEnded; }, [onTrackEnded]);
  useEffect(() => { onPrevRef.current = onPrevRequest; }, [onPrevRequest]);
  useEffect(() => { onNextRef.current = onNextRequest; }, [onNextRequest]);
  useEffect(() => { onErrorRef.current = onError; }, [onError]);
  useEffect(() => { isLoadingRef.current = isLoading; }, [isLoading]);

  // Синхронизируем Preamp + Auto-Preamp + 10-band ISO EQ + ISO 226 Loudness + M/S Stereo Width + A/B Bypass
  useEffect(() => {
    eqRef.current = eq;
    const ctx = audioCtxRef.current;
    const bypassed = Boolean(eq.bypass);
    const quietness = clamp(1 - (muted ? 0 : volume), 0, 1);
    const loudLowDb = !bypassed && eq.loudness ? 2.0 + quietness * 5.0 : 0;
    const loudHighDb = !bypassed && eq.loudness ? 1.0 + quietness * 3.0 : 0;

    const maxPeak = Math.max(
      0,
      ...eq.gains.map((g) => (Number.isFinite(g) ? g : 0)),
      loudLowDb * 0.55,
      loudHighDb * 0.55
    );
    const targetPreampDb = bypassed
      ? 0
      : eq.autoPreamp
      ? -clamp(maxPeak, 0, 12)
      : clamp(eq.preamp, -12, 12);

    const setParam = (param: AudioParam | undefined, value: number) => {
      if (!param) return;
      if (ctx) {
        param.setTargetAtTime(value, ctx.currentTime, 0.025);
      } else {
        param.value = value;
      }
    };

    setParam(subCutNodeRef.current?.frequency, !bypassed && eq.subCut ? 32 : 10);
    setParam(preampNodeRef.current?.gain, dbToLinear(targetPreampDb));
    setParam(loudnessLowRef.current?.gain, loudLowDb);
    setParam(loudnessHighRef.current?.gain, loudHighDb);

    const width = bypassed ? 1 : clamp(eq.stereoWidth ?? 1, 0, 2);
    setParam(msSideGainRef.current?.gain, width);

    const nodes = eqNodesRef.current;
    if (nodes.length !== EQ_BANDS.length) return;
    for (let i = 0; i < EQ_BANDS.length; i++) {
      const g = bypassed ? 0 : clamp(eq.gains[i] ?? 0, -15, 15);
      setParam(nodes[i].gain, g);
    }
  }, [eq, volume, muted]);

  // Синхронизируем Slowed+Reverb / Sped Up / Nightcore + preservesPitch
  useEffect(() => {
    audioFxRef.current = audioFx;
    if (fxRampRafRef.current !== null) return; // плавный переход сам обновляет reverbWet/Dry
    const ctx = audioCtxRef.current;
    const wet = clamp(audioFx.reverb || 0, 0, 1);
    currentReverbValRef.current = wet;
    const dryGain = 1 - wet * 0.25;
    const wetGain = wet * 0.65;
    if (ctx) {
      reverbDryRef.current?.gain.setTargetAtTime(dryGain, ctx.currentTime, 0.04);
      reverbWetRef.current?.gain.setTargetAtTime(wetGain, ctx.currentTime, 0.04);
    }
    if (activeDeckRef.current) {
      applyPlaybackRate(activeDeckRef.current.el, rateRef.current, !audioFx.pitchLinked);
    }
  }, [audioFx]);

  // Таймер сна
  useEffect(() => {
    if (sleepMode === "off" || sleepMode === "track-end") {
      setSleepRemainingSec(null);
      return;
    }
    const total = parseInt(sleepMode, 10) * 60;
    setSleepRemainingSec(total);

    const interval = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (activeDeckRef.current) {
            activeDeckRef.current.el.pause();
            setIsPlaying(false);
          }
          setSleepModeState("off");
          sleepModeRef.current = "off";
          onErrorRef.current?.("Таймер сна: воспроизведение остановлено");
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [sleepMode]);

  const getEffectiveVolume = () => (mutedRef.current ? 0 : volumeRef.current);

  const applyDeckVolume = (deck: Deck, value: number) => {
    const clamped = clamp(value, 0, 1);
    if (deck.gainNode && audioCtxRef.current) {
      const now = audioCtxRef.current.currentTime;
      deck.gainNode.gain.cancelScheduledValues(now);
      deck.gainNode.gain.setValueAtTime(clamped, now);
    } else {
      deck.el.volume = clamped;
    }
  };

  const applyPlaybackRate = (el: HTMLAudioElement, rate: number, keepPitch = false) => {
    el.playbackRate = rate;
    const withPitch = el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean };
    if ("preservesPitch" in withPitch) withPitch.preservesPitch = keepPitch;
    if ("webkitPreservesPitch" in withPitch) withPitch.webkitPreservesPitch = keepPitch;
  };

  const ensureDecks = useCallback(() => {
    if (typeof window === "undefined") return;

    if (!remoteDecksRef.current) {
      const makeRemote = (): Deck => {
        const el = new Audio();
        el.preload = "auto";
        return { el, isCors: false };
      };
      remoteDecksRef.current = [makeRemote(), makeRemote()];
    }

    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx({ latencyHint: "playback" });
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.8;

        // Чистая студийная цепочка (без Stem DSP):
        // Deck -> Sub-Cut 30Hz -> Preamp -> 10-band ISO EQ -> ISO 226 Loudness -> Convolver Reverb -> M/S Width -> Brickwall Limiter -> Analyser -> Out
        const curEq = eqRef.current;
        const bypassed = Boolean(curEq.bypass);
        const quietness = clamp(1 - (mutedRef.current ? 0 : volumeRef.current), 0, 1);
        const loudLowDb = !bypassed && curEq.loudness ? 2.0 + quietness * 5.0 : 0;
        const loudHighDb = !bypassed && curEq.loudness ? 1.0 + quietness * 3.0 : 0;
        const maxPeak = Math.max(
          0,
          ...curEq.gains.map((g) => (Number.isFinite(g) ? g : 0)),
          loudLowDb * 0.55,
          loudHighDb * 0.55
        );
        const initPreampDb = bypassed
          ? 0
          : curEq.autoPreamp
          ? -clamp(maxPeak, 0, 12)
          : clamp(curEq.preamp || 0, -12, 12);

        const subCut = ctx.createBiquadFilter();
        subCut.type = "highpass";
        subCut.frequency.value = !bypassed && curEq.subCut ? 32 : 10;
        subCut.Q.value = Math.SQRT1_2;

        const preamp = ctx.createGain();
        preamp.gain.value = dbToLinear(initPreampDb);

        const filters = EQ_BANDS.map((b, idx) => {
          const f = ctx.createBiquadFilter();
          f.type = b.type;
          f.frequency.value = b.freq;
          f.Q.value = Math.SQRT2;
          f.gain.value = bypassed ? 0 : clamp(curEq.gains[idx] || 0, -15, 15);
          return f;
        });

        const loudnessLow = ctx.createBiquadFilter();
        loudnessLow.type = "lowshelf";
        loudnessLow.frequency.value = 90;
        loudnessLow.gain.value = loudLowDb;

        const loudnessHigh = ctx.createBiquadFilter();
        loudnessHigh.type = "highshelf";
        loudnessHigh.frequency.value = 10000;
        loudnessHigh.gain.value = loudHighDb;

        subCut.connect(preamp);
        preamp.connect(filters[0]);
        for (let i = 0; i < filters.length - 1; i++) {
          filters[i].connect(filters[i + 1]);
        }
        filters[filters.length - 1].connect(loudnessLow);
        loudnessLow.connect(loudnessHigh);

        const reverbDry = ctx.createGain();
        const reverbWet = ctx.createGain();
        const fxWetInit = clamp(audioFxRef.current.reverb || 0, 0, 1);
        reverbDry.gain.value = 1 - fxWetInit * 0.25;
        reverbWet.gain.value = fxWetInit * 0.65;
        const convolver = ctx.createConvolver();
        convolver.buffer = createReverbImpulse(ctx, 2.3, 2.6);
        const reverbLpf = ctx.createBiquadFilter();
        reverbLpf.type = "lowpass";
        reverbLpf.frequency.value = 5600;
        const reverbSum = ctx.createGain();

        loudnessHigh.connect(reverbDry);
        reverbDry.connect(reverbSum);
        loudnessHigh.connect(convolver);
        convolver.connect(reverbLpf);
        reverbLpf.connect(reverbWet);
        reverbWet.connect(reverbSum);

        const splitter = ctx.createChannelSplitter(2);
        splitter.channelCount = 2;
        splitter.channelCountMode = "explicit";
        const lToMid = ctx.createGain();
        lToMid.gain.value = 0.5;
        const rToMid = ctx.createGain();
        rToMid.gain.value = 0.5;
        const lToSide = ctx.createGain();
        lToSide.gain.value = 0.5;
        const rToSide = ctx.createGain();
        rToSide.gain.value = -0.5;

        const midGain = ctx.createGain();
        midGain.gain.value = 1;
        const sideGain = ctx.createGain();
        sideGain.gain.value = bypassed ? 1 : clamp(curEq.stereoWidth ?? 1, 0, 2);
        const sideInv = ctx.createGain();
        sideInv.gain.value = -1;

        const merger = ctx.createChannelMerger(2);

        reverbSum.connect(splitter);
        splitter.connect(lToMid, 0);
        splitter.connect(rToMid, 1);
        splitter.connect(lToSide, 0);
        splitter.connect(rToSide, 1);
        lToMid.connect(midGain);
        rToMid.connect(midGain);
        lToSide.connect(sideGain);
        rToSide.connect(sideGain);

        midGain.connect(merger, 0, 0);
        midGain.connect(merger, 0, 1);
        sideGain.connect(merger, 0, 0);
        sideGain.connect(sideInv);
        sideInv.connect(merger, 0, 1);

        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.0;
        limiter.knee.value = 0.0;
        limiter.ratio.value = 20.0;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.1;

        merger.connect(limiter);
        limiter.connect(analyser);
        analyser.connect(ctx.destination);

        subCutNodeRef.current = subCut;
        preampNodeRef.current = preamp;
        eqNodesRef.current = filters;
        loudnessLowRef.current = loudnessLow;
        loudnessHighRef.current = loudnessHigh;
        reverbDryRef.current = reverbDry;
        reverbWetRef.current = reverbWet;
        msSideGainRef.current = sideGain;
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;

        const makeCors = (): Deck => {
          const el = new Audio();
          el.preload = "auto";
          el.crossOrigin = "anonymous";
          const sourceNode = ctx.createMediaElementSource(el);
          const gainNode = ctx.createGain();
          gainNode.gain.value = 1;
          sourceNode.connect(gainNode);
          gainNode.connect(subCut);
          return { el, isCors: true, sourceNode, gainNode };
        };
        corsDecksRef.current = [makeCors(), makeCors()];
      }
    }
  }, []);

  const stopFxRamp = () => {
    if (fxRampRafRef.current !== null) {
      cancelAnimationFrame(fxRampRafRef.current);
      fxRampRafRef.current = null;
    }
    setIsRampingFx(false);
  };

  const stopFade = () => {
    if (fadeRafRef.current !== null) {
      cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
    if (fadeTimerRef.current !== null) {
      window.clearTimeout(fadeTimerRef.current);
      fadeTimerRef.current = null;
    }
  };

  const handleTrackComplete = useCallback((track: Track) => {
    if (sleepModeRef.current === "track-end") {
      setSleepModeState("off");
      sleepModeRef.current = "off";
      setIsPlaying(false);
      onErrorRef.current?.("Таймер сна: трек завершён");
      return;
    }
    onTrackEndedRef.current?.(track);
  }, []);

  const attachListeners = useCallback(
    (deck: Deck, track: Track) => {
      const el = deck.el;
      el.ontimeupdate = () => {
        if (activeDeckRef.current !== deck) return;
        setCurrentTime(el.currentTime || 0);
        const dur =
          Number.isFinite(el.duration) && el.duration > 0 ? el.duration : track.duration || 0;
        if (dur > 0) setDuration(dur);

        const la = loopARef.current;
        const lb = loopBRef.current;
        if (la !== null && lb !== null && lb > la + 0.4 && el.currentTime >= lb && !el.seeking) {
          el.currentTime = la;
          setCurrentTime(la);
          return;
        }

        const cf = crossfadeRef.current;
        if (
          cf > 0.5 &&
          sleepModeRef.current !== "track-end" &&
          !el.paused &&
          !el.seeking &&
          dur > 40 &&
          dur > cf + 4 &&
          dur - el.currentTime <= cf &&
          crossfadeTriggeredForRef.current !== track.id
        ) {
          crossfadeTriggeredForRef.current = track.id;
          endedFiredForRef.current = track.id;
          handleTrackComplete(track);
        }
      };

      el.onloadedmetadata = () => {
        if (activeDeckRef.current !== deck) return;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          setDuration(el.duration);
        }
      };

      el.onplaying = () => {
        if (activeDeckRef.current !== deck) return;
        consecutiveErrorsRef.current = 0;
        setIsPlaying(true);
        setIsLoading(false);
      };

      el.onpause = () => {
        if (activeDeckRef.current !== deck) return;
        if (!el.ended) setIsPlaying(false);
      };

      el.onended = () => {
        if (activeDeckRef.current !== deck) return;
        setIsPlaying(false);
        if (endedFiredForRef.current !== track.id) {
          endedFiredForRef.current = track.id;
          handleTrackComplete(track);
        }
      };

      el.onerror = () => {
        if (activeDeckRef.current !== deck) return;
        const failedKind = activeStreamKindRef.current;
        // Перед откатом на 30s превью ВСЕГДА сначала пробуем альтернативный полный источник (hitmo <-> muzofond <-> yt-dlp)!
        if (
          prioritizeFullRef.current &&
          (failedKind === "hitmo" || failedKind === "muzofond" || failedKind === "yt-dlp") &&
          !triedAltForRef.current.has(track.id)
        ) {
          triedAltForRef.current.add(track.id);
          prewarmCacheRef.current.delete(track.id);
          const altSeq = playSeqRef.current;
          void resolveStreamCandidate(track, true, failedKind)
            .then((altRes) => {
              if (altSeq !== playSeqRef.current || altRes.isPreview) return false;
              const corsPair = corsDecksRef.current;
              const altDeck = corsPair ? (corsPair[0] === deck ? corsPair[1] : corsPair[0]) : deck;
              unloadDeck(deck);
              activeStreamKindRef.current = altRes.kind;
              setStreamKind(altRes.kind);
              setIsPreview(false);
              setIsRealSpectrum(Boolean(altRes.canAnalyzeCors && corsPair));
              altDeck.el.src = altRes.url;
              applyPlaybackRate(altDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
              applyDeckVolume(altDeck, getEffectiveVolume());
              attachListeners(altDeck, track);
              activeDeckRef.current = altDeck;
              return altDeck.el.play().then(() => true).catch(() => false);
            })
            .then((ok) => {
              if (ok || altSeq !== playSeqRef.current) return;
              if (track.previewUrl && remoteDecksRef.current) {
                const pair = remoteDecksRef.current;
                const fallbackDeck = pair[0] === deck ? pair[1] : pair[0];
                unloadDeck(deck);
                fallbackDeck.el.src = track.previewUrl;
                applyPlaybackRate(fallbackDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
                activeStreamKindRef.current = track.source === "deezer" ? "deezer-preview" : "itunes-preview";
                setStreamKind(activeStreamKindRef.current);
                setIsPreview(true);
                setIsRealSpectrum(false);
                applyDeckVolume(fallbackDeck, getEffectiveVolume());
                attachListeners(fallbackDeck, track);
                activeDeckRef.current = fallbackDeck;
                void fallbackDeck.el.play().catch(() => {
                  setIsLoading(false);
                  setIsPlaying(false);
                  setError("Поток недоступен");
                  if (autoSkipRef.current && consecutiveErrorsRef.current < 2) {
                    consecutiveErrorsRef.current++;
                    onErrorRef.current?.("Поток недоступен — пропускаем");
                    window.setTimeout(() => onNextRef.current?.(), 350);
                  }
                });
              } else {
                setIsLoading(false);
                setIsPlaying(false);
                setError("Поток недоступен");
              }
            })
            .catch(() => {});
          return;
        }
        if (track.previewUrl && el.src !== track.previewUrl) {
          const pair = remoteDecksRef.current;
          if (pair) {
            const fallbackDeck = pair[0] === deck ? pair[1] : pair[0];
            unloadDeck(deck);
            fallbackDeck.el.src = track.previewUrl;
            applyPlaybackRate(fallbackDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
            activeStreamKindRef.current = track.source === "deezer" ? "deezer-preview" : "itunes-preview";
            setStreamKind(activeStreamKindRef.current);
            setIsPreview(true);
            setIsRealSpectrum(false);
            applyDeckVolume(fallbackDeck, getEffectiveVolume());
            attachListeners(fallbackDeck, track);
            activeDeckRef.current = fallbackDeck;
            void fallbackDeck.el.play().catch(() => {
              setIsLoading(false);
              setIsPlaying(false);
              setError("Поток недоступен");
              if (autoSkipRef.current && consecutiveErrorsRef.current < 2) {
                consecutiveErrorsRef.current++;
                onErrorRef.current?.("Поток недоступен — пропускаем");
                window.setTimeout(() => onNextRef.current?.(), 350);
              }
            });
            return;
          }
        }
        setIsLoading(false);
        setIsPlaying(false);
        setError("Поток недоступен");
        if (autoSkipRef.current && consecutiveErrorsRef.current < 2) {
          consecutiveErrorsRef.current++;
          onErrorRef.current?.("Поток недоступен — пропускаем");
          window.setTimeout(() => onNextRef.current?.(), 350);
        } else {
          onErrorRef.current?.("Поток недоступен");
        }
      };
    },
    [handleTrackComplete]
  );

  const pickNextDeck = (needsCors: boolean, prev: Deck | null): Deck => {
    const pair = needsCors && corsDecksRef.current ? corsDecksRef.current : remoteDecksRef.current!;
    if (prev && prev === pair[0]) return pair[1];
    return pair[0];
  };

  const prewarmTrack = useCallback((track: Track) => {
    if (!track || track.source === "local" || track.source === "archive") return;
    if (track.source === "audius" || track.source === "jamendo") return;
    if (prewarmedRef.current.has(track.id)) return;
    prewarmedRef.current.add(track.id);
    const maxWarm = ecoModeRef.current ? 6 : 24;
    if (prewarmedRef.current.size > maxWarm) {
      const first = prewarmedRef.current.values().next().value;
      if (first) {
        prewarmedRef.current.delete(first);
        prewarmCacheRef.current.delete(first);
      }
    }
    const params = buildStreamParams(track);
    void fetch(`/api/stream?mode=meta&${params.toString()}`, {
      signal: AbortSignal.timeout(9_000),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const meta = (await res.json()) as { kind?: "yt-dlp" | "hitmo" | "muzofond"; mimeType?: string };
        prewarmCacheRef.current.set(track.id, {
          url: `/api/stream?${params.toString()}`,
          kind: meta.kind || "hitmo",
          mimeType: meta.mimeType || "audio/mpeg",
          isPreview: false,
          canAnalyzeCors: true,
        });
      })
      .catch(() => {
        // Позволим повторить предзагрузку при следующей попытке
        prewarmedRef.current.delete(track.id);
      });
  }, []);

  const playTrack = useCallback(
    async (track: Track, useCrossfade = true) => {
      ensureDecks();
      const seq = ++playSeqRef.current;

      setError(null);
      setIsLoading(true);
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      setLoopA(null);
      setLoopB(null);
      endedFiredForRef.current = null;
      crossfadeTriggeredForRef.current = null;
      triedAltForRef.current.delete(track.id);
      savePlayerState({ volume: volumeRef.current, playbackRate: rateRef.current, lastTrack: track });

      if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
        audioCtxRef.current.resume().catch(() => {});
      }

      let resolution: StreamResolution;
      const cachedRes = prioritizeFullRef.current ? prewarmCacheRef.current.get(track.id) : undefined;
      if (cachedRes) {
        // Мгновенный старт без сетевого fetch — критично для автоперехода в свёрнутом окне!
        resolution = cachedRes;
      } else {
        try {
          resolution = await resolveStreamCandidate(track, prioritizeFullRef.current);
          if (!resolution.isPreview && resolution.canAnalyzeCors) {
            prewarmCacheRef.current.set(track.id, resolution);
          }
        } catch (err) {
          if (seq !== playSeqRef.current) return;
          const msg = err instanceof Error ? err.message : "Ошибка загрузки потока";
          setError(msg);
          setIsLoading(false);
          setIsPlaying(false);
          if (autoSkipRef.current && consecutiveErrorsRef.current < 2) {
            consecutiveErrorsRef.current++;
            onErrorRef.current?.(`${msg} — пропускаем`);
            window.setTimeout(() => onNextRef.current?.(), 350);
          } else {
            onErrorRef.current?.(msg);
          }
          return;
        }
      }

      if (seq !== playSeqRef.current) return;

      const prevDeck = activeDeckRef.current;
      const canUseCors = Boolean(resolution.canAnalyzeCors && corsDecksRef.current);
      const nextDeck = pickNextDeck(canUseCors, prevDeck);

      activeStreamKindRef.current = resolution.kind;
      setStreamKind(resolution.kind);
      setIsPreview(Boolean(resolution.isPreview));
      setIsRealSpectrum(canUseCors);

      stopFade();

      nextDeck.el.src = resolution.url;
      applyPlaybackRate(nextDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
      attachListeners(nextDeck, track);

      const isHidden = typeof document !== "undefined" && document.hidden;
      const targetVol = getEffectiveVolume();
      const shouldFade = Boolean(
        useCrossfade &&
          !isHidden &&
          crossfadeRef.current > 0.25 &&
          prevDeck &&
          !prevDeck.el.paused &&
          !prevDeck.el.ended &&
          prevDeck !== nextDeck
      );

      // В свёрнутой/фоновой вкладке requestAnimationFrame замораживается браузером —
      // поэтому при скрытом окне ВСЕГДА запускаем следующий трек сразу на полной громкости!
      applyDeckVolume(nextDeck, shouldFade ? 0 : targetVol);
      activeDeckRef.current = nextDeck;

      try {
        await nextDeck.el.play();
      } catch (playErr) {
        if (seq !== playSeqRef.current) return;
        // AbortError возникает при быстром переключении треков — НИКОГДА не откатываемся на 30с превью!
        if (playErr instanceof DOMException && playErr.name === "AbortError") return;

        let recoveredFull = false;
        if (
          prioritizeFullRef.current &&
          (resolution.kind === "yt-dlp" || resolution.kind === "hitmo" || resolution.kind === "muzofond")
        ) {
          prewarmCacheRef.current.delete(track.id);
          triedAltForRef.current.add(track.id);
          try {
            const altRes = await resolveStreamCandidate(track, true, resolution.kind);
            if (seq !== playSeqRef.current) return;
            if (!altRes.isPreview) {
              const altCors = Boolean(altRes.canAnalyzeCors && corsDecksRef.current);
              const altDeck = pickNextDeck(altCors, prevDeck);
              unloadDeck(nextDeck);
              altDeck.el.src = altRes.url;
              applyPlaybackRate(altDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
              applyDeckVolume(altDeck, targetVol);
              attachListeners(altDeck, track);
              activeDeckRef.current = altDeck;
              activeStreamKindRef.current = altRes.kind;
              setStreamKind(altRes.kind);
              setIsPreview(false);
              setIsRealSpectrum(altCors);
              await altDeck.el.play();
              recoveredFull = true;
            }
          } catch {
            recoveredFull = false;
          }
        }

        if (!recoveredFull) {
          if (seq !== playSeqRef.current) return;
          if ((resolution.kind === "yt-dlp" || resolution.kind === "hitmo" || resolution.kind === "muzofond") && track.previewUrl) {
            unloadDeck(nextDeck);

            const fallbackDeck = pickNextDeck(false, prevDeck);
            fallbackDeck.el.src = track.previewUrl;
            applyPlaybackRate(fallbackDeck.el, rateRef.current, !audioFxRef.current.pitchLinked);
            activeStreamKindRef.current = track.source === "deezer" ? "deezer-preview" : "itunes-preview";
            setStreamKind(activeStreamKindRef.current);
            setIsPreview(true);
            setIsRealSpectrum(false);
            applyDeckVolume(fallbackDeck, targetVol);
            attachListeners(fallbackDeck, track);
            activeDeckRef.current = fallbackDeck;
            try {
              await fallbackDeck.el.play();
            } catch {
              if (seq !== playSeqRef.current) return;
              setIsLoading(false);
              setIsPlaying(false);
              setError("Не удалось воспроизвести трек");
              return;
            }
          } else {
            setIsLoading(false);
            setIsPlaying(false);
            setError("Нажми Play для запуска");
            return;
          }
        }
      }

      if (seq !== playSeqRef.current) return;

      consecutiveErrorsRef.current = 0;
      setIsPlaying(true);
      setIsLoading(false);
      onTrackStartedRef.current?.(track);

      if (shouldFade && prevDeck) {
        const fadeSec = crossfadeRef.current;
        const fadeMs = fadeSec * 1000;
        const ctx = audioCtxRef.current;

        if (ctx && nextDeck.gainNode && prevDeck.gainNode) {
          // Аппаратная Web Audio рампа работает на аудио-потоке — НЕ замерзает при сворачивании окна!
          const now = ctx.currentTime;
          const startPrev = Math.max(0.0001, prevDeck.gainNode.gain.value);
          nextDeck.gainNode.gain.cancelScheduledValues(now);
          prevDeck.gainNode.gain.cancelScheduledValues(now);
          nextDeck.gainNode.gain.setValueAtTime(0.0001, now);
          nextDeck.gainNode.gain.linearRampToValueAtTime(getEffectiveVolume(), now + fadeSec);
          prevDeck.gainNode.gain.setValueAtTime(startPrev, now);
          prevDeck.gainNode.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

          fadeTimerRef.current = window.setTimeout(() => {
            unloadDeck(prevDeck);
            if (activeDeckRef.current === nextDeck) {
              applyDeckVolume(nextDeck, getEffectiveVolume());
            }
            fadeTimerRef.current = null;
          }, fadeMs + 80);
        } else {
          const start = performance.now();
          const startPrevVol = prevDeck.gainNode ? prevDeck.gainNode.gain.value : prevDeck.el.volume;
          const step = () => {
            // Если вкладка свернулась посреди кроссфейда — мгновенно доводим до 100% громкости!
            if (typeof document !== "undefined" && document.hidden) {
              if (activeDeckRef.current === nextDeck) applyDeckVolume(nextDeck, getEffectiveVolume());
              unloadDeck(prevDeck);
              fadeRafRef.current = null;
              return;
            }
            const t = clamp((performance.now() - start) / fadeMs, 0, 1);
            const gainIn = Math.sin(t * Math.PI * 0.5) * getEffectiveVolume();
            const gainOut = Math.cos(t * Math.PI * 0.5) * startPrevVol;
            if (activeDeckRef.current) applyDeckVolume(activeDeckRef.current, gainIn);
            applyDeckVolume(prevDeck, gainOut);

            if (t < 1) {
              fadeRafRef.current = requestAnimationFrame(step);
            } else {
              unloadDeck(prevDeck);
              fadeRafRef.current = null;
            }
          };
          fadeRafRef.current = requestAnimationFrame(step);
        }
      } else if (prevDeck && prevDeck !== nextDeck) {
        unloadDeck(prevDeck);
      }
    },
    [attachListeners, ensureDecks]
  );

  const togglePlay = useCallback(async () => {
    if (isLoadingRef.current) return;
    const deck = activeDeckRef.current;
    if (!deck || !deck.el.src) {
      if (currentTrack) {
        await playTrack(currentTrack, false);
      }
      return;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
      await audioCtxRef.current.resume().catch(() => {});
    }
    if (deck.el.paused) {
      setError(null);
      try {
        await deck.el.play();
        setIsPlaying(true);
      } catch {
        setError("Не удалось продолжить");
      }
    } else {
      deck.el.pause();
      setIsPlaying(false);
    }
  }, [currentTrack, playTrack]);

  const pause = useCallback(() => {
    const deck = activeDeckRef.current;
    if (deck) {
      deck.el.pause();
      setIsPlaying(false);
    }
  }, []);

  const getCurrentTime = useCallback(() => {
    const el = activeDeckRef.current?.el;
    return el && Number.isFinite(el.currentTime) ? el.currentTime : 0;
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      const deck = activeDeckRef.current;
      if (!deck) return;
      const dur =
        Number.isFinite(deck.el.duration) && deck.el.duration > 0 ? deck.el.duration : duration;
      const target = clamp(seconds, 0, Math.max(dur, 0));
      try {
        deck.el.currentTime = target;
        setCurrentTime(target);
      } catch {
        // buffering
      }
    },
    [duration]
  );

  const setVolume = useCallback(
    (v: number) => {
      const next = clamp(v, 0, 1);
      setVolumeState(next);
      volumeRef.current = next;
      if (next > 0 && mutedRef.current) {
        setMuted(false);
        mutedRef.current = false;
      }
      if (activeDeckRef.current) {
        applyDeckVolume(activeDeckRef.current, mutedRef.current ? 0 : next);
      }
      persistPlayerState(next, rateRef.current, currentTrack);
    },
    [currentTrack, persistPlayerState]
  );

  const applyReverbImmediate = (wetValue: number) => {
    const wet = clamp(wetValue, 0, 1);
    currentReverbValRef.current = wet;
    const ctx = audioCtxRef.current;
    if (ctx) {
      const now = ctx.currentTime;
      reverbDryRef.current?.gain.setTargetAtTime(1 - wet * 0.25, now, 0.018);
      reverbWetRef.current?.gain.setTargetAtTime(wet * 0.65, now, 0.018);
    }
  };

  const setPlaybackRate = useCallback(
    (rate: number) => {
      stopFxRamp();
      const clamped = clamp(rate, 0.5, 2);
      setPlaybackRateState(clamped);
      rateRef.current = clamped;
      if (activeDeckRef.current) {
        applyPlaybackRate(activeDeckRef.current.el, clamped, !audioFxRef.current.pitchLinked);
      }
      persistPlayerState(volumeRef.current, clamped, currentTrack, true);
    },
    [currentTrack, persistPlayerState]
  );

  const setEq = useCallback((next: EqSettings) => {
    setEqState(next);
    saveEqSettings(next);
  }, []);

  const setAudioFx = useCallback((next: AudioFxSettings) => {
    stopFxRamp();
    setAudioFxState(next);
    audioFxRef.current = next;
    applyReverbImmediate(next.reverb);
    saveAudioFxSettings(next);
    if (activeDeckRef.current) {
      applyPlaybackRate(activeDeckRef.current.el, rateRef.current, !next.pitchLinked);
    }
  }, []);

  const applyVibeMode = useCallback(
    (mode: VibeMode, customTransitionMs?: number) => {
      const vp = VIBE_PRESETS[mode];
      const nextFx: AudioFxSettings = {
        mode,
        pitchLinked: vp.pitchLinked,
        reverb: vp.reverb,
      };
      const startRate = clamp(rateRef.current || 1, 0.5, 2);
      const startReverb = clamp(currentReverbValRef.current || audioFxRef.current.reverb || 0, 0, 1);
      const targetRate = vp.rate;
      const targetReverb = vp.reverb;
      const durMs = Math.max(0, Math.min(2000, customTransitionMs ?? fxTransitionMsRef.current));

      if (fxRampRafRef.current !== null) {
        cancelAnimationFrame(fxRampRafRef.current);
        fxRampRafRef.current = null;
      }

      setAudioFxState(nextFx);
      audioFxRef.current = nextFx;
      saveAudioFxSettings(nextFx);
      persistPlayerState(volumeRef.current, targetRate, currentTrack, true);

      const isHidden = typeof document !== "undefined" && document.hidden;
      const deltaSmall = Math.abs(targetRate - startRate) < 0.01 && Math.abs(targetReverb - startReverb) < 0.01;
      if (durMs <= 16 || isHidden || deltaSmall || !activeDeckRef.current) {
        setIsRampingFx(false);
        setPlaybackRateState(targetRate);
        rateRef.current = targetRate;
        applyReverbImmediate(targetReverb);
        if (activeDeckRef.current) {
          applyPlaybackRate(activeDeckRef.current.el, targetRate, !vp.pitchLinked);
        }
        return;
      }

      setIsRampingFx(true);
      const t0 = performance.now();
      let lastUiUpdate = 0;

      // Плавная S-кривая (cubic ease-out) для скорости, питча и реверба: Sped Up ↔ Обычная ↔ Slowed+
      const step = (now: number) => {
        if (typeof document !== "undefined" && document.hidden) {
          rateRef.current = targetRate;
          setPlaybackRateState(targetRate);
          applyReverbImmediate(targetReverb);
          if (activeDeckRef.current) {
            applyPlaybackRate(activeDeckRef.current.el, targetRate, !vp.pitchLinked);
          }
          fxRampRafRef.current = null;
          setIsRampingFx(false);
          return;
        }
        const raw = clamp((now - t0) / durMs, 0, 1);
        const ease = 1 - Math.pow(1 - raw, 3);
        const curR = startRate + (targetRate - startRate) * ease;
        const curRev = startReverb + (targetReverb - startReverb) * ease;
        rateRef.current = curR;
        applyReverbImmediate(curRev);
        if (activeDeckRef.current) {
          applyPlaybackRate(activeDeckRef.current.el, curR, !vp.pitchLinked);
        }
        if (now - lastUiUpdate > 38 || raw >= 1) {
          lastUiUpdate = now;
          setPlaybackRateState(Number(curR.toFixed(3)));
        }
        if (raw < 1) {
          fxRampRafRef.current = requestAnimationFrame(step);
        } else {
          fxRampRafRef.current = null;
          rateRef.current = targetRate;
          setPlaybackRateState(targetRate);
          setIsRampingFx(false);
        }
      };
      fxRampRafRef.current = requestAnimationFrame(step);
    },
    [currentTrack, persistPlayerState]
  );

  const trimMemory = useCallback(() => {
    const keepId = currentTrack?.id;
    for (const key of Array.from(prewarmCacheRef.current.keys())) {
      if (key !== keepId) prewarmCacheRef.current.delete(key);
    }
    prewarmedRef.current.clear();
    const active = activeDeckRef.current;
    corsDecksRef.current?.forEach((d) => {
      if (d !== active && d.el.paused) unloadDeck(d);
    });
    remoteDecksRef.current?.forEach((d) => {
      if (d !== active && d.el.paused) unloadDeck(d);
    });
  }, [currentTrack?.id]);

  const setLoopPointA = useCallback((sec?: number) => {
    const val = typeof sec === "number" ? sec : getCurrentTime();
    const clean = Math.max(0, Number(val.toFixed(1)));
    setLoopA(clean);
    if (loopBRef.current !== null && loopBRef.current <= clean + 0.4) setLoopB(null);
  }, [getCurrentTime]);

  const setLoopPointB = useCallback((sec?: number) => {
    const val = typeof sec === "number" ? sec : getCurrentTime();
    const clean = Math.max(0, Number(val.toFixed(1)));
    if (loopARef.current === null) setLoopA(0);
    if (clean > (loopARef.current ?? 0) + 0.4) setLoopB(clean);
  }, [getCurrentTime]);

  const clearLoop = useCallback(() => {
    setLoopA(null);
    setLoopB(null);
  }, []);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    setMuted(next);
    mutedRef.current = next;
    if (activeDeckRef.current) {
      applyDeckVolume(activeDeckRef.current, next ? 0 : volumeRef.current);
    }
  }, []);

  const setSleepMode = useCallback((mode: SleepMode) => {
    setSleepModeState(mode);
    sleepModeRef.current = mode;
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !currentTrack) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || "featMusic",
        artwork: currentTrack.coverUrl ? [{ src: currentTrack.coverUrl, sizes: "512x512" }] : [],
      });
      navigator.mediaSession.setActionHandler("play", () => void togglePlay());
      navigator.mediaSession.setActionHandler("pause", () => pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => onPrevRef.current?.());
      navigator.mediaSession.setActionHandler("nexttrack", () => onNextRef.current?.());
      navigator.mediaSession.setActionHandler("seekto", (details) => {
        if (typeof details.seekTime === "number") seek(details.seekTime);
      });
    } catch {
      // ignore
    }
  }, [currentTrack, pause, seek, togglePlay]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : currentTrack ? "paused" : "none";
    } catch {
      // ignore
    }
  }, [isPlaying, currentTrack]);

  // Синхронизация громкости и AudioContext при возвращении из свёрнутого окна
  useEffect(() => {
    const onVis = () => {
      if (document.hidden) return;
      const deck = activeDeckRef.current;
      if (!deck) return;
      if (!deck.el.paused) {
        if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
          audioCtxRef.current.resume().catch(() => {});
        }
        applyDeckVolume(deck, getEffectiveVolume());
        setCurrentTime(deck.el.currentTime || 0);
        if (Number.isFinite(deck.el.duration) && deck.el.duration > 0) {
          setDuration(deck.el.duration);
        }
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    return () => {
      if (playerStateTimerRef.current !== null) {
        window.clearTimeout(playerStateTimerRef.current);
      }
      stopFade();
      stopFxRamp();
      corsDecksRef.current?.forEach((d) => unloadDeck(d));
      remoteDecksRef.current?.forEach((d) => unloadDeck(d));
      audioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  return {
    currentTrack,
    streamKind,
    isPreview,
    isPlaying,
    isLoading,
    currentTime,
    duration,
    volume,
    muted,
    playbackRate,
    crossfadeSeconds,
    eq,
    audioFx,
    isRampingFx,
    loopA,
    loopB,
    sleepMode,
    sleepRemainingSec,
    error,
    analyserRef,
    isRealSpectrum,
    playTrack,
    prewarmTrack,
    togglePlay,
    pause,
    seek,
    getCurrentTime,
    setVolume,
    toggleMute,
    setPlaybackRate,
    setCrossfadeSeconds,
    setEq,
    setAudioFx,
    applyVibeMode,
    trimMemory,
    setLoopPointA,
    setLoopPointB,
    clearLoop,
    setSleepMode,
  };
}
