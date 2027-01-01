/** External .glb car models: curated registry, resilient loader (Draco + timeout + fallback),
 *  wheel-sync detection and paint recolouring. Built on Babylon's glTF 2.0 loader plugin.
 *  Licence rule: models with a redistribution-friendly licence (MIT / CC0 / CC-BY) are vendored
 *  into /public/models/cars; unlicensed-but-requested repos load at runtime straight from
 *  GitHub (never redistributed here) — every entry degrades to the procedural car on failure. */
import "@babylonjs/loaders"; // registers the glTF/GLB file plugin
import { SceneLoader } from "@babylonjs/core/Loading/sceneLoader";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Material } from "@babylonjs/core/Materials/material";
import type { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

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

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const bail = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("model load timed out")), ms);
  });
  try {
    return await Promise.race([p, bail]);
  } finally {
    clearTimeout(timer!);
  }
}

/** Loads one entry. Throws on network/CORS/timeout/decode failure — the caller falls back to the procedural car. */
export async function loadGlbCar(scene: Scene, entry: GlbCar, timeoutMs = 30000): Promise<LoadedGlb> {
  const root = new TransformNode("glb_" + entry.id, scene);
  const sources: string[] = [];
  if (entry.parts && entry.base) sources.push(...entry.parts.map((p) => entry.base! + p));
  else if (entry.url) sources.push(entry.url);
  if (!sources.length) throw new Error("no source");

  const owned: { dispose(): void }[] = [];
  const meshes: Mesh[] = [];
  try {
    for (const src of sources) {
      const dir = src.includes("/") ? src.slice(0, src.lastIndexOf("/") + 1) : "";
      const file = src.slice(dir.length) || src;
      const res: import("@babylonjs/core/Loading/sceneLoader").ISceneLoaderAsyncResult = await withTimeout(SceneLoader.ImportMeshAsync("", dir, file, scene), timeoutMs);
      res.meshes.forEach((m) => {
        m.parent = root;
        meshes.push(m as Mesh);
      });
      // scene roots the loader created are folded into our root
      res.transformNodes.forEach((t) => {
        if (t.name.startsWith("__root__") || t.name.startsWith("root") || t.name.startsWith("GLTF_SceneRootNode")) t.parent = root;
        else if (!t.parent) t.parent = root;
      });
      void owned;
    }

    // ── prune detached outliers, then normalise scale / ground / orientation ──
    const centers = meshes.map((m) => {
      const b = m.getBoundingInfo().boundingBox;
      const c = b.centerWorld;
      return [c.x, c.y, c.z];
    });
    const cx = median(centers.map((c) => c[0]));
    const cy = median(centers.map((c) => c[1]));
    const cz = median(centers.map((c) => c[2]));
    const spans = meshes.map((m) => m.getBoundingInfo().boundingBox.extendSizeWorld.length() * 2);
    const cut = Math.max(9, median(spans) * 2.2);
    const keep = new Set(pruneIndices(centers.map((c) => [c[0] - cx, c[1] - cy, c[2] - cz]), cut));
    const mn = new Vector3(Infinity, Infinity, Infinity);
    const mx = new Vector3(-Infinity, -Infinity, -Infinity);
    meshes.forEach((m, i) => {
      if (!keep.has(i)) {
        m.setEnabled(false);
        return;
      }
      m.computeWorldMatrix(true);
      const b = m.getBoundingInfo().boundingBox;
      mn.minimizeInPlace(b.minimumWorld);
      mx.maximizeInPlace(b.maximumWorld);
    });
    if (!Number.isFinite(mn.x)) throw new Error("empty model");
    const size = mx.subtract(mn);
    const longest = Math.max(size.x, size.z);
    const scale = 4.72 / Math.max(0.001, longest);
    root.scaling.setAll(scale);
    root.position.y = -mn.y * scale + 0.02; // tyres touch the ground plane
    if (size.x > size.z) root.rotation.y = Math.PI / 2; // length runs along X → square up to +Z
    if (entry.yaw) root.rotation.y += entry.yaw;

    // ── wheels: configured names first, geometric corner detection for "auto" ──
    const wheels: GlbWheel[] = [];
    const buildPivot = (members: Mesh[], front: boolean) => {
      members.forEach((m) => m.computeWorldMatrix(true));
      const node = new TransformNode((members[0].name || "wheel") + "_roll", scene);
      node.parent = root;
      node.setAbsolutePosition(members[0].getBoundingInfo().boundingBox.centerWorld);
      for (const m of members) {
        const center = m.getBoundingInfo().boundingBox.centerWorld.clone();
        m.parent = node;
        m.setAbsolutePosition(center); // re-parenting must not shift the mesh
      }
      wheels.push({ node, front });
    };
    if (entry.wheels && entry.wheels !== "auto") {
      const names = meshes.map((m) => m.name);
      const m = matchWheels(names, entry);
      const steerSet = new Set(m.steer);
      const matched = m.spin.map((i) => meshes[i]);
      const clustered: Mesh[][] = [];
      for (const mm of matched) {
        mm.computeWorldMatrix(true);
        const c = mm.getBoundingInfo().boundingBox.centerWorld;
        const home = clustered.find((g) => g[0].getBoundingInfo().boundingBox.centerWorld.subtract(c).length() < 1.2 / scale + 1);
        if (home) home.push(mm);
        else clustered.push([mm]);
      }
      for (const g of clustered) buildPivot(g, g.some((x) => steerSet.has(meshes.indexOf(x))));
    } else if (entry.wheels === "auto") {
      const half = new Vector3(size.x / 2, size.y / 2, size.z / 2).scale(scale);
      const cands = meshes
        .map((m) => {
          m.computeWorldMatrix(true);
          const b = m.getBoundingInfo().boundingBox;
          const c = b.centerWorld;
          const diag = b.extendSizeWorld.length() * 2 * scale;
          return { m, c, diag };
        })
        .filter((k) => k.diag > 0.3 && k.diag < 1.25 && k.c.y - mn.y * scale < 0.75 && Math.abs(k.c.x) < half.x * 1.05 && Math.abs(k.c.z) > half.z * 0.2);
      const want: [number, number][] = [[-1, 1], [1, 1], [-1, -1], [1, -1]];
      for (const [sx, sz] of want) {
        let best: (typeof cands)[number] | null = null;
        let bd = Infinity;
        for (const k of cands) {
          const d = Math.abs(k.c.x - sx * half.x * 0.82) + Math.abs(k.c.z - sz * half.z * 0.72);
          if (d < bd) {
            bd = d;
            best = k;
          }
        }
        if (best && bd < half.z * 0.7) buildPivot([best.m], sz > 0);
      }
    }

    // ── paintable materials, largest surface first ──
    const byArea = new Map<PBRMaterial, number>();
    for (const m of meshes) {
      if (!m.isEnabled(false)) continue;
      const mat = m.material as PBRMaterial | null;
      if (!mat || (mat as Material).alpha < 0.55) continue;
      const name = mat.name.toLowerCase();
      if (/glass|window|tyre|tire|rim|chrome|light|interior|trim|rubber|shadow|black/.test(name)) continue;
      const area = m.getTotalVertices();
      byArea.set(mat, (byArea.get(mat) ?? 0) + area);
    }
    let paints = [...byArea.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m);
    if (entry.paint) {
      const rx = new RegExp(entry.paint, "i");
      const named = paints.filter((p) => rx.test(p.name));
      if (named.length) paints = [...named, ...paints.filter((p) => !named.includes(p))];
    }
    return { root, wheels, paints, dispose: () => root.dispose(false, true) };
  } catch (e) {
    try {
      root.dispose(false, true);
    } catch {}
    throw e;
  }
}
