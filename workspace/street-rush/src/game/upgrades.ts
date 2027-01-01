/** Centralized upgrade definitions and modifier calculator (pure, engine-agnostic). */
import type { CarSpec } from "./config";

export type UpgradeId = "engine" | "tires" | "nitro" | "suspension" | "armor";
export const UPGRADE_IDS: readonly UpgradeId[] = ["engine", "tires", "nitro", "suspension", "armor"];
export const MAX_LEVEL = 5;
export const REFUND_RATE = 0.7;

export type UpgradeLevels = Record<UpgradeId, number>;

export interface UpgradeMeta {
  id: UpgradeId;
  label: string;
  blurb: string;
  baseCost: number;
}

export const UPGRADE_META: Record<UpgradeId, UpgradeMeta> = {
  engine: { id: "engine", label: "Engine", blurb: "Top speed & acceleration", baseCost: 450 },
  tires: { id: "tires", label: "Tires & Grip", blurb: "Cornering traction & drift control", baseCost: 380 },
  nitro: { id: "nitro", label: "Nitro System", blurb: "Capacity, recharge & thrust", baseCost: 420 },
  suspension: { id: "suspension", label: "Suspension", blurb: "Stability & landing damping", baseCost: 350 },
  armor: { id: "armor", label: "Armor", blurb: "Collision & damage mitigation", baseCost: 400 },
};

/** Effective physics parameters produced by combining a base car with upgrade levels. */
export interface EffectiveStats {
  topSpeed: number; // m/s
  accel: number; // m/s^2
  handling: number; // lateral grip m/s^2
  braking: number; // m/s^2
  nitro: number; // seconds of boost capacity
  nitroThrust: number; // extra m/s^2 while boosting
  nitroTopMult: number; // top-speed multiplier while boosting
  nitroPassive: number; // boost seconds regained per second
  nitroDrift: number; // boost seconds regained per second while drifting
  nitroNearMiss: number; // boost seconds per oncoming near miss
  nitroOvertake: number; // boost seconds per normal pass
  drift: number; // base car drift willingness
  driftControl: number; // tyre control multiplier while drifting
  stability: number; // body-roll stiffness multiplier (higher = less roll)
  landingDamping: number; // spring damping multiplier
  armor: number; // 0..0.55 damage mitigation
  crashThreshold: number; // impact speed ignored before damage/combo break
}

export const clampLevel = (v: unknown): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : 0;
  return Math.min(MAX_LEVEL, Math.max(0, n));
};

export const emptyLevels = (): UpgradeLevels => ({ engine: 0, tires: 0, nitro: 0, suspension: 0, armor: 0 });

export function sanitizeLevels(raw: unknown): UpgradeLevels {
  const out = emptyLevels();
  if (!raw || typeof raw !== "object") return out;
  const obj = raw as Record<string, unknown>;
  for (const id of UPGRADE_IDS) out[id] = clampLevel(obj[id]);
  return out;
}

/** Cost to install the next level (1..5). Returns Infinity at max level. */
export function upgradeCost(id: UpgradeId, nextLevel: number): number {
  const lv = Math.trunc(nextLevel);
  if (lv < 1 || lv > MAX_LEVEL) return Infinity;
  return Math.round((UPGRADE_META[id].baseCost * Math.pow(1.75, lv - 1)) / 10) * 10;
}

export function totalInvested(levels: UpgradeLevels): number {
  let sum = 0;
  for (const id of UPGRADE_IDS) {
    for (let lv = 1; lv <= clampLevel(levels[id]); lv++) sum += upgradeCost(id, lv);
  }
  return sum;
}

export function resetRefund(levels: UpgradeLevels): number {
  return Math.round(totalInvested(levels) * REFUND_RATE);
}

