"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  RotateCcw,
  Power,
  Plus,
  X,
  Save,
  Volume1,
} from "lucide-react";
import type { CustomEqPreset, EqPresetId, EqSettings } from "@/lib/types";
import {
  EQ_PRESETS,
  loadCustomEqPresets,
  saveCustomEqPresets,
} from "@/lib/db";
import { EQ_BANDS } from "@/hooks/useAudioEngine";
import { clamp, createId } from "@/lib/utils";

interface EqualizerPanelProps {
  eq: EqSettings;
  isActive: boolean;
  volume?: number;
  muted?: boolean;
  onChange: (next: EqSettings) => void;
}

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
            <stop offset="0%" stopColor={bypassed ? "#8A867E" : "var(--accent)"} stopOpacity={bypassed ? "0.14" : "0.28"} />
            <stop offset="100%" stopColor={bypassed ? "#8A867E" : "var(--accent)"} stopOpacity="0.02" />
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
          stroke={bypassed ? "rgba(138,134,126,0.55)" : "var(--accent)"}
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
  isActive,
  volume = 0.82,
  muted = false,
  onChange,
}: EqualizerPanelProps) {
  const [customPresets, setCustomPresets] = useState<CustomEqPreset[]>([]);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [activeSlot, setActiveSlot] = useState<"A" | "B">("A");
  const [slotA, setSlotA] = useState<EqSettings>(() => eq);
  const [slotB, setSlotB] = useState<EqSettings>(() => ({
    ...eq,
    preset: "bass",
    preamp: EQ_PRESETS.bass.preamp,
    gains: [...EQ_PRESETS.bass.gains] as EqSettings["gains"],
  }));

  useEffect(() => {
    setCustomPresets(loadCustomEqPresets());
  }, []);

  const bypassed = Boolean(eq.bypass);
  const autoPreamp = Boolean(eq.autoPreamp);
  const loudness = Boolean(eq.loudness);
  const subCut = Boolean(eq.subCut);
  const stereoWidth = clamp(eq.stereoWidth ?? 1, 0, 2);

  const switchSlot = (target: "A" | "B") => {
    if (target === activeSlot) return;
    if (activeSlot === "A") {
      setSlotA(eq);
      setActiveSlot("B");
      onChange({ ...slotB, bypass: false });
    } else {
      setSlotB(eq);
      setActiveSlot("A");
      onChange({ ...slotA, bypass: false });
    }
  };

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
      subCut: Boolean(preset.subCut),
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
      subCut,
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

  const eqModified =
    Math.abs(eq.preamp) > 0.05 ||
    eq.gains.some((g) => Math.abs(g) > 0.05) ||
    loudness ||
    subCut ||
    Math.abs(stereoWidth - 1) > 0.02;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="inline-flex items-center gap-1 rounded-sm bg-bg p-0.5 hairline-box">
          {(["A", "B"] as const).map((slot) => (
            <button
              key={slot}
              type="button"
              onClick={() => switchSlot(slot)}
              className={`rounded-sm px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
                activeSlot === slot
                  ? "bg-surface-elevated text-accent hairline-box"
                  : "text-ink-muted hover:text-ink"
              }`}
              title={`Мгновенное A/B сравнение: слот ${slot}`}
            >
              Слот {slot}
            </button>
          ))}
        </div>

        <span
          className={`rounded-sm px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] hairline-box ${
            !isActive || bypassed
              ? "text-ink-muted"
              : "text-accent border-accent/40 bg-accent/[0.08]"
          }`}
        >
          {!isActive ? "ДЛЯ FULL / LOCAL" : bypassed ? "BYPASS" : "10-BAND ISO · LIMITER −1 dB"}
        </span>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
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
                        subCut: false,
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

              {/* Auto-Preamp + Loudness ISO 226 + Sub-Cut 30 Гц */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                    Loudness
                  </span>
                  <span className="font-mono text-[9.5px] tabular-mono text-accent">
                    {loudness ? `+${loudLowDb.toFixed(1)}/${loudHighDb.toFixed(1)}` : "ВЫКЛ"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onChange({ ...eq, subCut: !subCut })}
                  className={`flex items-center justify-between rounded-sm px-2.5 py-2 text-left hairline-box transition-colors ${
                    subCut
                      ? "bg-accent/[0.1] border-accent/40 text-ink"
                      : "bg-surface/60 text-ink-muted hover:text-ink"
                  }`}
                  title="Фильтр высоких частот 32 Гц: убирает лишний инфразвук и хрип на динамиках"
                >
                  <span className="text-[11px] font-medium">Sub-Cut</span>
                  <span className="font-mono text-[9.5px] tabular-mono text-accent">
                    {subCut ? "32 Гц" : "ВЫКЛ"}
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
                    ["--thumb-color" as string]: autoPreamp ? "var(--accent)" : "#F2EFE9",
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
                    ["--thumb-color" as string]: Math.abs(stereoWidth - 1) > 0.03 ? "var(--accent)" : "#F2EFE9",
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
                      <div className="relative h-[132px] w-full overflow-hidden">
                        <input
                          type="range"
                          min={-15}
                          max={15}
                          step={0.5}
                          value={val}
                          onDoubleClick={() => setBand(idx, 0)}
                          onChange={(e) => setBand(idx, Number(e.target.value))}
                          className="braun-mini absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 origin-center"
                          style={{
                            width: 116,
                            ["--fill" as string]: `${Math.round(((val + 15) / 30) * 100)}%`,
                            ["--thumb-color" as string]: bypassed ? "#8A867E" : "var(--accent)",
                          }}
                          aria-label={`${band.label} Hz`}
                        />
                      </div>
                      <span className="font-mono text-[9px] text-ink-muted">{band.label}</span>
                    </div>
                  );
                })}
              </div>

              <p className="text-[10px] text-ink-muted/75 text-center pb-2">
                Двойной клик сбрасывает полосу · Слот A / B для мгновенного сравнения · Лимитер −1 dB
              </p>
            </div>
      </motion.div>
    </div>
  );
}
