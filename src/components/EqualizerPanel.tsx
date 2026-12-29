"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Mic2,
  Drum,
  Music2,
  RotateCcw,
  SlidersHorizontal,
  Power,
  Plus,
  X,
  Save,
  Volume1,
} from "lucide-react";
import type { CustomEqPreset, EqPresetId, EqSettings, StemMixerSettings } from "@/lib/types";
import {
  DEFAULT_STEMS,
  EQ_PRESETS,
  isNeutralStems,
  loadCustomEqPresets,
  saveCustomEqPresets,
} from "@/lib/db";
import { EQ_BANDS } from "@/hooks/useAudioEngine";
import { clamp, createId } from "@/lib/utils";

interface EqualizerPanelProps {
  eq: EqSettings;
  stemMixer: StemMixerSettings;
  stemEngineMode?: "stft-worklet" | "lr4-ms";
  isActive: boolean;
  volume?: number;
  muted?: boolean;
  onChange: (next: EqSettings) => void;
  onStemChange: (next: StemMixerSettings) => void;
}

type PanelTab = "eq" | "stems";

const STEM_PRESETS: Array<{ label: string; value: Omit<StemMixerSettings, "focus"> }> = [
  { label: "Весь микс", value: { vocal: 1, drums: 1, music: 1 } },
  { label: "Только голос", value: { vocal: 1.25, drums: 0, music: 0 } },
  { label: "Голос + бит", value: { vocal: 1.05, drums: 1.05, music: 0 } },
  { label: "Без голоса", value: { vocal: 0, drums: 1.05, music: 1.1 } },
  { label: "Только бит", value: { vocal: 0, drums: 1.3, music: 0 } },
  { label: "Только музыка", value: { vocal: 0, drums: 0, music: 1.35 } },
];

const STEM_META: Array<{
  key: "vocal" | "drums" | "music";
  label: string;
  hint: string;
  icon: React.ReactNode;
}> = [
  {
    key: "vocal",
    label: "Голос",
    hint: "STFT центр · фазовая когерентность (150 Гц – 5.8 кГц)",
    icon: <Mic2 className="h-3.5 w-3.5" />,
  },
  {
    key: "drums",
    label: "Бит и бас",
    hint: "808/бочка <145 Гц + хэты >6.8 кГц + атаки ударных",
    icon: <Drum className="h-3.5 w-3.5" />,
  },
  {
    key: "music",
    label: "Музыка",
    hint: "Стерео-инструменты, пэды, вырез реверб-хвостов",
    icon: <Music2 className="h-3.5 w-3.5" />,
  },
];

// Точная RBJ peaking АЧХ — совпадает с BiquadFilterNode в Web Audio 1:1
function peakingResponseDb(
  freqHz: number,
  gainDb: number,
  q: number,
  testHz: number,
  sr = 48000
): number {
  if (Math.abs(gainDb) < 0.01) return 0;
  const w0 = (2 * Math.PI * freqHz) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  const b0 = 1 + alpha * A;
  const b1 = -2 * cos;
  const b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A;
  const a1 = -2 * cos;
  const a2 = 1 - alpha / A;

  const w = (2 * Math.PI * testHz) / sr;
  const zr1 = Math.cos(-w);
  const zi1 = Math.sin(-w);
  const zr2 = Math.cos(-2 * w);
  const zi2 = Math.sin(-2 * w);
  const nr = b0 + b1 * zr1 + b2 * zr2;
  const ni = b1 * zi1 + b2 * zi2;
  const dr = a0 + a1 * zr1 + a2 * zr2;
  const di = a1 * zi1 + a2 * zi2;
  const mag = Math.hypot(nr, ni) / Math.hypot(dr, di);
  return 20 * Math.log10(Math.max(mag, 1e-6));
}

