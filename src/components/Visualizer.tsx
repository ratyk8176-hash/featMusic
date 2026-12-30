"use client";

import { useEffect, useRef } from "react";

interface VisualizerProps {
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  isPlaying: boolean;
  isRealSpectrum: boolean;
  energy?: number;
  bpm?: number;
}

/**
 * Минималистичный визуализатор в духе шкал Braun Hi-Fi.
 * Для локальных и /api/stream потоков использует реальный FFT AnalyserNode;
 * для удалённых потоков без CORS рисует спокойную гармоническую осцилляцию в такт BPM.
 */
export function Visualizer({
  analyserRef,
  isPlaying,
  isRealSpectrum,
  energy = 0.5,
  bpm = 104,
}: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const bars = 24;
    const dataArray = new Uint8Array(64);
    const smoothed = new Float32Array(bars);
    let rafId = 0;

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 72;
      const h = canvas.clientHeight || 22;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, w, h);

      let hasRealData = false;
      const analyser = analyserRef.current;
      if (isPlaying && isRealSpectrum && analyser) {
        analyser.getByteFrequencyData(dataArray);
        for (let k = 0; k < 20; k++) {
          if (dataArray[k] > 2) {
            hasRealData = true;
            break;
          }
        }
      }

      const gap = 1.5;
      const barW = Math.max(1.5, (w - gap * (bars - 1)) / bars);
      const beatHz = Math.max(0.8, bpm / 60);
      const t = now / 1000;

      const accentCss =
        getComputedStyle(canvas).getPropertyValue("--accent").trim() || "#FF5A1F";
      let settled = !isPlaying;
      for (let i = 0; i < bars; i++) {
        let target = 0.08;
        if (isPlaying) {
          if (hasRealData) {
            const bin = Math.floor((i / bars) * 42);
            target = Math.max(0.1, dataArray[bin] / 255);
          } else {
            const waveA = Math.sin(t * beatHz * Math.PI + i * 0.48) * 0.5 + 0.5;
            const waveB = Math.cos(t * beatHz * 0.62 * Math.PI - i * 0.31) * 0.5 + 0.5;
            const envelope = 0.45 + 0.55 * Math.sin((i / (bars - 1)) * Math.PI);
            target = Math.max(0.1, (0.22 + energy * 0.62) * (0.38 * waveA + 0.62 * waveB) * envelope);
          }
        }

        smoothed[i] = smoothed[i] + (target - smoothed[i]) * (isPlaying ? 0.24 : 0.16);
        if (!isPlaying && Math.abs(smoothed[i] - 0.08) > 0.005) {
          settled = false;
        }
        const bh = Math.max(2, smoothed[i] * h);
        const x = i * (barW + gap);
        const y = h - bh;

        ctx.fillStyle = isPlaying
          ? smoothed[i] > 0.62
            ? accentCss
            : "rgba(242, 239, 233, 0.72)"
          : "rgba(242, 239, 233, 0.2)";
        ctx.fillRect(x, y, barW, bh);
      }

      ctx.restore();
      if (!settled) {
        rafId = requestAnimationFrame(draw);
      } else {
        rafId = 0;
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [analyserRef, isPlaying, isRealSpectrum, energy, bpm]);

  return (
    <canvas
      ref={canvasRef}
      className="h-[22px] w-[72px] shrink-0"
      aria-hidden="true"
    />
  );
}
