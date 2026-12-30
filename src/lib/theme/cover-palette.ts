import { FastAverageColor } from "fast-average-color";
import { colord, extend } from "colord";
import a11yPlugin from "colord/plugins/a11y";
import type { ThemeIntensity } from "@/lib/types";

extend([a11yPlugin]);

export interface CoverThemePalette {
  hex: string;
  r: number;
  g: number;
  b: number;
  onAccent: string;
  isFallback: boolean;
}

export const DEFAULT_ACCENT: CoverThemePalette = {
  hex: "#FF5A1F",
  r: 255,
  g: 90,
  b: 31,
  onAccent: "#121210",
  isFallback: true,
};

const PALETTE_CACHE = new Map<string, CoverThemePalette>();
const PALETTE_CACHE_MAX = 48;
let facInstance: FastAverageColor | null = null;
let morphRafId: number | null = null;
let currentRgb: [number, number, number] = [255, 90, 31];

function getFac(): FastAverageColor {
  if (!facInstance) facInstance = new FastAverageColor();
  return facInstance;
}

function tuneAccentFromRgb(r: number, g: number, b: number, intensity: ThemeIntensity): CoverThemePalette {
  const base = colord({ r, g, b });
  const hsl = base.toHsl();
  // Pure grey/black/white covers fall back cleanly to signature Braun orange
  if (hsl.s < 9 || hsl.l < 7 || hsl.l > 96) {
    return DEFAULT_ACCENT;
  }

  const minSat = intensity === "vivid" ? 64 : intensity === "soft" ? 42 : 54;
  const maxSat = intensity === "vivid" ? 92 : intensity === "soft" ? 66 : 80;
  const targetL = intensity === "vivid" ? 58 : intensity === "soft" ? 60 : 57;

  const tuned = colord({
    h: hsl.h,
    s: Math.max(minSat, Math.min(maxSat, hsl.s)),
    l: Math.max(50, Math.min(68, (hsl.l + targetL) * 0.5)),
  });
  const rgb = tuned.toRgb();
  const hex = tuned.toHex().toUpperCase();
  const darkInkContrast = colord(hex).contrast("#121210");
  const onAccent = darkInkContrast >= 4.2 ? "#121210" : "#F2EFE9";

  return {
    hex,
    r: rgb.r,
    g: rgb.g,
    b: rgb.b,
    onAccent,
    isFallback: false,
  };
}

export function paletteFromHex(hex: string): CoverThemePalette {
  const c = colord(hex);
  if (!c.isValid()) return DEFAULT_ACCENT;
  const rgb = c.toRgb();
  return {
    hex: c.toHex().toUpperCase(),
    r: rgb.r,
    g: rgb.g,
    b: rgb.b,
    onAccent: c.contrast("#121210") >= 4.2 ? "#121210" : "#F2EFE9",
    isFallback: false,
  };
}

export async function extractCoverPalette(
  coverUrl: string | undefined,
  intensity: ThemeIntensity = "balanced"
): Promise<CoverThemePalette> {
  if (typeof window === "undefined" || !coverUrl) return DEFAULT_ACCENT;
  const cacheKey = `${intensity}::${coverUrl}`;
  const cached = PALETTE_CACHE.get(cacheKey);
  if (cached) return cached;

  const src = coverUrl.startsWith("http")
    ? `/api/cover?url=${encodeURIComponent(coverUrl)}`
    : coverUrl;

  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      const tm = window.setTimeout(() => reject(new Error("timeout")), 4500);
      img.onload = () => {
        window.clearTimeout(tm);
        resolve();
      };
      img.onerror = () => {
        window.clearTimeout(tm);
        reject(new Error("img error"));
      };
      img.src = src;
    });

    // Small 24x24 dominant sampling keeps RAM tiny
    const result = getFac().getColor(img, {
      algorithm: "dominant",
      mode: "speed",
      step: 4,
      ignoredColor: [
        [255, 255, 255, 255, 28],
        [0, 0, 0, 255, 28],
      ],
    });
    const palette = tuneAccentFromRgb(result.value[0], result.value[1], result.value[2], intensity);
    if (PALETTE_CACHE.size >= PALETTE_CACHE_MAX) {
      const oldest = PALETTE_CACHE.keys().next().value;
      if (oldest !== undefined) PALETTE_CACHE.delete(oldest);
    }
    PALETTE_CACHE.set(cacheKey, palette);
    return palette;
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function trimPaletteCache(): void {
  PALETTE_CACHE.clear();
}

export function applyThemePalette(
  palette: CoverThemePalette,
  intensity: ThemeIntensity = "balanced",
  durationMs = 520
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const alphaA = intensity === "vivid" ? 0.22 : intensity === "soft" ? 0.08 : 0.14;
  const alphaB = intensity === "vivid" ? 0.12 : intensity === "soft" ? 0.04 : 0.07;
  const surfAlpha = intensity === "vivid" ? 0.075 : intensity === "soft" ? 0.02 : 0.04;

  const commit = (r: number, g: number, b: number) => {
    const ri = Math.round(r);
    const gi = Math.round(g);
    const bi = Math.round(b);
    const hex = colord({ r: ri, g: gi, b: bi }).toHex();
    root.style.setProperty("--accent", hex);
    root.style.setProperty("--accent-rgb", `${ri} ${gi} ${bi}`);
    root.style.setProperty("--tint-rgb", `${ri}, ${gi}, ${bi}`);
    root.style.setProperty("--cover-bg-a", `rgba(${ri}, ${gi}, ${bi}, ${alphaA})`);
    root.style.setProperty("--cover-bg-b", `rgba(${ri}, ${gi}, ${bi}, ${alphaB})`);
    root.style.setProperty("--surface-tint", `rgba(${ri}, ${gi}, ${bi}, ${surfAlpha})`);
    root.style.setProperty("--on-accent", palette.onAccent);
    currentRgb = [ri, gi, bi];
  };

  if (morphRafId !== null) {
    cancelAnimationFrame(morphRafId);
    morphRafId = null;
  }
  if (durationMs <= 16 || document.hidden) {
    commit(palette.r, palette.g, palette.b);
    return;
  }

  const [sr, sg, sb] = currentRgb;
  const [tr, tg, tb] = [palette.r, palette.g, palette.b];
  if (sr === tr && sg === tg && sb === tb) {
    commit(tr, tg, tb);
    return;
  }

  const t0 = performance.now();
  const step = (now: number) => {
    const raw = Math.min(1, (now - t0) / durationMs);
    const ease = 1 - Math.pow(1 - raw, 3);
    commit(sr + (tr - sr) * ease, sg + (tg - sg) * ease, sb + (tb - sb) * ease);
    if (raw < 1) {
      morphRafId = requestAnimationFrame(step);
    } else {
      morphRafId = null;
    }
  };
  morphRafId = requestAnimationFrame(step);
}
