import type { StemMixerSettings } from "../types";

export interface StemMixerGraph {
  input: GainNode;
  output: GainNode;
  mode: "stft-worklet" | "lr4-ms";
  apply: (settings: StemMixerSettings, currentTime: number) => void;
  attachWorklet: (ctx: AudioContext) => Promise<boolean>;
}

function chainBiquad(
  ctx: AudioContext,
  source: AudioNode,
  type: BiquadFilterType,
  frequency: number,
  q: number,
  stages: number
): AudioNode {
  let node: AudioNode = source;
  for (let i = 0; i < stages; i++) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    node.connect(f);
    node = f;
  }
  return node;
}

/**
 * Профессиональный 3-дорожечный стем-микшер без загрузок нейросетей:
 * - Основной движок: AudioWorklet STFT Azimuth/Center-Pan Masking (как ADRess / Audition Center Channel Extractor)
 *   с детектором транзиентов для сохранения ударных и темпоральным сглаживанием без "бульканья".
 * - Мгновенный fallback на крутой LR4 (24 дБ/окт) + M/S граф, если браузер не поддерживает AudioWorklet.
 */
export function createStemMixer(ctx: AudioContext): StemMixerGraph {
  const input = ctx.createGain();
  const output = ctx.createGain();

  // --- Fallback граф: LR4 (24 дБ/окт) + M/S с вырезом стерео-реверба ---
  const dryGain = ctx.createGain();
  dryGain.gain.value = 1;
  input.connect(dryGain);
  dryGain.connect(output);

  const wetMaster = ctx.createGain();
  wetMaster.gain.value = 0;
  wetMaster.connect(output);

  const splitter = ctx.createChannelSplitter(2);
  input.connect(splitter);

  const midSum = ctx.createGain();
  midSum.gain.value = 0.5;
  splitter.connect(midSum, 0);
  splitter.connect(midSum, 1);

  const sideSum = ctx.createGain();
  sideSum.gain.value = 0.5;
  const invR = ctx.createGain();
  invR.gain.value = -1;
  splitter.connect(sideSum, 0);
  splitter.connect(invR, 1);
  invR.connect(sideSum);

  const lrQ = Math.SQRT1_2;
  const vBandLow = chainBiquad(ctx, midSum, "highpass", 210, lrQ, 2);
  const vBandHigh = chainBiquad(ctx, vBandLow, "lowpass", 3900, lrQ, 2);
  const vPresence = ctx.createBiquadFilter();
  vPresence.type = "peaking";
  vPresence.frequency.value = 2100;
  vPresence.Q.value = 0.95;
  vPresence.gain.value = 3.2;
  const vocalGain = ctx.createGain();
  vocalGain.gain.value = 1;
  const vocalMerger = ctx.createChannelMerger(2);
  vBandHigh.connect(vPresence);
  vPresence.connect(vocalGain);
  vocalGain.connect(vocalMerger, 0, 0);
  vocalGain.connect(vocalMerger, 0, 1);
  vocalMerger.connect(wetMaster);

  const dLowOut = chainBiquad(ctx, midSum, "lowpass", 120, lrQ, 2);
  const dHighOut = chainBiquad(ctx, midSum, "highpass", 7600, lrQ, 2);
  const drumsLowGain = ctx.createGain();
  drumsLowGain.gain.value = 1;
  const drumsHighGain = ctx.createGain();
  drumsHighGain.gain.value = 1;
  const drumsMerger = ctx.createChannelMerger(2);
  dLowOut.connect(drumsLowGain);
  drumsLowGain.connect(drumsMerger, 0, 0);
  drumsLowGain.connect(drumsMerger, 0, 1);
  dHighOut.connect(drumsHighGain);
  drumsHighGain.connect(drumsMerger, 0, 0);
  drumsHighGain.connect(drumsMerger, 0, 1);
  drumsMerger.connect(wetMaster);

  const sideSuppressLow = ctx.createBiquadFilter();
  sideSuppressLow.type = "peaking";
  sideSuppressLow.frequency.value = 950;
  sideSuppressLow.Q.value = 0.65;
  sideSuppressLow.gain.value = 0;
  const sideSuppressHigh = ctx.createBiquadFilter();
  sideSuppressHigh.type = "peaking";
  sideSuppressHigh.frequency.value = 2750;
  sideSuppressHigh.Q.value = 0.72;
  sideSuppressHigh.gain.value = 0;
  const musicGain = ctx.createGain();
  musicGain.gain.value = 1;
  const musicInvR = ctx.createGain();
  musicInvR.gain.value = -1;
  const musicMerger = ctx.createChannelMerger(2);
  sideSum.connect(sideSuppressLow);
  sideSuppressLow.connect(sideSuppressHigh);
  sideSuppressHigh.connect(musicGain);
  musicGain.connect(musicMerger, 0, 0);
  musicGain.connect(musicInvR);
  musicInvR.connect(musicMerger, 0, 1);
  musicMerger.connect(wetMaster);

  const clampStem = (v: number) => Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 1));
  const clampFocus = (f?: number) => Math.max(0.2, Math.min(0.95, Number.isFinite(f) ? (f as number) : 0.52));

  let workletNode: AudioWorkletNode | null = null;
  let lastSettings: StemMixerSettings = { vocal: 1, drums: 1, music: 1, focus: 0.52 };
  let workletAttached = false;

  const applyFallback = (settings: StemMixerSettings, now: number) => {
    const v = clampStem(settings.vocal);
    const d = clampStem(settings.drums);
    const m = clampStem(settings.music);
    const tc = 0.03;

    const isNeutral = Math.abs(v - 1) < 0.02 && Math.abs(d - 1) < 0.02 && Math.abs(m - 1) < 0.02;
    if (isNeutral) {
      dryGain.gain.setTargetAtTime(1, now, tc);
      wetMaster.gain.setTargetAtTime(0, now, tc);
      sideSuppressLow.gain.setTargetAtTime(0, now, tc);
      sideSuppressHigh.gain.setTargetAtTime(0, now, tc);
      return;
    }

    dryGain.gain.setTargetAtTime(0, now, tc);
    wetMaster.gain.setTargetAtTime(1, now, tc);

    const vocalCut = Math.max(0, Math.min(1, (0.85 - v) / 0.85));
    sideSuppressLow.gain.setTargetAtTime(-15 * vocalCut, now, tc);
    sideSuppressHigh.gain.setTargetAtTime(-14 * vocalCut, now, tc);

    vocalGain.gain.setTargetAtTime(v * (d < 0.15 && m < 0.15 ? 1.3 : 1.05), now, tc);
    drumsLowGain.gain.setTargetAtTime(d * (v < 0.25 ? 1.35 : 1.15), now, tc);
    drumsHighGain.gain.setTargetAtTime(d * (v < 0.25 ? 1.2 : 1.05), now, tc);
    musicGain.gain.setTargetAtTime(m * (v < 0.25 && d < 0.15 ? 1.5 : v < 0.25 ? 1.3 : 1.05), now, tc);
  };

  const applyWorklet = (settings: StemMixerSettings, now: number) => {
    if (!workletNode) return;
    const p = workletNode.parameters as unknown as Map<string, AudioParam>;
    const v = clampStem(settings.vocal);
    const d = clampStem(settings.drums);
    const m = clampStem(settings.music);
    const f = clampFocus(settings.focus);
    p.get("vocal")?.setTargetAtTime(v, now, 0.025);
    p.get("drums")?.setTargetAtTime(d, now, 0.025);
    p.get("music")?.setTargetAtTime(m, now, 0.025);
    p.get("focus")?.setTargetAtTime(f, now, 0.03);
  };

  const graph: StemMixerGraph = {
    input,
    output,
    mode: "lr4-ms",
    apply: (settings, now) => {
      lastSettings = settings;
      if (workletNode && workletAttached) {
        applyWorklet(settings, now);
      } else {
        applyFallback(settings, now);
      }
    },
    attachWorklet: async (audioCtx) => {
      if (workletAttached) return true;
      if (!audioCtx.audioWorklet || typeof AudioWorkletNode === "undefined") {
        return false;
      }
      try {
        await audioCtx.audioWorklet.addModule("/worklets/stem-separator.js");
        const node = new AudioWorkletNode(audioCtx, "stem-separator", {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        // Плавно переводим вход с fallback M/S графа на STFT AudioWorklet
        input.disconnect(dryGain);
        input.disconnect(splitter);
        input.connect(node);
        node.connect(output);

        workletNode = node;
        workletAttached = true;
        graph.mode = "stft-worklet";
        applyWorklet(lastSettings, audioCtx.currentTime);
        return true;
      } catch {
        return false;
      }
    },
  };

  return graph;
}
