import { CARS, MISSIONS, type QualityId, type WeatherId } from "./config";
import { UPGRADE_IDS, sanitizeLevels, type UpgradeLevels } from "./upgrades";

export const SAVE_VERSION = 2;

export interface Settings {
  quality: QualityId | "auto";
  volume: number;
  ambience: number;
  muted: boolean;
  weather: WeatherId | "dynamic";
  camera: number;
  sensitivity: number;
  deadzone: number; // analog steering deadzone 0..0.2
  music: number; // soundtrack volume 0..1
  musicSrc: "dropbox" | "synth"; // streamed user songs (default) or procedural synth
  bg: "city" | "cosmos"; // menu backdrop: neon city scene or cosmic starfield
  reduceMotion: boolean; // accessibility: no shake / streaks / decorative animation
}

export interface Transaction {
  label: string;
  amount: number;
  at: number;
}

export interface SaveData {
  version: number;
  car: string;
  unlocked: string[];
  paints: Record<string, string>;
  credits: number;
  xp: number;
  upgrades: Record<string, UpgradeLevels>;
  career: number; // number of missions completed
  tx: Transaction[]; // recent credit transactions, newest first
  glb?: string; // selected external car model id (gltfCars registry), absent = procedural body
  glbPaints?: Record<string, string>; // per-model paint hex
  best: { endless: number; endlessDistance: number; traffic: number; drift: number; timetrial: number /* seconds, 0 = none */ };
  splits: number[];
  settings: Settings;
}

const KEY = "street-rush-save-v1";
const QUALITIES = ["auto", "low", "medium", "high", "ultra", "extreme"];
const WEATHERS = ["dynamic", "day", "sunset", "night", "rain", "monsoon"];
const clamp = (v: unknown, a: number, b: number, fallback: number): number => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.min(b, Math.max(a, n));
};
const nonNeg = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);

const defaults = (): SaveData => ({
  version: SAVE_VERSION,
  car: CARS[0].id,
  unlocked: [CARS[0].id],
  paints: {},
  credits: 0,
  xp: 0,
  upgrades: {},
  career: 0,
  best: { endless: 0, endlessDistance: 0, traffic: 0, drift: 0, timetrial: 0 },
  splits: [],
  settings: { quality: "auto", volume: 0.7, ambience: 0.5, muted: false, weather: "dynamic", camera: 0, sensitivity: 1, deadzone: 0.02, music: 0.45, musicSrc: "dropbox", bg: "cosmos", reduceMotion: false },
  tx: [],
});

let persistent = true;

