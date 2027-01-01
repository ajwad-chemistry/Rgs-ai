export type BodyStyle = "coupe" | "wedge" | "muscle" | "hatch";

export interface CarSpec {
  id: string;
  name: string;
  tagline: string;
  style: BodyStyle;
  price: number;
  topSpeed: number; // m/s
  accel: number; // m/s^2
  handling: number; // lateral grip m/s^2
  braking: number; // m/s^2
  nitro: number; // seconds of boost
  drift: number; // 0..1 how willingly the rear steps out
  color: string;
}

export const CARS: CarSpec[] = [
  { id: "vanta", name: "Vanta GT", tagline: "Balanced grand tourer", style: "coupe", price: 0, topSpeed: 64, accel: 13, handling: 24, braking: 28, nitro: 4, drift: 0.55, color: "#d3122a" },
  { id: "nimbus", name: "Nimbus RS", tagline: "Featherweight slide machine", style: "hatch", price: 2500, topSpeed: 61, accel: 14.5, handling: 25, braking: 30, nitro: 3.5, drift: 0.9, color: "#1668ff" },
  { id: "brawler", name: "Brawler 6.4", tagline: "Big torque, long nitro", style: "muscle", price: 6000, topSpeed: 71, accel: 16, handling: 22, braking: 27, nitro: 6, drift: 0.75, color: "#f2a50c" },
  { id: "kestrel", name: "Kestrel X", tagline: "Flagship mid-engine wedge", style: "wedge", price: 14000, topSpeed: 82, accel: 18, handling: 30, braking: 36, nitro: 5, drift: 0.45, color: "#12d6a3" },
];

export const PAINTS = ["#d3122a", "#1668ff", "#f2a50c", "#12d6a3", "#f4f5f7", "#111318", "#7b2ff7", "#ff5a1f", "#8d99a8", "#e8ff3a"];

export type ModeId = "career" | "endless" | "timetrial" | "traffic" | "drift";
export type WeatherId = "day" | "sunset" | "night" | "rain" | "monsoon";

export const MODES: { id: ModeId; name: string; blurb: string }[] = [
  { id: "career", name: "Career", blurb: "Eight missions. Earn credits, unlock cars." },
  { id: "endless", name: "Endless Highway", blurb: "Traffic thickens the further you go." },
  { id: "timetrial", name: "Time Trial", blurb: "One full lap, checkpoint to checkpoint." },
  { id: "traffic", name: "Traffic Challenge", blurb: "Near misses pay. Three crashes ends it." },
  { id: "drift", name: "Drift Challenge", blurb: "90 seconds. Chain slides for multipliers." },
];

export type MissionType = "race" | "sprint" | "overtake" | "drift";

export interface Mission {
  name: string;
  type: MissionType;
  brief: string;
  target: number; // metres for race/sprint, count for overtake, points for drift
  time: number; // time limit in seconds (0 = none)
  rivals: number;
  skill: number; // rival pace 0..1
  density: number;
  reward: number;
  weather: WeatherId;
}

export const MISSIONS: Mission[] = [
  { name: "First Ignition", type: "race", brief: "Beat 3 rivals over 1.8 km. Finish in the top 2.", target: 1800, time: 0, rivals: 3, skill: 0.62, density: 0.35, reward: 1200, weather: "day" },
  { name: "Clock Runner", type: "sprint", brief: "Cover 2 km before the clock dies. Checkpoints add 8 s.", target: 2000, time: 32, rivals: 0, skill: 0, density: 0.5, reward: 1500, weather: "day" },
  { name: "Needle Thread", type: "overtake", brief: "Overtake 18 vehicles in 75 seconds.", target: 18, time: 75, rivals: 0, skill: 0, density: 0.8, reward: 1800, weather: "sunset" },
  { name: "Golden Slide", type: "drift", brief: "Bank 7,000 drift points in 75 seconds.", target: 7000, time: 75, rivals: 0, skill: 0, density: 0.07, reward: 2000, weather: "sunset" },
  { name: "Night Shift", type: "race", brief: "4 rivals, 3 km, after dark. Finish in the top 2.", target: 3000, time: 0, rivals: 4, skill: 0.74, density: 0.55, reward: 2600, weather: "night" },
  { name: "Wet Nerves", type: "sprint", brief: "3 km on soaked asphalt. Checkpoints add 10 s.", target: 3000, time: 38, rivals: 0, skill: 0, density: 0.6, reward: 3000, weather: "rain" },
  { name: "Rush Hour", type: "overtake", brief: "Overtake 34 vehicles in 100 seconds.", target: 34, time: 100, rivals: 0, skill: 0, density: 1, reward: 3600, weather: "night" },
  { name: "Own The Road", type: "race", brief: "The final. 5 rivals, one full lap. Win it.", target: 5000, time: 0, rivals: 5, skill: 0.86, density: 0.6, reward: 8000, weather: "sunset" },
];

export type QualityId = "low" | "medium" | "high";

export interface Quality {
  id: QualityId;
  renderScale: number; // fraction of device pixel ratio (capped)
  maxDpr: number;
  shadows: number; // shadow map size, 0 = off
  particles: number;
  viewDistance: number;
  traffic: number; // pool size
  bloom: boolean;
  blur: boolean;
  anisotropy: number;
  clearCoat: boolean;
}

export const QUALITY: Record<QualityId, Quality> = {
  low: { id: "low", renderScale: 0.75, maxDpr: 1, shadows: 0, particles: 0.35, viewDistance: 420, traffic: 18, bloom: false, blur: false, anisotropy: 1, clearCoat: false },
  medium: { id: "medium", renderScale: 1, maxDpr: 1.25, shadows: 1024, particles: 0.7, viewDistance: 650, traffic: 28, bloom: true, blur: false, anisotropy: 4, clearCoat: false },
  high: { id: "high", renderScale: 1, maxDpr: 1.75, shadows: 2048, particles: 1, viewDistance: 900, traffic: 38, bloom: true, blur: true, anisotropy: 8, clearCoat: true },
};

export function detectQuality(): QualityId {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const cores = nav.hardwareConcurrency || 4;
    const mem = nav.deviceMemory || 4;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(nav.userAgent) || (nav.maxTouchPoints > 1 && window.innerWidth < 1100);
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (/swiftshader|llvmpipe|software/i.test(renderer)) return "low";
    if (cores <= 4 && mem <= 4) return "low";
    if (mobile) return cores >= 8 && mem >= 6 ? "medium" : "low";
    if (/Intel.*(HD|UHD) Graphics/i.test(renderer)) return "medium";
    return cores >= 8 ? "high" : "medium";
  } catch {
    return "medium";
  }
}