function shelfResponseDb(
  type: "lowshelf" | "highshelf",
  freqHz: number,
  gainDb: number,
  testHz: number,
  sr = 48000
): number {
  if (Math.abs(gainDb) < 0.01) return 0;
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = (sin / 2) * Math.SQRT2;
  const sq = 2 * Math.sqrt(A) * alpha;
  const b0 =
    type === "lowshelf"
      ? A * (A + 1 - (A - 1) * cos + sq)
      : A * (A + 1 + (A - 1) * cos + sq);
  const b1 =
    type === "lowshelf"
      ? 2 * A * (A - 1 - (A + 1) * cos)
      : -2 * A * (A - 1 + (A + 1) * cos);
  const b2 =
    type === "lowshelf"
      ? A * (A + 1 - (A - 1) * cos - sq)
      : A * (A + 1 + (A - 1) * cos - sq);
  const a0 =
    type === "lowshelf" ? A + 1 + (A - 1) * cos + sq : A + 1 - (A - 1) * cos + sq;
  const a1 =
    type === "lowshelf"
      ? -2 * (A - 1 + (A + 1) * cos)
      : 2 * (A - 1 - (A + 1) * cos);
  const a2 =
    type === "lowshelf" ? A + 1 + (A - 1) * cos - sq : A + 1 - (A - 1) * cos - sq;

  const w = (2 * Math.PI * testHz) / sr;
  const zr1 = Math.cos(-w);
  const zi1 = Math.sin(-w);
  const zr2 = Math.cos(-2 * w);
  const zi2 = Math.sin(-2 * w);
  const nr = b0 + b1 * zr1 + b2 * zr2;
  const ni = b1 * zi1 + b2 * zi2;
  const dr = a0 + a1 * zr1 + a2 * zr2;
  const di = a1 * zi1 + a2 * zi2;
  const mag = Math.hypot(nr, ni) / Math.hypot(dr, di);
  return 20 * Math.log10(Math.max(mag, 1e-6));
}

function EqCurveSvg({
  gains,
  preamp,
  loudLowDb,
  loudHighDb,
  bypassed,
}: {
  gains: number[];
  preamp: number;
  loudLowDb: number;
  loudHighDb: number;
  bypassed: boolean;
}) {
  const { linePath, areaPath, zeroY, preampY } = useMemo(() => {
    const W = 500;
    const H = 90;
    const padY = 8;
    const plotH = H - padY * 2;
    const minDb = -16;
    const maxDb = 16;
    const dbToY = (db: number) => {
      const clamped = Math.max(minDb, Math.min(maxDb, db));
      return padY + ((maxDb - clamped) / (maxDb - minDb)) * plotH;
    };

    const pts: Array<{ x: number; y: number }> = [];
    const steps = 96;
    const logMin = Math.log10(20);
    const logMax = Math.log10(20000);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const f = Math.pow(10, logMin + (logMax - logMin) * t);
      let totalDb = preamp;
      for (let b = 0; b < EQ_BANDS.length; b++) {
        totalDb += peakingResponseDb(EQ_BANDS[b].freq, gains[b] || 0, Math.SQRT2, f);
      }
      if (loudLowDb > 0.05) {
        totalDb += shelfResponseDb("lowshelf", 90, loudLowDb, f);
      }
      if (loudHighDb > 0.05) {
        totalDb += shelfResponseDb("highshelf", 10000, loudHighDb, f);
      }
      pts.push({ x: t * W, y: dbToY(totalDb) });
    }

    const line = pts
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
    const zY = dbToY(0);
    const area = `${line} L${W},${zY.toFixed(1)} L0,${zY.toFixed(1)} Z`;
    return {
      linePath: line,
      areaPath: area,
      zeroY: zY,
      preampY: dbToY(preamp),
    };
  }, [gains, preamp, loudLowDb, loudHighDb]);

  return (
    <div className="relative overflow-hidden rounded-sm bg-[#0E0E0C] px-2 pt-2 pb-1 hairline-box">
      <div className="pointer-events-none absolute left-2 top-1 font-mono text-[8.5px] text-ink-muted/60">
        +15
      </div>
      <div className="pointer-events-none absolute left-2 bottom-1 font-mono text-[8.5px] text-ink-muted/60">
        −15
      </div>
      <div className="pointer-events-none absolute right-2 top-1 font-mono text-[8.5px] text-ink-muted/50">
        {bypassed ? "BYPASS · 0 dB" : "20 Hz — 20 kHz"}
      </div>
      <svg viewBox="0 0 500 90" className="h-[84px] w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="eqCurveFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={bypassed ? "#8A867E" : "#FF5A1F"} stopOpacity={bypassed ? "0.14" : "0.28"} />
            <stop offset="100%" stopColor={bypassed ? "#8A867E" : "#FF5A1F"} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line x1="0" y1="10" x2="500" y2="10" stroke="rgba(242,239,233,0.06)" strokeWidth="1" />
        <line x1="0" y1={zeroY} x2="500" y2={zeroY} stroke="rgba(242,239,233,0.18)" strokeWidth="1" />
        <line x1="0" y1="80" x2="500" y2="80" stroke="rgba(242,239,233,0.06)" strokeWidth="1" />
        {!bypassed && Math.abs(preamp) > 0.2 && (
          <line
            x1="0"
            y1={preampY}
            x2="500"
            y2={preampY}
            stroke="rgba(242,239,233,0.28)"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}
        <path d={areaPath} fill="url(#eqCurveFill)" />
        <path
          d={linePath}
          fill="none"
          stroke={bypassed ? "rgba(138,134,126,0.55)" : "#FF5A1F"}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeDasharray={bypassed ? "5 4" : undefined}
        />
      </svg>
    </div>
  );
}