/** Non-destructive v1 -> v2 migration with strict sanitization of every persisted field. */
export function loadSave(): SaveData {
  const d = defaults();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return d;
    const p = JSON.parse(raw) as Partial<SaveData> & Record<string, unknown>;
    if (!p || typeof p !== "object") return d;

    const out: SaveData = {
      ...d,
      version: SAVE_VERSION,
      credits: Math.floor(nonNeg(p.credits)),
      xp: Math.floor(nonNeg(p.xp)),
      career: Math.min(MISSIONS.length, Math.floor(nonNeg(p.career))),
      best: {
        endless: nonNeg(p.best?.endless),
        endlessDistance: nonNeg(p.best?.endlessDistance),
        traffic: nonNeg(p.best?.traffic),
        drift: nonNeg(p.best?.drift),
        timetrial: nonNeg(p.best?.timetrial),
      },
      splits: Array.isArray(p.splits) ? p.splits.filter((x) => typeof x === "number" && Number.isFinite(x) && x >= 0) : [],
      paints: {},
      upgrades: {},
      settings: {
        quality: QUALITIES.includes(String(p.settings?.quality)) ? (p.settings!.quality as Settings["quality"]) : d.settings.quality,
        volume: clamp(p.settings?.volume, 0, 1, d.settings.volume),
        ambience: clamp(p.settings?.ambience, 0, 1, d.settings.ambience),
        muted: typeof p.settings?.muted === "boolean" ? p.settings.muted : d.settings.muted,
        weather: WEATHERS.includes(String(p.settings?.weather)) ? (p.settings!.weather as Settings["weather"]) : d.settings.weather,
        camera: Math.floor(clamp(p.settings?.camera, 0, 3, d.settings.camera)),
        sensitivity: clamp(p.settings?.sensitivity, 0.5, 2, d.settings.sensitivity),
        deadzone: clamp(p.settings?.deadzone, 0, 0.2, d.settings.deadzone),
        music: clamp(p.settings?.music, 0, 1, d.settings.music),
        musicSrc: ["dropbox", "synth"].includes(String(p.settings?.musicSrc)) ? (p.settings!.musicSrc as Settings["musicSrc"]) : d.settings.musicSrc,
        bg: ["city", "cosmos"].includes(String(p.settings?.bg)) ? (p.settings!.bg as Settings["bg"]) : d.settings.bg,
        reduceMotion: !!p.settings?.reduceMotion,
      },
      glb: typeof p.glb === "string" && p.glb.length < 40 ? p.glb : undefined,
      glbPaints:
        p.glbPaints && typeof p.glbPaints === "object"
          ? (Object.fromEntries(
              Object.entries(p.glbPaints as Record<string, unknown>)
                .filter(([k, v]) => typeof k === "string" && k.length < 40 && typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v))
                .slice(0, 24),
            ) as Record<string, string>)
          : undefined,
      tx: Array.isArray(p.tx)
        ? p.tx
            .filter((t) => t && typeof t === "object" && typeof (t as Transaction).label === "string" && Number.isFinite((t as Transaction).amount))
            .slice(0, 14)
            .map((t) => ({ label: String((t as Transaction).label).slice(0, 40), amount: Math.round((t as Transaction).amount), at: Number((t as Transaction).at) || 0 }))
        : [],
    };

    if (Array.isArray(p.paints) === false && p.paints && typeof p.paints === "object") {
      for (const [id, color] of Object.entries(p.paints as Record<string, unknown>)) {
        if (CARS.some((c) => c.id === id) && typeof color === "string" && /^#[0-9a-fA-F]{6}$/.test(color)) out.paints[id] = color;
      }
    }
    const ids = new Set(CARS.map((c) => c.id));
    if (Array.isArray(p.unlocked)) out.unlocked = [...new Set(p.unlocked.filter((x): x is string => typeof x === "string" && ids.has(x)))];
    if (!out.unlocked.includes(d.car)) out.unlocked.unshift(d.car);
    if (typeof p.car === "string" && out.unlocked.includes(p.car)) out.car = p.car;
    else out.car = d.car;

    if (p.upgrades && typeof p.upgrades === "object") {
      for (const [id, levels] of Object.entries(p.upgrades as Record<string, unknown>)) {
        if (ids.has(id)) out.upgrades[id] = sanitizeLevels(levels);
      }
    }
    return out;
  } catch (e) {
    persistent = false;
    console.warn("Save data unavailable; progress will last for this session only.", e);
    return d;
  }
}

export function writeSave(data: SaveData) {
  try {
    const clean: SaveData = { ...data, version: SAVE_VERSION, credits: Math.max(0, Math.floor(data.credits)), xp: Math.max(0, Math.floor(data.xp)) };
    window.localStorage.setItem(KEY, JSON.stringify(clean));
    persistent = true;
  } catch (e) {
    if (persistent) console.warn("Could not write save data.", e);
    persistent = false;
  }
}

/** Records an immutable credit transaction (newest first, capped). */
export function pushTx(data: SaveData, label: string, amount: number) {
  data.tx = [{ label: label.slice(0, 40), amount: Math.round(amount), at: Date.now() }, ...(data.tx ?? [])].slice(0, 14);
}

export const isPersistent = () => persistent;
export const freshSave = defaults;
export { UPGRADE_IDS };
