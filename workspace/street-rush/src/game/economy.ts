/** Credit and Driver XP reward rules (pure). */
export const XP_BASE = 500;
export const XP_EXP = 1.35;

export type RewardEvent = "nearMiss" | "overtake" | "drift" | "checkpoint" | "race" | "airtime" | "shunt";

export interface Reward {
  credits: number;
  xp: number;
}

/** XP needed to advance from `level` to `level + 1`. */
export const xpForLevel = (level: number): number =>
  Math.round(XP_BASE * Math.pow(Math.max(1, level), XP_EXP));

export function driverLevel(rawXp: number): { level: number; into: number; need: number; progress: number } {
  const xp = Number.isFinite(rawXp) ? Math.max(0, Math.trunc(rawXp)) : 0;
  let level = 1;
  let into = xp;
  let need = xpForLevel(level);
  while (into >= need && level < 50) {
    into -= need;
    level++;
    need = xpForLevel(level);
  }
  return { level, into, need, progress: Math.min(1, into / need) };
}

/** Awards for skill events; `value` is combo for nearMiss or drift points for drift. */
export function reward(kind: RewardEvent, value = 0): Reward {
  const v = Number.isFinite(value) ? Math.max(0, value) : 0;
  switch (kind) {
    case "nearMiss":
      return { credits: Math.round(15 * Math.max(1, v)), xp: Math.round(15 * Math.max(1, v)) };
    case "overtake":
      return { credits: 10, xp: 10 };
    case "drift":
      return { credits: Math.round(v * 0.05), xp: Math.round(v * 0.05) };
    case "checkpoint":
      return { credits: 25, xp: 25 };
    case "race":
      return { credits: Math.round(v), xp: Math.round(v) };
    case "airtime":
      // value = airborne seconds from a crest launch
      return { credits: Math.round(10 + 22 * v), xp: Math.round(8 + 18 * v) };
    case "shunt":
      return { credits: 15, xp: 12 };
  }
}