export function EqualizerPanel({
  eq,
  stemMixer,
  stemEngineMode = "lr4-ms",
  isActive,
  volume = 0.82,
  muted = false,
  onChange,
  onStemChange,
}: EqualizerPanelProps) {
  const [tab, setTab] = useState<PanelTab>("eq");
  const [customPresets, setCustomPresets] = useState<CustomEqPreset[]>([]);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");

  useEffect(() => {
    setCustomPresets(loadCustomEqPresets());
  }, []);

  const bypassed = Boolean(eq.bypass);
  const autoPreamp = Boolean(eq.autoPreamp);
  const loudness = Boolean(eq.loudness);
  const stereoWidth = clamp(eq.stereoWidth ?? 1, 0, 2);

  const quietness = clamp(1 - (muted ? 0 : volume), 0, 1);
  const loudLowDb = loudness ? 2.0 + quietness * 5.0 : 0;
  const loudHighDb = loudness ? 1.0 + quietness * 3.0 : 0;
  const maxPeak = Math.max(
    0,
    ...eq.gains.map((g) => (Number.isFinite(g) ? g : 0)),
    loudLowDb * 0.55,
    loudHighDb * 0.55
  );
  const effectivePreamp = autoPreamp ? -clamp(maxPeak, 0, 12) : clamp(eq.preamp, -12, 12);

  const applyPreset = (presetId: EqPresetId) => {
    const p = EQ_PRESETS[presetId];
    onChange({
      ...eq,
      preset: presetId,
      preamp: p.preamp,
      gains: [...p.gains] as EqSettings["gains"],
      bypass: false,
    });
  };

  const applyCustomPreset = (preset: CustomEqPreset) => {
    onChange({
      ...eq,
      preset: preset.id,
      preamp: preset.preamp,
      gains: [...preset.gains] as EqSettings["gains"],
      stereoWidth: preset.stereoWidth ?? 1,
      loudness: Boolean(preset.loudness),
      bypass: false,
    });
  };

  const handleSaveCustomPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = presetName.trim().slice(0, 28);
    if (!cleaned) return;
    const item: CustomEqPreset = {
      id: createId("eq"),
      label: cleaned,
      preamp: eq.preamp,
      gains: [...eq.gains] as EqSettings["gains"],
      stereoWidth,
      loudness,
    };
    const next = [item, ...customPresets.filter((p) => p.label.toLowerCase() !== cleaned.toLowerCase())].slice(0, 24);
    setCustomPresets(next);
    saveCustomEqPresets(next);
    onChange({ ...eq, preset: item.id });
    setPresetName("");
    setSavingPreset(false);
  };

  const handleDeleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    saveCustomEqPresets(next);
    if (eq.preset === id) onChange({ ...eq, preset: "custom" });
  };

  const setBand = (idx: number, val: number) => {
    const next = [...eq.gains] as EqSettings["gains"];
    next[idx] = val;
    onChange({ ...eq, preset: "custom", gains: next });
  };

  const neutral = isNeutralStems(stemMixer);
  const focus = stemMixer.focus ?? 0.52;
  const eqModified =
    Math.abs(eq.preamp) > 0.05 ||
    eq.gains.some((g) => Math.abs(g) > 0.05) ||
    loudness ||
    Math.abs(stereoWidth - 1) > 0.02;

  const toggleSolo = (key: "vocal" | "drums" | "music") => {
    const isAlreadySolo =
      stemMixer[key] > 0.1 &&
      STEM_META.every((m) => m.key === key || stemMixer[m.key] < 0.05);
    if (isAlreadySolo) {
      onStemChange({ ...DEFAULT_STEMS, focus });
      return;
    }
    onStemChange({
      vocal: key === "vocal" ? 1.25 : 0,
      drums: key === "drums" ? 1.3 : 0,
      music: key === "music" ? 1.35 : 0,
      focus,
    });
  };

  const toggleMute = (key: "vocal" | "drums" | "music") => {
    onStemChange({
      ...stemMixer,
      [key]: stemMixer[key] < 0.05 ? 1 : 0,
    });
  };

  return (
    <div className="space-y-4">
      {/* Переключатель: Эквалайзер (основной) / Стем DSP (дополнительный) */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex rounded-sm bg-bg p-0.5 hairline-box">
          {(
            [
              { id: "eq", label: "Эквалайзер" },
              { id: "stems", label: "Стем (DSP)" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative rounded-sm px-3.5 py-1 text-[12px] font-medium transition-colors ${
                tab === item.id ? "text-ink" : "text-ink-muted hover:text-ink"
              }`}
            >
              {tab === item.id && (
                <motion.span
                  layoutId="eqSubTabPill"
                  transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-sm bg-surface-elevated hairline-box"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1.5">
                {item.label}
                {item.id === "stems" && !neutral && (
                  <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                )}
              </span>
            </button>
          ))}
        </div>

        <span
          className={`rounded-sm px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] hairline-box ${
            !isActive
              ? "text-ink-muted"
              : bypassed && tab === "eq"
              ? "text-ink-muted"
              : "text-accent border-accent/40 bg-accent/[0.08]"
          }`}
        >
          {!isActive
            ? "ДЛЯ FULL / LOCAL"
            : tab === "eq"
            ? bypassed
              ? "BYPASS"
              : "Q 1.414 · LIMITER"
            : stemEngineMode === "stft-worklet"
            ? "STFT WORKLET"
            : "LR4 M/S"}
        </span>
      </div>

      <AnimatePresence mode="wait">
        {tab === "eq" ? (
          <motion.div
            key="eq-main"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3.5"
          >
            {/* Панель A/B Bypass + Сброс + Пресеты */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onChange({ ...eq, bypass: !bypassed })}
                  className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] hairline-box transition-colors ${
                    bypassed
                      ? "bg-bg text-ink-muted hover:text-ink"
                      : "bg-accent text-ink border-accent"
                  }`}
                  title="A/B сравнение (мгновенно отключает/включает EQ без сброса полос)"
                >
                  <Power className="h-3 w-3" />
                  {bypassed ? "Байпас (Выкл)" : "Активен (Вкл)"}
                </button>
                {eqModified && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...eq,
                        preset: "flat",
                        preamp: 0,
                        gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                        loudness: false,
                        stereoWidth: 1,
                        bypass: false,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-1 font-mono text-[9.5px] text-ink-muted hairline-box hover:text-ink"
                    title="Сбросить эквалайзер, Loudness и ширину стерео"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Сброс
                  </button>
                )}
              </div>

              {!savingPreset ? (
                <button
                  type="button"
                  onClick={() => setSavingPreset(true)}
                  className="inline-flex items-center gap-1 rounded-sm bg-bg px-2 py-1 font-mono text-[9.5px] text-ink-muted hairline-box hover:text-ink hover:border-hairline-strong"
                >
                  <Plus className="h-3 w-3 text-accent" />
                  Сохранить пресет
                </button>
              ) : (
                <form onSubmit={handleSaveCustomPreset} className="flex items-center gap-1">
                  <input
                    autoFocus
                    type="text"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Название пресета"
                    maxLength={28}
                    className="w-36 rounded-sm bg-bg px-2 py-0.5 text-[11px] text-ink hairline-box focus:outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    className="flex h-6 w-6 items-center justify-center rounded-sm bg-accent text-ink"
                    title="Сохранить"
                  >
                    <Save className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSavingPreset(false);
                      setPresetName("");
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-sm bg-bg text-ink-muted hairline-box hover:text-ink"
                    title="Отмена"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </form>
              )}
            </div>

            {/* 10 встроенных пресетов + пользовательские */}
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(EQ_PRESETS) as EqPresetId[]).map((id) => {
                const p = EQ_PRESETS[id];
                const active =
                  eq.preset === id &&
                  p.gains.every((g, i) => Math.abs(g - (eq.gains[i] ?? 0)) < 0.05);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => applyPreset(id)}
                    className={`rounded-sm px-2 py-1 text-[10.5px] hairline-box transition-colors ${
                      active
                        ? "bg-accent text-ink border-accent"
                        : "bg-bg text-ink-muted hover:text-ink"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}

              {customPresets.map((cp) => {
                const active = eq.preset === cp.id;
                return (
                  <div
                    key={cp.id}
                    className={`inline-flex items-center rounded-sm hairline-box overflow-hidden ${
                      active ? "bg-accent/15 border-accent/60" : "bg-bg"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyCustomPreset(cp)}
                      className={`px-2 py-1 text-[10.5px] transition-colors ${
                        active ? "text-accent font-medium" : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {cp.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomPreset(cp.id)}
                      className="pr-1.5 text-ink-muted/60 hover:text-accent"
                      title="Удалить пресет"
                      aria-label={`Удалить пресет ${cp.label}`}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="space-y-3 rounded-md bg-bg p-3.5 hairline-box">
              {/* Живая кривая АЧХ */}
              <EqCurveSvg
                gains={eq.gains}
                preamp={effectivePreamp}
                loudLowDb={loudLowDb}
                loudHighDb={loudHighDb}
                bypassed={bypassed}
              />

              {/* Auto-Preamp + Loudness ISO 226 + Ширина стерео (как в Wavelet / Poweramp) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({ ...eq, autoPreamp: !autoPreamp })}
                  className={`flex items-center justify-between rounded-sm px-2.5 py-2 text-left hairline-box transition-colors ${
                    autoPreamp
                      ? "bg-accent/[0.1] border-accent/40 text-ink"
                      : "bg-surface/60 text-ink-muted hover:text-ink"
                  }`}
                >
                  <span className="text-[11px] font-medium">Auto-Preamp</span>
                  <span className="font-mono text-[9.5px] tabular-mono text-accent">
                    {autoPreamp ? `${effectivePreamp.toFixed(1)} дБ` : "ВЫКЛ"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onChange({ ...eq, loudness: !loudness })}
                  className={`flex items-center justify-between rounded-sm px-2.5 py-2 text-left hairline-box transition-colors ${
                    loudness
                      ? "bg-accent/[0.1] border-accent/40 text-ink"
                      : "bg-surface/60 text-ink-muted hover:text-ink"
                  }`}
                  title="Тонкомпенсация ISO 226: усиливает бас и воздух на низкой громкости"
                >
                  <span className="text-[11px] font-medium inline-flex items-center gap-1">
                    <Volume1 className="h-3 w-3 text-accent" />
                    Loudness (ISO 226)
                  </span>
                  <span className="font-mono text-[9.5px] tabular-mono text-accent">
                    {loudness ? `+${loudLowDb.toFixed(1)} / +${loudHighDb.toFixed(1)}` : "ВЫКЛ"}
                  </span>
                </button>
              </div>

              {/* Preamp (ручной или авто-индикация) */}
              <div className="flex items-center gap-3 px-1">
                <span className="w-20 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-muted">
                  Preamp
                </span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  disabled={autoPreamp}
                  value={autoPreamp ? effectivePreamp : eq.preamp}
                  onDoubleClick={() => !autoPreamp && onChange({ ...eq, preamp: 0 })}
                  onChange={(e) => onChange({ ...eq, preamp: Number(e.target.value) })}
                  style={{
                    ["--fill" as string]: `${Math.round((((autoPreamp ? effectivePreamp : eq.preamp) + 12) / 24) * 100)}%`,
                    ["--thumb-color" as string]: autoPreamp ? "#FF5A1F" : "#F2EFE9",
                  }}
                  className="braun-mini flex-1 disabled:opacity-70"
                  aria-label="Предусиление (Preamp)"
                />
                <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-mono text-ink">
                  {effectivePreamp > 0
                    ? `+${effectivePreamp.toFixed(1)}`
                    : effectivePreamp.toFixed(1)}{" "}
                  дБ
                </span>
              </div>

              {/* Ширина стерео (M/S матрица) */}
              <div className="flex items-center gap-3 px-1">
                <span className="w-20 shrink-0 font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-muted">
                  Стереобаза
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={stereoWidth}
                  onDoubleClick={() => onChange({ ...eq, stereoWidth: 1 })}
                  onChange={(e) => onChange({ ...eq, stereoWidth: Number(e.target.value) })}
                  style={{
                    ["--fill" as string]: `${Math.round((stereoWidth / 2) * 100)}%`,
                    ["--thumb-color" as string]: Math.abs(stereoWidth - 1) > 0.03 ? "#FF5A1F" : "#F2EFE9",
                  }}
                  className="braun-mini flex-1"
                  aria-label="Ширина стереобазы"
                />
                <span className="w-14 shrink-0 text-right font-mono text-[10px] tabular-mono text-ink">
                  {stereoWidth <= 0.02 ? "МОНО" : `${Math.round(stereoWidth * 100)}%`}
                </span>
              </div>

              {/* 10 вертикальных октавных полос */}
              <div
                className={`grid grid-cols-10 gap-1 pt-2 transition-opacity ${
                  bypassed ? "opacity-45" : "opacity-100"
                }`}
              >
                {EQ_BANDS.map((band, idx) => {
                  const val = eq.gains[idx] ?? 0;
                  const formatted = Number.isInteger(val) ? val.toFixed(0) : val.toFixed(1);
                  return (
                    <div key={band.freq} className="flex flex-col items-center gap-1.5 min-w-0">
                      <span className="font-mono text-[9px] tabular-mono text-ink">
                        {val > 0 ? `+${formatted}` : formatted}
                      </span>
                      <div className="relative flex h-[132px] w-6 items-center justify-center">
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={0.5}
                          value={val}
                          onDoubleClick={() => setBand(idx, 0)}
                          onChange={(e) => setBand(idx, Number(e.target.value))}
                          className="braun-mini -rotate-90 origin-center shrink-0"
                          style={{
                            width: 118,
                            minWidth: 118,
                            ["--fill" as string]: `${Math.round(((val + 15) / 30) * 100)}%`,
                            ["--thumb-color" as string]: bypassed ? "#8A867E" : "#FF5A1F",
                          }}
                          aria-label={`${band.label} Hz`}
                        />
                      </div>
                      <span className="font-mono text-[9px] text-ink-muted">{band.label}</span>
                    </div>
                  );
                })}
              </div>

              <p className="text-[10px] text-ink-muted/75 text-center">
                Двойной клик по ползунку сбрасывает значение · Встроен brickwall-лимитер (−1 dB)
              </p>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="eq-stems"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-3.5 rounded-md bg-bg p-4 hairline-box"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic2 className="h-4 w-4 text-accent" />
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink">
                  Разделение дорожек (DSP в реальном времени)
                </span>
              </div>
              {!neutral && (
                <button
                  type="button"
                  onClick={() => onStemChange({ ...DEFAULT_STEMS, focus })}
                  className="inline-flex items-center gap-1 rounded-sm bg-surface px-2 py-0.5 font-mono text-[9px] text-ink-muted hairline-box hover:text-ink"
                  title="Сбросить на 100%"
                >
                  <RotateCcw className="h-2.5 w-2.5" />
                  Сброс
                </button>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-ink-muted/85 rounded-sm bg-surface/50 px-3 py-2 hairline-box">
              Работает через браузерный фазовый STFT-анализ (без серверов и нейросетей): лучше всего
              режет/выделяет голос в стерео-миксах. На моно-записях и плотном ревербе эффект мягче.
            </p>

            {/* Быстрые пресеты */}
            <div className="flex flex-wrap gap-1.5">
              {STEM_PRESETS.map((p) => {
                const active =
                  Math.abs(stemMixer.vocal - p.value.vocal) < 0.04 &&
                  Math.abs(stemMixer.drums - p.value.drums) < 0.04 &&
                  Math.abs(stemMixer.music - p.value.music) < 0.04;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => onStemChange({ ...p.value, focus })}
                    className={`rounded-sm px-2.5 py-1 text-[11px] hairline-box transition-colors ${
                      active
                        ? "bg-accent text-ink border-accent"
                        : "bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* 3 дорожки с Solo / Mute */}
            <div className="space-y-2.5">
              {STEM_META.map((stem) => {
                const val = stemMixer[stem.key];
                const pct = Math.round(val * 100);
                const isMuted = val < 0.05;
                const soloed =
                  !isMuted && STEM_META.every((m) => m.key === stem.key || stemMixer[m.key] < 0.05);

                return (
                  <div
                    key={stem.key}
                    className="rounded-sm bg-surface/70 px-3 py-2 hairline-box space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={isMuted ? "text-ink-muted/40" : "text-accent"}>
                          {stem.icon}
                        </span>
                        <div className="min-w-0">
                          <div
                            className={`text-[12.5px] font-medium ${
                              isMuted ? "text-ink-muted" : "text-ink"
                            }`}
                          >
                            {stem.label}
                          </div>
                          <div className="text-[10px] text-ink-muted/80 truncate">{stem.hint}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="w-10 text-right font-mono text-[10.5px] tabular-mono text-ink">
                          {pct}%
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSolo(stem.key)}
                          className={`h-6 w-6 rounded-sm font-mono text-[10px] font-semibold hairline-box transition-colors ${
                            soloed
                              ? "bg-accent text-ink border-accent"
                              : "bg-bg text-ink-muted hover:text-ink"
                          }`}
                          title={`Только ${stem.label.toLowerCase()} (Solo)`}
                        >
                          S
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleMute(stem.key)}
                          className={`h-6 w-6 rounded-sm font-mono text-[10px] font-semibold hairline-box transition-colors ${
                            isMuted
                              ? "bg-ink text-bg border-ink"
                              : "bg-bg text-ink-muted hover:text-ink"
                          }`}
                          title={`Выключить ${stem.label.toLowerCase()} (Mute)`}
                        >
                          M
                        </button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={val}
                      onDoubleClick={() => onStemChange({ ...stemMixer, [stem.key]: 1 })}
                      onChange={(e) =>
                        onStemChange({ ...stemMixer, [stem.key]: Number(e.target.value) })
                      }
                      style={{
                        ["--fill" as string]: `${Math.round((val / 1.5) * 100)}%`,
                        ["--thumb-color" as string]: isMuted ? "#8A867E" : "#FF5A1F",
                      }}
                      className="braun-mini"
                      aria-label={stem.label}
                    />
                  </div>
                );
              })}
            </div>

            {/* Регулятор фокуса центра */}
            <div className="rounded-sm bg-surface/50 px-3 py-2 hairline-box space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-ink-muted">
                  <SlidersHorizontal className="h-3 w-3 text-accent" />
                  Фокус центра (ширина захвата вокала)
                </span>
                <span className="font-mono text-[10.5px] tabular-mono text-ink">
                  {Math.round(focus * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.2}
                max={0.95}
                step={0.01}
                value={focus}
                onDoubleClick={() => onStemChange({ ...stemMixer, focus: 0.52 })}
                onChange={(e) => onStemChange({ ...stemMixer, focus: Number(e.target.value) })}
                style={{
                  ["--fill" as string]: `${Math.round(((focus - 0.2) / 0.75) * 100)}%`,
                  ["--thumb-color" as string]: "#FF5A1F",
                }}
                className="braun-mini"
                aria-label="Фокус центра"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