/** The single source of truth for all upgradeable physics values. */
export function computeStats(base: CarSpec, rawLevels?: Partial<UpgradeLevels>): EffectiveStats {
  const lv = sanitizeLevels(rawLevels);
  return {
    topSpeed: base.topSpeed * (1 + 0.04 * lv.engine),
    accel: base.accel * (1 + 0.07 * lv.engine),
    handling: base.handling * (1 + 0.06 * lv.tires),
    braking: base.braking,
    nitro: base.nitro * (1 + 0.12 * lv.nitro),
    nitroThrust: 14 * (1 + 0.08 * lv.nitro),
    nitroTopMult: 1.28,
    nitroPassive: 0.06 * (1 + 0.35 * lv.nitro),
    nitroDrift: 0.35 * (1 + 0.25 * lv.nitro),
    nitroNearMiss: 0.8 * (1 + 0.25 * lv.nitro),
    nitroOvertake: 0.45 * (1 + 0.25 * lv.nitro),
    drift: base.drift,
    driftControl: 1 + 0.06 * lv.tires,
    stability: 1 + 0.1 * lv.suspension,
    landingDamping: 1 + 0.12 * lv.suspension,
    armor: Math.min(0.55, 0.08 * lv.armor),
    crashThreshold: 1.5 * lv.armor,
  };
}

export interface StatBar {
  key: string;
  label: string;
  value: number;
  max: number;
  text: string;
}

export interface StatDelta {
  label: string;
  amount: string;
}

/** Garage display bars for a given stat set. */
export function statBars(s: EffectiveStats): StatBar[] {
  return [
    { key: "topSpeed", label: "Top speed", value: s.topSpeed, max: 105, text: `${Math.round(s.topSpeed * 3.6)} km/h` },
    { key: "accel", label: "Acceleration", value: s.accel, max: 27, text: `${s.accel.toFixed(1)} m/s²` },
    { key: "handling", label: "Cornering grip", value: s.handling, max: 42, text: `${s.handling.toFixed(1)}` },
    { key: "nitro", label: "Nitro capacity", value: s.nitro, max: 10, text: `${s.nitro.toFixed(1)} s` },
    { key: "stability", label: "Stability", value: s.stability, max: 1.5, text: `+${Math.round((s.stability - 1) * 100)}%` },
    { key: "armor", label: "Hull", value: s.armor, max: 0.55, text: `-${Math.round(s.armor * 100)}% dmg` },
  ];
}

/** Human-readable delta produced by installing one level of a category. */
export function upgradeDelta(base: CarSpec, levels: UpgradeLevels, id: UpgradeId): StatDelta[] {
  const before = computeStats(base, levels);
  const next = { ...levels, [id]: Math.min(MAX_LEVEL, clampLevel(levels[id]) + 1) };
  const after = computeStats(base, next);
  const rounds: [string, number, number, string][] = [
    ["Top speed", before.topSpeed * 3.6, after.topSpeed * 3.6, " km/h"],
    ["Acceleration", before.accel, after.accel, " m/s²"],
    ["Grip", before.handling, after.handling, ""],
    ["Nitro", before.nitro, after.nitro, " s"],
    ["Recharge", before.nitroPassive, after.nitroPassive, "/s"],
    ["Boost thrust", before.nitroThrust, after.nitroThrust, " m/s²"],
    ["Stability", (before.stability - 1) * 100, (after.stability - 1) * 100, "%"],
    ["Damping", (before.landingDamping - 1) * 100, (after.landingDamping - 1) * 100, "%"],
    ["Damage cut", before.armor * 100, after.armor * 100, "%"],
  ];
  const out: StatDelta[] = [];
  for (const [label, a, b, unit] of rounds) {
    const diff = b - a;
    if (Math.abs(diff) > 0.005) {
      const num = unit === " km/h" || label === "Grip" ? diff.toFixed(1) : diff.toFixed(unit === "/s" ? 3 : 1);
      out.push({ label, amount: `+${num}${unit}` });
    }
  }
  return out;
}
