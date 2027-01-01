/** External car model catalogue: registry, licences, wheel matching and prune math.
 *  Pure data + functions only — the glTF loader lives in gltfCars.ts and is loaded on demand,
 *  so the Models tab costs the main bundle nothing. */
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

const RAW = "https://raw.githubusercontent.com/";

export interface GlbCar {
  id: string;
  name: string;
  /** SPDX-ish licence tag shown in the garage. */
  license: string;
  credit: string;
  /** Download hint for runtime-fetched models. */
  size?: string;
  /** Single-file source. Vendored files resolve from the site root. */
  url?: string;
  /** Multi-part source (each part imported into one shared root). */
  base?: string;
  parts?: string[];
  /** Wheel nodes by name; "auto" uses geometric corner detection; undefined = no sync. */
  wheels?: { spin: string[]; steer?: string[] } | "auto";
  /** Extra fixed rotation (radians) applied after orientation. */
  yaw?: number;
  /** Material-name matcher for the paintable body. */
  paint?: string;
  note?: string;
}

export const GLB_CARS: GlbCar[] = [
  {
    id: "aventador",
    name: "Lamborghini Aventador",
    license: "MIT",
    credit: "moizahmad418/aventador-3d-configurator (MIT)",
    size: "3.4 MB · vendored",
    url: "models/cars/aventador.glb",
    wheels: {
      spin: ["Obj_Tyre_FL", "Obj_Tyre_FR", "Obj_Tyre_RL", "Obj_Tyre_RR", "Obj_Rim_T0A_FL", "Obj_Rim_T0B_FL", "Obj_Rim_T0A_FR", "Obj_Rim_T0B_FR", "Obj_Rim_T0A_RL", "Obj_Rim_T0B_RL", "Obj_Rim_T0A_RR", "Obj_Rim_T0B_RR", "Obj_WheelHub_FL", "Obj_WheelHub_FR", "Obj_WheelHub_RL", "Obj_WheelHub_RR"],
      steer: ["Obj_Tyre_FL", "Obj_Tyre_FR", "Obj_Rim_T0A_FL", "Obj_Rim_T0B_FL", "Obj_Rim_T0A_FR", "Obj_Rim_T0B_FR"],
    },
    paint: "Obj_CarPaint|Obj_Body|Paint",
    note: "Draco-compressed at build time (12.4 → 3.4 MB).",
  },
  {
    id: "x5",
    name: "BMW X5 (G05)",
    license: "CC-BY-4.0",
    credit: "BMW Car IT / digital-car-3d (CC BY 4.0)",
    size: "~35 MB · streams from source",
    base: RAW + "bmwcarit/digital-car-3d/master/G05/meshes/",
    parts: [
      "Exterior/O_G05_Exterior_Paint.gltf",
      "Exterior/O_G05_Exterior_non-Paint.gltf",
      "Exterior/O_G05_Hood.gltf",
      "Exterior/O_G05_Headlights.gltf",
      "Exterior/O_G05_Taillights.gltf",
      "Doors/O_G05_Doors_F.gltf",
      "Doors/O_G05_Doors_B.gltf",
      "Doors/O_G05_Tailgate.gltf",
      "Emblem/O_G05_Emblem.gltf",
      "LicensePlates/O_G05_LicensePlates.gltf",
      "Wheels/O_G05_Wheels.gltf",
      "Interior/O_G05_Seats.gltf",
    ],
    paint: "Exterior_Paint|CarPaint",
    note: "Official BMW digital car. Heavy — first load streams the parts, then the browser caches them.",
  },
  {
    id: "m4-comp",
    name: "BMW M4 Competition",
    license: "source-raw · no licence file",
    credit: "coopercodes/bmwGLB (loaded from source, not redistributed)",
    size: "21.7 MB · streams from source",
    url: RAW + "coopercodes/bmwGLB/main/bmw_m4_competition_m_package.glb",
    note: "Wheels are one merged mesh — wheel spin sync unavailable on this model.",
  },
  {
    id: "m4-veloce",
    name: "BMW M4 (showroom lite)",
    license: "source-raw · no licence file",
    credit: "nightforgeio/veloce (loaded from source, not redistributed)",
    size: "1.8 MB · streams from source",
    url: RAW + "nightforgeio/veloce/main/public/m4.glb",
    wheels: "auto",
  },
  {
    id: "gt3rs",
    name: "Porsche 911 GT3 RS",
    license: "source-raw · no licence file",
    credit: "nightforgeio/veloce (loaded from source, not redistributed)",
    size: "1.6 MB · streams from source",
    url: RAW + "nightforgeio/veloce/main/public/992-gt3rs.glb",
    wheels: "auto",
  },
  {
    id: "f458",
    name: "Ferrari 458 Italia",
    license: "source-raw · no licence file",
    credit: "nightforgeio/veloce (loaded from source, not redistributed)",
    size: "1.6 MB · streams from source",
    url: RAW + "nightforgeio/veloce/main/public/458.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "carPaint|paint|body",
  },
  {
    id: "f458-hd",
    name: "Ferrari 458 (high detail)",
    license: "source-raw · no licence file",
    credit: "LorenzoDoremi/Configuratore_Lambo (loaded from source, not redistributed)",
    size: "18.6 MB · streams from source",
    url: RAW + "LorenzoDoremi/Configuratore_Lambo/main/ferrari.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "carPaint|paint|body",
  },
  {
    id: "r35",
    name: "Nissan GT-R R35 Nismo",
    license: "source-raw · no licence file",
    credit: "nightforgeio/veloce (loaded from source, not redistributed)",
    size: "1.5 MB · streams from source",
    url: RAW + "nightforgeio/veloce/main/public/r35.glb",
    note: "Only the front-left wheel is a separate mesh — spin sync disabled.",
  },
  {
    id: "aventador-lite",
    name: "Lamborghini Aventador (lite)",
    license: "source-raw · no licence file",
    credit: "nightforgeio/veloce (loaded from source, not redistributed)",
    size: "0.8 MB · streams from source",
    url: RAW + "nightforgeio/veloce/main/public/aventador.glb",
    wheels: "auto",
    paint: "Obj_CarPaint|Paint|Body",
  },
  {
    id: "cc0-supercar",
    name: "90s Supercar (CC0)",
    license: "CC0-1.0",
    credit: "mint.gg free 3D models (CC0)",
    size: "1.7 MB · streams from source",
    url: "https://mint.gg/free-3d-models/download/1990s-supercar.glb?ref=github-free-3d-models",
    wheels: "auto",
  },
  {
    id: "cc0-wedge",
    name: "80s Wedge Sports (CC0)",
    license: "CC0-1.0",
    credit: "mint.gg free 3D models (CC0)",
    size: "1.7 MB · streams from source",
    url: "https://mint.gg/free-3d-models/download/1980s-wedge-sports-car.glb?ref=github-free-3d-models",
    wheels: "auto",
  },
  {
    id: "cc0-italian",
    name: "60s Italian Sports (CC0)",
    license: "CC0-1.0",
    credit: "mint.gg free 3D models (CC0)",
    size: "1.6 MB · streams from source",
    url: "https://mint.gg/free-3d-models/download/1960s-italian-sports-car.glb?ref=github-free-3d-models",
    wheels: "auto",
  },
  {
    id: "bluehour",
    name: "Bluehour GT",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.76 MB · vendored",
    url: "models/cars/bluehour.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
  {
    id: "broadside",
    name: "Broadside V8",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.70 MB · vendored",
    url: "models/cars/broadside.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
  {
    id: "longnote",
    name: "Longnote Classic",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.68 MB · vendored",
    url: "models/cars/longnote.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
  {
    id: "quickstep",
    name: "Quickstep RS",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.66 MB · vendored",
    url: "models/cars/quickstep.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
  {
    id: "skipjack",
    name: "Skipjack Drift",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.70 MB · vendored",
    url: "models/cars/skipjack.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
  {
    id: "windshift",
    name: "Windshift LMP",
    license: "CC0-1.0",
    credit: "zuujis-cc0/free-game-assets-cars (CC0-1.0)",
    size: "0.70 MB · vendored",
    url: "models/cars/windshift.glb",
    wheels: { spin: ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"], steer: ["wheel_fl", "wheel_fr"] },
    paint: "paint",
  },
];

export const glbById = (id: string) => GLB_CARS.find((c) => c.id === id);

export interface GlbWheel {
  node: TransformNode;
  front: boolean;
}

export interface LoadedGlb {
  root: TransformNode;
  wheels: GlbWheel[];
  /** Materials considered paintable, largest surface first. */
  paints: PBRMaterial[];
  dispose(): void;
}

/** Wheel-name matcher (pure, tested): a node spins if its name contains one of the configured tokens. */
export function matchWheels(names: string[], entry: GlbCar): { spin: number[]; steer: number[] } {
  const cfg = entry.wheels && entry.wheels !== "auto" ? entry.wheels : null;
  if (!cfg) return { spin: [], steer: [] };
  const spin: number[] = [];
  const steer: number[] = [];
  names.forEach((n, i) => {
    const low = n.toLowerCase();
    if (cfg.spin.some((t) => low.includes(t.toLowerCase()))) spin.push(i);
    if (cfg.steer?.some((t) => low.includes(t.toLowerCase()))) steer.push(i);
  });
  return { spin, steer };
}

/** Pure outlier-prune (tested): given mesh centre offsets from the median centre (metres, local units),
 *  keep indices whose offset is within `cut`. Detached junk (open doors stored aside, staging props) drops out. */
export function pruneIndices(offsets: number[][], cut: number): number[] {
  const out: number[] = [];
  offsets.forEach((o, i) => {
    const d = Math.hypot(o[0], o[1], o[2]);
    if (d <= cut) out.push(i);
  });
  return out.length ? out : offsets.map((_, i) => i); // never drop everything
}

