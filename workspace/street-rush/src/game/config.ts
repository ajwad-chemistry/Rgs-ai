export type BodyStyle = "coupe" | "wedge" | "muscle" | "hatch" | "gt" | "sport";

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
  engine: number; // 0..1 engine audio character (0 = thunder V8, 1 = screaming flat-six)
}

/** The Street Rush roster: original cars inspired by iconic sports-coupe silhouettes.
 *  IDs are stable save keys — vanta is the free starter, kestrel is the multi-million flagship. */
export const CARS: CarSpec[] = [
  { id: "vanta", name: "Vanta M", tagline: "Turbo coupe hero — predictable, honest pace", style: "coupe", price: 0, topSpeed: 55, accel: 7.8, handling: 22, braking: 24, nitro: 4, drift: 0.5, color: "#1c4f9c", engine: 0.35 },
  { id: "nimbus", name: "Nimbus 2J", tagline: "Rev-happy legend, born to slide", style: "hatch", price: 45000, topSpeed: 62, accel: 10.5, handling: 24, braking: 26, nitro: 3.6, drift: 0.92, color: "#f2f3f5", engine: 0.75 },
  { id: "brawler", name: "Brawler R/T", tagline: "Supercharged thunder, long nitro", style: "muscle", price: 120000, topSpeed: 66, accel: 11.8, handling: 20, braking: 25, nitro: 6, drift: 0.8, color: "#1a1c22", engine: 0.15 },
  { id: "falcon", name: "Falcon R", tagline: "All-wheel-drive launch monster", style: "coupe", price: 350000, topSpeed: 72, accel: 13.2, handling: 26, braking: 30, nitro: 4.4, drift: 0.42, color: "#b9c2cc", engine: 0.55 },
  { id: "strada", name: "Strada GT", tagline: "Long-hood grand tourer with panther notes", style: "gt", price: 600000, topSpeed: 76, accel: 13.8, handling: 27, braking: 31, nitro: 4.8, drift: 0.6, color: "#c0bf39", engine: 0.45 },
  { id: "apex", name: "Apex RS", tagline: "Rear-engine precision instrument", style: "sport", price: 1200000, topSpeed: 78, accel: 14.4, handling: 30, braking: 34, nitro: 4.2, drift: 0.38, color: "#e6e8ea", engine: 0.85 },
  { id: "kestrel", name: "Toro V10", tagline: "The flagship wedge — 5.2 litres of fury", style: "wedge", price: 2000000, topSpeed: 86, accel: 16.5, handling: 29, braking: 35, nitro: 5, drift: 0.46, color: "#d3a512", engine: 1 },
];

export const PAINTS = ["#d3122a", "#1668ff", "#f2a50c", "#12d6a3", "#f4f5f7", "#111318", "#7b2ff7", "#ff5a1f", "#8d99a8", "#e8ff3a"];

export type ModeId = "career" | "endless" | "timetrial" | "traffic" | "drift";
export type WeatherId = "day" | "sunset" | "night" | "rain" | "monsoon";

