/*
 * Real-time STFT Azimuth / Center-Pan Stem Separator (AudioWorkletProcessor)
 * Zero-GC pre-allocated buffers, N=2048, hop=512 (75% overlap, Hann^2 COLA).
 * Separates incoming stereo audio into 3 complementary spectral masks:
 *   1. Vocal  - tightly centered, high L/R phase coherence, harmonic sustained (150 Hz - 5.8 kHz)
 *   2. Drums  - mono sub/kick/808 (<145 Hz) + crisp air/hats (>6.8 kHz) + transient flux spikes
 *   3. Music  - wide stereo / off-center / out-of-phase instruments + residual reverb control
 */

class StemSeparatorProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "vocal", defaultValue: 1, minValue: 0, maxValue: 1.5, automationRate: "k-rate" },
      { name: "drums", defaultValue: 1, minValue: 0, maxValue: 1.5, automationRate: "k-rate" },
      { name: "music", defaultValue: 1, minValue: 0, maxValue: 1.5, automationRate: "k-rate" },
      { name: "focus", defaultValue: 0.52, minValue: 0.2, maxValue: 0.95, automationRate: "k-rate" },
    ];
  }

  constructor() {
    super();
    const N = 2048;
    const HOP = 512;
    this.N = N;
    this.HOP = HOP;
    this.HALF = N >> 1;
    // Hann^2 overlap-add sum for 75% overlap (N/HOP = 4) with periodic Hann equals 1.5
    this.olaScale = 1.0 / 1.5;

    // Precompute bit-reversal & twiddle tables for radix-2 Cooley-Tukey FFT
    this.bitRev = new Int32Array(N);
    const bits = Math.round(Math.log2(N));
    for (let i = 0; i < N; i++) {
      let x = i;
      let y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = y;
    }

    this.cosTbl = new Float32Array(this.HALF);
    this.sinTbl = new Float32Array(this.HALF);
    for (let i = 0; i < this.HALF; i++) {
      const ang = (-2 * Math.PI * i) / N;
      this.cosTbl[i] = Math.cos(ang);
      this.sinTbl[i] = Math.sin(ang);
    }

    // Periodic Hann window
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N));
    }

    // Precompute frequency-domain envelopes (vocal band, sub-bass, high-air)
    const bins = this.HALF + 1;
    this.vocalEnv = new Float32Array(bins);
    this.drumLowEnv = new Float32Array(bins);
    this.drumHighEnv = new Float32Array(bins);
    const sr = typeof sampleRate === "number" && sampleRate > 0 ? sampleRate : 48000;
    const smoothstep = (e0, e1, x) => {
      const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
      return t * t * (3 - 2 * t);
    };
    for (let k = 0; k < bins; k++) {
      const f = (k * sr) / N;
      const vLow = smoothstep(130, 240, f);
      const vHigh = 1 - smoothstep(4200, 6600, f);
      this.vocalEnv[k] = vLow * vHigh;
      this.drumLowEnv[k] = 1 - smoothstep(95, 165, f);
      this.drumHighEnv[k] = smoothstep(6000, 8200, f);
    }

    // Ring buffers (length N for input history, 2*N for output OLA accumulator)
    this.inL = new Float32Array(N);
    this.inR = new Float32Array(N);
    this.inPos = 0;
    this.hopCount = 0;

    this.outL = new Float32Array(N * 2);
    this.outR = new Float32Array(N * 2);
    this.outRead = 0;
    this.outWrite = 0;
    this.outMask = N * 2 - 1;

    // FFT scratch buffers (zero GC)
    this.reL = new Float32Array(N);
    this.imL = new Float32Array(N);
    this.reR = new Float32Array(N);
    this.imR = new Float32Array(N);

    // Temporal smoothing state per bin (eliminates musical-noise bubbling)
    this.smoothCenter = new Float32Array(bins);
    this.avgMidMag = new Float32Array(bins);
    this.wasNeutral = true;
    this.wetMix = 0;
  }

  fftInPlace(re, im, inverse) {
    const N = this.N;
    const rev = this.bitRev;
    for (let i = 0; i < N; i++) {
      const j = rev[i];
      if (j > i) {
        const tr = re[i];
        re[i] = re[j];
        re[j] = tr;
        const ti = im[i];
        im[i] = im[j];
        im[j] = ti;
      }
    }

    const cosTbl = this.cosTbl;
    const sinTbl = this.sinTbl;
    const sign = inverse ? -1 : 1;

    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1;
      const step = N / size;
      for (let i = 0; i < N; i += size) {
        let twIdx = 0;
        for (let j = 0; j < half; j++) {
          const wr = cosTbl[twIdx];
          const wi = sign * sinTbl[twIdx];
          const a = i + j;
          const b = a + half;
          const tr = wr * re[b] - wi * im[b];
          const ti = wr * im[b] + wi * re[b];
          re[b] = re[a] - tr;
          im[b] = im[a] - ti;
          re[a] += tr;
          im[a] += ti;
          twIdx += step;
        }
      }
    }

    if (inverse) {
      const invN = 1 / N;
      for (let i = 0; i < N; i++) {
        re[i] *= invN;
        im[i] *= invN;
      }
    }
  }

  processFrame(vGain, dGain, mGain, focus) {
    const N = this.N;
    const HALF = this.HALF;
    const win = this.win;
    const inL = this.inL;
    const inR = this.inR;
    const reL = this.reL;
    const imL = this.imL;
    const reR = this.reR;
    const imR = this.imR;
    const mask = N - 1;
    const start = this.inPos; // oldest sample in ring buffer

    for (let i = 0; i < N; i++) {
      const idx = (start + i) & mask;
      const w = win[i];
      reL[i] = inL[idx] * w;
      imL[i] = 0;
      reR[i] = inR[idx] * w;
      imR[i] = 0;
    }

    this.fftInPlace(reL, imL, false);
    this.fftInPlace(reR, imR, false);

    const vEnv = this.vocalEnv;
    const dLow = this.drumLowEnv;
    const dHigh = this.drumHighEnv;
    const smC = this.smoothCenter;
    const avgM = this.avgMidMag;
    const invFocus = 1 / Math.max(0.18, focus);
    const vocalCut = Math.max(0, Math.min(1, 1 - vGain));

    // Slight makeup gain so isolating a single stem stays loud & clear
    const vMake = dGain < 0.15 && mGain < 0.15 ? 1.25 : 1.0;
    const dMake = vGain < 0.2 && mGain < 0.2 ? 1.3 : 1.05;
    const mMake = vGain < 0.2 && dGain < 0.2 ? 1.45 : vGain < 0.25 ? 1.2 : 1.0;
    const vg = vGain * vMake;
    const dg = dGain * dMake;
    const mg = mGain * mMake;

    for (let k = 0; k <= HALF; k++) {
      const lR = reL[k];
      const lI = imL[k];
      const rR = reR[k];
      const rI = imR[k];

      const magL = Math.hypot(lR, lI);
      const magR = Math.hypot(rR, rI);
      const magMid = 0.5 * Math.hypot(lR + rR, lI + rI);

      // Azimuth balance: 0 = dead center, 1 = hard left/right
      const panDiff = Math.abs(magL - magR) / (magL + magR + 1e-9);
      const panCenter = Math.max(0, 1 - panDiff * invFocus);

      // Phase coherence: +1 = strictly in-phase center, 0 = stereo diffuse / reverb
      const dot = lR * rR + lI * rI;
      const coh = Math.max(0, dot / (magL * magR + 1e-12));

      // Combined center-pan confidence smoothed temporally
      const rawCenter = panCenter * coh * coh;
      const center = smC[k] * 0.45 + rawCenter * 0.55;
      smC[k] = center;

      // Spectral flux transient detector (preserves snare/clap hits from vocal cut)
      const prevAvg = avgM[k];
      const flux = magMid > prevAvg * 1.48 ? Math.min(1, (magMid - prevAvg * 1.48) / (magMid + 1e-6)) : 0;
      avgM[k] = prevAvg * 0.84 + magMid * 0.16;

      // Sharp Wiener-style vocal mask (deep rejection of sustained mono-centered vocals)
      const vocalBand = vEnv[k];
      const vMaskRaw = Math.pow(center, 1.85) * vocalBand;
      const mVocal = Math.min(1, vMaskRaw * (1 - 0.68 * flux));

      // Drums/bass mask: sub/808 + air/hats + sharp transients
      const baseDrum = Math.max(dLow[k], dHigh[k]);
      const transDrum = flux * 0.82 * (1 - mVocal * 0.6);
      const mDrums = Math.min(1 - mVocal * 0.85, Math.max(baseDrum * (1 - mVocal * 0.25), transDrum));

      // Music mask: remaining off-center/diffuse/harmonic stereo energy
      const mMusic = Math.max(0, 1 - mVocal - mDrums);

      // Extra soft duck for centered vocal-reverb tails bleeding into music band when vocal is muted
      const revDuck =
        vocalCut > 0.05 ? 1 - 0.68 * vocalCut * Math.pow(coh, 1.35) * vocalBand : 1;

      const gainBin = vg * mVocal + dg * mDrums + mg * mMusic * revDuck;

      reL[k] = lR * gainBin;
      imL[k] = lI * gainBin;
      reR[k] = rR * gainBin;
      imR[k] = rI * gainBin;

      // Maintain Hermitian symmetry for real inverse FFT
      if (k > 0 && k < HALF) {
        const sym = N - k;
        reL[sym] = reL[k];
        imL[sym] = -imL[k];
        reR[sym] = reR[k];
        imR[sym] = -imR[k];
      }
    }

    // Real-valued DC/Nyquist safety
    imL[0] = 0;
    imR[0] = 0;
    imL[HALF] = 0;
    imR[HALF] = 0;

    this.fftInPlace(reL, imL, true);
    this.fftInPlace(reR, imR, true);

    const outL = this.outL;
    const outR = this.outR;
    const outMask = this.outMask;
    const wPos = this.outWrite;
    const scale = this.olaScale;

    for (let i = 0; i < N; i++) {
      const idx = (wPos + i) & outMask;
      const w = win[i] * scale;
      outL[idx] += reL[i] * w;
      outR[idx] += reR[i] * w;
    }

    this.outWrite = (wPos + this.HOP) & outMask;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) return true;

    const inChL = input[0];
    const inChR = input.length > 1 ? input[1] : input[0];
    const outChL = output[0];
    const outChR = output.length > 1 ? output[1] : output[0];
    const len = outChL.length;

    const v = parameters.vocal[0];
    const d = parameters.drums[0];
    const m = parameters.music[0];
    const focus = parameters.focus[0];
    const isNeutral = Math.abs(v - 1) < 0.02 && Math.abs(d - 1) < 0.02 && Math.abs(m - 1) < 0.02;

    if (isNeutral && this.wetMix < 0.002) {
      this.wasNeutral = true;
      for (let i = 0; i < len; i++) {
        outChL[i] = inChL[i];
        outChR[i] = inChR[i];
      }
      // Keep ring buffer primed so enabling a preset has zero cold-start click
      const inMask = this.N - 1;
      for (let i = 0; i < len; i++) {
        this.inL[this.inPos] = inChL[i];
        this.inR[this.inPos] = inChR[i];
        this.inPos = (this.inPos + 1) & inMask;
      }
      return true;
    }

    if (this.wasNeutral && !isNeutral) {
      this.wasNeutral = false;
      this.outL.fill(0);
      this.outR.fill(0);
      this.outRead = 0;
      this.outWrite = 0;
      this.hopCount = 0;
      // Prime 3 overlap frames immediately so output starts smoothly with zero silence gap
      this.processFrame(v, d, m, focus);
    }

    const targetWet = isNeutral ? 0 : 1;
    const inMask = this.N - 1;
    const outMask = this.outMask;

    for (let i = 0; i < len; i++) {
      const sL = inChL[i];
      const sR = inChR[i];
      this.inL[this.inPos] = sL;
      this.inR[this.inPos] = sR;
      this.inPos = (this.inPos + 1) & inMask;

      this.hopCount++;
      if (this.hopCount >= this.HOP) {
        this.hopCount = 0;
        this.processFrame(v, d, m, focus);
      }

      const wL = this.outL[this.outRead];
      const wR = this.outR[this.outRead];
      this.outL[this.outRead] = 0;
      this.outR[this.outRead] = 0;
      this.outRead = (this.outRead + 1) & outMask;

      this.wetMix += (targetWet - this.wetMix) * 0.008;
      const wet = this.wetMix;
      outChL[i] = sL * (1 - wet) + wL * wet;
      outChR[i] = sR * (1 - wet) + wR * wet;
    }

    return true;
  }
}

registerProcessor("stem-separator", StemSeparatorProcessor);
