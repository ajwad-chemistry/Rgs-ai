export type RgbColor = [number, number, number];

export interface IdleMoodSpec {
  id: string;
  name: string;
  floorGlow: RgbColor;
  dash: RgbColor;
  accentGold: RgbColor;
}

export interface BreathSample {
  level: number;
  phase: 'inhale' | 'hold' | 'exhale';
  cycleProgress: number;
}

export interface SampledIdleMood {
  index: number;
  nextIndex: number;
  mix: number;
  name: string;
  floorGlow: RgbColor;
  dash: RgbColor;
  accentGold: RgbColor;
}

export interface TapComboResult {
  combo: number;
  ringCount: number;
  sparkBurst: number;
  pitchMultiplier: number;
  isBloom: boolean;
}

export const IDLE_MOODS: readonly IdleMoodSpec[] = [
  {
    id: 'obsidian-ember',
    name: 'Obsidian Ember',
    floorGlow: [235, 32, 20],
    dash: [255, 58, 36],
    accentGold: [255, 208, 96],
  },
  {
    id: 'sacred-gold',
    name: 'Sacred Gold',
    floorGlow: [212, 134, 24],
    dash: [255, 208, 92],
    accentGold: [255, 240, 178],
  },
  {
    id: 'deep-aurora',
    name: 'Deep Aurora',
    floorGlow: [198, 28, 78],
    dash: [255, 118, 84],
    accentGold: [255, 218, 128],
  },
  {
    id: 'solar-eclipse',
    name: 'Solar Eclipse',
    floorGlow: [180, 74, 20],
    dash: [255, 156, 54],
    accentGold: [255, 246, 204],
  },
];

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function smoothCosine(t: number): number {
  const c = clamp01(t);
  return 0.5 - 0.5 * Math.cos(c * Math.PI);
}

function mixRgb(a: RgbColor, b: RgbColor, t: number): RgbColor {
  const k = clamp01(t);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

/**
 * 11-second asymmetric hypnotic golden breathing curve:
 * - 0..4.0s: smooth inhale (0 -> 1)
 * - 4.0..6.5s: serene luminous hold (~1.0 with subtle shimmer)
 * - 6.5..11.0s: calm slow exhale (1 -> 0)
 */
export function computeGoldenBreath(timeSec: number): BreathSample {
  const cycleSec = 11;
  const safeT = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : 0;
  const local = safeT % cycleSec;
  const cycleProgress = local / cycleSec;

  if (local < 4.0) {
    return {
      level: smoothCosine(local / 4.0),
      phase: 'inhale',
      cycleProgress,
    };
  }
  if (local < 6.5) {
    return {
      level: 1,
      phase: 'hold',
      cycleProgress,
    };
  }
  return {
    level: 1 - smoothCosine((local - 6.5) / 4.5),
    phase: 'exhale',
    cycleProgress,
  };
}

/**
 * Smoothly cycles through the 4 curated dark-luxury idle moods.
 * Cross-fades gently over the last 35% of each cycle window.
 */
export function sampleIdleMood(timeSec: number, cycleSeconds = 16): SampledIdleMood {
  const period = cycleSeconds > 0 ? cycleSeconds : 16;
  const safeT = Number.isFinite(timeSec) && timeSec >= 0 ? timeSec : 0;
  const totalStep = safeT / period;
  const count = IDLE_MOODS.length;
  const index = Math.floor(totalStep) % count;
  const nextIndex = (index + 1) % count;
  const frac = totalStep - Math.floor(totalStep);

  const fadeStart = 0.65;
  const rawMix = frac <= fadeStart ? 0 : (frac - fadeStart) / (1 - fadeStart);
  const mix = smoothCosine(rawMix);

  const cur = IDLE_MOODS[index];
  const nxt = IDLE_MOODS[nextIndex];

  return {
    index,
    nextIndex,
    mix,
    name: mix > 0.5 ? nxt.name : cur.name,
    floorGlow: mixRgb(cur.floorGlow, nxt.floorGlow, mix),
    dash: mixRgb(cur.dash, nxt.dash, mix),
    accentGold: mixRgb(cur.accentGold, nxt.accentGold, mix),
  };
}

/**
 * Escalates consecutive reactor taps inside a 1.4s streak window (1..5),
 * returning visual ring count, golden spark burst size, audio pitch step,
 * and whether the tap triggers a Supernova Bloom (tiers 4-5).
 */
export function advanceTapCombo(
  prevCombo: number,
  prevTapSec: number,
  nowSec: number,
  windowSec = 1.4
): TapComboResult {
  const validPrev = Number.isFinite(prevCombo) && prevCombo >= 1 ? Math.floor(prevCombo) : 0;
  const withinWindow =
    Number.isFinite(prevTapSec) &&
    prevTapSec >= 0 &&
    Number.isFinite(nowSec) &&
    nowSec - prevTapSec >= 0 &&
    nowSec - prevTapSec <= windowSec;

  const combo = withinWindow ? Math.min(5, validPrev + 1) : 1;
  const ringCount = combo >= 5 ? 3 : combo >= 3 ? 2 : 1;
  const sparkBurst = 12 + combo * 4;
  const pitchMultiplier = Number((1 + (combo - 1) * 0.14).toFixed(3));
  const isBloom = combo >= 4;

  return {
    combo,
    ringCount,
    sparkBurst,
    pitchMultiplier,
    isBloom,
  };
}