export const MODES: { id: ModeId; name: string; blurb: string }[] = [
  { id: "career", name: "Career", blurb: "Twelve missions across the 18 km grand tour. Earn credits, unlock cars." },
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
  { name: "First Ignition", type: "race", brief: "Beat 3 rivals over 2.5 km of downtown. Finish in the top 2.", target: 2500, time: 0, rivals: 3, skill: 0.6, density: 0.35, reward: 1000, weather: "day" },
  { name: "Port Sprint", type: "sprint", brief: "3.2 km through the industrial district before the clock dies.", target: 3200, time: 50, rivals: 0, skill: 0, density: 0.5, reward: 1200, weather: "sunset" },
  { name: "Market Thread", type: "overtake", brief: "Thread 20 vehicles near the street market in 80 seconds.", target: 20, time: 80, rivals: 0, skill: 0, density: 0.85, reward: 1500, weather: "day" },
  { name: "Golden Slide", type: "drift", brief: "Bank 8,000 drift points in 80 seconds.", target: 8000, time: 80, rivals: 0, skill: 0, density: 0.07, reward: 2500, weather: "sunset" },
  { name: "Bridge Crossing", type: "race", brief: "4 rivals across the Grand Bridge and back down. Top 2 pays.", target: 4500, time: 0, rivals: 4, skill: 0.7, density: 0.5, reward: 2500, weather: "rain" },
  { name: "Monsoon Run", type: "sprint", brief: "5 km of soaked monsoon asphalt. Checkpoints add 12 s.", target: 5000, time: 70, rivals: 0, skill: 0, density: 0.6, reward: 2500, weather: "monsoon" },
  { name: "Night Rush Hour", type: "overtake", brief: "40 overtakes in 110 seconds after dark.", target: 40, time: 110, rivals: 0, skill: 0, density: 1, reward: 4000, weather: "night" },
  { name: "Mountain Descent", type: "race", brief: "4 rivals down the pass and through the tunnel. Top 2.", target: 6000, time: 0, rivals: 4, skill: 0.78, density: 0.4, reward: 5000, weather: "night" },
  { name: "Luxury Time Attack", type: "sprint", brief: "7 km along the Golden Mile before time runs out.", target: 7000, time: 88, rivals: 0, skill: 0, density: 0.55, reward: 5000, weather: "monsoon" },
  { name: "Precision Slide", type: "drift", brief: "Chain 15,000 drift points in 90 seconds of night rain.", target: 15000, time: 90, rivals: 0, skill: 0, density: 0.07, reward: 5000, weather: "rain" },
  { name: "Grand Tour Duel", type: "race", brief: "5 rivals, 9 km across three districts. Finish top 2.", target: 9000, time: 0, rivals: 5, skill: 0.84, density: 0.6, reward: 5000, weather: "monsoon" },
  { name: "Championship Final", type: "race", brief: "The full-map showdown: 5 rivals, 12 km. Win it all.", target: 12000, time: 0, rivals: 5, skill: 0.92, density: 0.65, reward: 10000, weather: "monsoon" },
];

export type QualityId = "low" | "medium" | "high" | "ultra" | "extreme";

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
  ssao: boolean; // SSAO2 ambient occlusion (WebGL2 only)
  ssr: boolean; // screen-space reflections (WebGL2, top tier only)
  msaa: number; // MSAA sample count for the post pipeline (0 = off)
  grade: boolean; // cinematic colour grade (contrast/exposure)
}

export const QUALITY: Record<QualityId, Quality> = {
  low: { id: "low", renderScale: 0.75, maxDpr: 1, shadows: 0, particles: 0.35, viewDistance: 420, traffic: 18, bloom: false, blur: false, anisotropy: 1, clearCoat: false, ssao: false, ssr: false, msaa: 0, grade: false },
  medium: { id: "medium", renderScale: 1, maxDpr: 1.25, shadows: 1024, particles: 0.7, viewDistance: 650, traffic: 28, bloom: true, blur: false, anisotropy: 4, clearCoat: false, ssao: false, ssr: false, msaa: 0, grade: false },
  high: { id: "high", renderScale: 1, maxDpr: 1.75, shadows: 2048, particles: 1, viewDistance: 900, traffic: 38, bloom: true, blur: true, anisotropy: 8, clearCoat: true, ssao: false, ssr: false, msaa: 2, grade: true },
  ultra: { id: "ultra", renderScale: 1, maxDpr: 2, shadows: 4096, particles: 1.25, viewDistance: 1150, traffic: 44, bloom: true, blur: true, anisotropy: 16, clearCoat: true, ssao: true, ssr: false, msaa: 2, grade: true },
  extreme: { id: "extreme", renderScale: 1, maxDpr: 2.5, shadows: 4096, particles: 1.4, viewDistance: 1300, traffic: 44, bloom: true, blur: true, anisotropy: 16, clearCoat: true, ssao: true, ssr: true, msaa: 4, grade: true },
};

export const MAX_TRAFFIC_POOL = 44;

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
