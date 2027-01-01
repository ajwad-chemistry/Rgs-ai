/** Original procedural vehicle models: lofted body shells, glasshouse, wheels and lights. */
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Scene } from "@babylonjs/core/scene";
import { Geo, hexRGB, type V3, type RGB } from "./geo";
import { pbr, unlit } from "./world";
import { canvasTexture } from "./textures";
import type { BodyStyle } from "./config";

export type Part = "paint" | "glass" | "trim" | "chrome" | "head" | "tail" | "tire" | "rim" | "sign";
type Parts = Record<Part, Geo>;
const newParts = (): Parts => ({ paint: new Geo(), glass: new Geo(), trim: new Geo(), chrome: new Geo(), head: new Geo(), tail: new Geo(), tire: new Geo(), rim: new Geo(), sign: new Geo() });

interface Shape {
  length: number;
  wheelR: number;
  front: number; // front axle z
  rear: number;
  // body keys: z, halfWidth, floor, belt, deck
  body: [number, number, number, number, number][];
  // glasshouse keys: z, baseHalf, topHalf, base, top
  cabin: [number, number, number, number, number][];
  roof: [number, number];
  spoiler: "lip" | "wing" | "duck" | "roof" | "none";
}

export type Style = BodyStyle | "sedan" | "van";

export const SHAPES: Record<Style, Shape> = {
  coupe: {
    length: 4.5, wheelR: 0.36, front: 1.42, rear: -1.35,
    body: [[-2.25, 0.82, 0.38, 0.78, 0.9], [-1.95, 0.95, 0.26, 0.82, 0.97], [-1.3, 1.0, 0.22, 0.83, 0.96], [-0.3, 0.93, 0.22, 0.76, 0.86], [0.8, 0.94, 0.22, 0.73, 0.82], [1.45, 0.98, 0.22, 0.71, 0.78], [2.0, 0.9, 0.24, 0.56, 0.63], [2.25, 0.74, 0.28, 0.42, 0.48]],
    cabin: [[-1.6, 0.78, 0.6, 0.93, 0.98], [-0.85, 0.82, 0.62, 0.86, 1.27], [-0.1, 0.83, 0.63, 0.82, 1.32], [0.35, 0.83, 0.62, 0.81, 1.25], [1.15, 0.8, 0.66, 0.77, 0.82]],
    roof: [-0.85, 0.35], spoiler: "lip",
  },
  wedge: {
    length: 4.55, wheelR: 0.37, front: 1.45, rear: -1.35,
    body: [[-2.25, 0.93, 0.36, 0.76, 0.86], [-1.9, 1.04, 0.22, 0.8, 0.93], [-1.25, 1.05, 0.19, 0.84, 0.94], [-0.4, 0.93, 0.19, 0.68, 0.82], [0.7, 0.96, 0.19, 0.62, 0.72], [1.45, 1.01, 0.19, 0.64, 0.68], [2.05, 0.93, 0.19, 0.42, 0.46], [2.3, 0.78, 0.2, 0.28, 0.3]],
    cabin: [[-1.75, 0.68, 0.45, 0.91, 0.95], [-0.75, 0.78, 0.55, 0.84, 1.14], [0.05, 0.8, 0.57, 0.76, 1.18], [0.45, 0.8, 0.55, 0.73, 1.1], [1.5, 0.74, 0.62, 0.66, 0.68]],
    roof: [-0.5, 0.4], spoiler: "wing",
  },
  muscle: {
    length: 4.8, wheelR: 0.38, front: 1.55, rear: -1.45,
    body: [[-2.4, 0.91, 0.4, 0.92, 1.0], [-2.2, 0.99, 0.3, 0.94, 1.04], [-1.4, 1.02, 0.25, 0.93, 1.01], [-0.3, 0.98, 0.25, 0.88, 0.95], [1.0, 0.99, 0.25, 0.88, 0.96], [1.7, 1.02, 0.25, 0.86, 0.93], [2.25, 0.96, 0.27, 0.8, 0.86], [2.4, 0.9, 0.34, 0.68, 0.72]],
    cabin: [[-1.5, 0.82, 0.64, 1.0, 1.04], [-0.95, 0.85, 0.67, 0.97, 1.4], [0.0, 0.86, 0.69, 0.93, 1.43], [0.25, 0.86, 0.68, 0.92, 1.37], [0.8, 0.83, 0.74, 0.92, 0.95]],
    roof: [-0.95, 0.25], spoiler: "duck",
  },
  hatch: {
    length: 4.1, wheelR: 0.35, front: 1.3, rear: -1.25,
    body: [[-2.05, 0.86, 0.36, 0.86, 0.94], [-1.85, 0.95, 0.26, 0.9, 0.98], [-1.2, 0.97, 0.23, 0.89, 0.96], [-0.2, 0.91, 0.23, 0.83, 0.91], [0.9, 0.92, 0.23, 0.82, 0.89], [1.35, 0.95, 0.23, 0.8, 0.86], [1.85, 0.87, 0.25, 0.66, 0.72], [2.05, 0.75, 0.3, 0.52, 0.57]],
    cabin: [[-2.0, 0.76, 0.64, 0.94, 1.0], [-1.6, 0.8, 0.66, 0.94, 1.4], [-0.3, 0.82, 0.66, 0.89, 1.46], [0.25, 0.82, 0.64, 0.88, 1.38], [1.05, 0.8, 0.68, 0.87, 0.9]],
    roof: [-1.6, 0.25], spoiler: "roof",
  },
  gt: {
    length: 4.7, wheelR: 0.36, front: 1.52, rear: -1.4,
    body: [[-2.35, 0.9, 0.36, 0.84, 0.94], [-2.05, 0.97, 0.26, 0.86, 0.97], [-1.2, 1.0, 0.22, 0.85, 0.95], [-0.2, 0.95, 0.22, 0.8, 0.9], [0.9, 0.97, 0.22, 0.76, 0.85], [1.5, 1.0, 0.22, 0.72, 0.8], [2.05, 0.92, 0.24, 0.56, 0.64], [2.35, 0.78, 0.28, 0.44, 0.5]],
    cabin: [[-1.9, 0.76, 0.6, 0.9, 0.96], [-1.1, 0.8, 0.62, 0.83, 1.26], [-0.3, 0.82, 0.64, 0.8, 1.32], [0.4, 0.82, 0.64, 0.78, 1.26], [1.3, 0.79, 0.68, 0.74, 0.86]],
    roof: [-1.05, 0.4], spoiler: "duck",
  },
  sport: {
    length: 4.4, wheelR: 0.35, front: 1.4, rear: -1.32,
    body: [[-2.2, 0.88, 0.36, 0.8, 0.9], [-1.9, 0.96, 0.24, 0.82, 0.94], [-1.1, 0.98, 0.2, 0.8, 0.92], [-0.2, 0.9, 0.2, 0.72, 0.82], [0.8, 0.92, 0.2, 0.7, 0.8], [1.4, 0.95, 0.2, 0.7, 0.82], [2.0, 0.94, 0.22, 0.6, 0.74], [2.2, 0.82, 0.26, 0.46, 0.56]],
    cabin: [[-1.5, 0.74, 0.58, 0.86, 0.92], [-0.8, 0.79, 0.6, 0.8, 1.2], [0.0, 0.81, 0.62, 0.76, 1.26], [0.5, 0.8, 0.62, 0.74, 1.2], [1.4, 0.76, 0.66, 0.7, 0.82]],
    roof: [-0.75, 0.45], spoiler: "wing",
  },
  sedan: {
    length: 4.5, wheelR: 0.34, front: 1.4, rear: -1.38,
    body: [[-2.25, 0.8, 0.42, 0.88, 0.94], [-2.05, 0.9, 0.3, 0.9, 0.98], [-1.2, 0.92, 0.27, 0.9, 0.96], [0.9, 0.92, 0.27, 0.86, 0.92], [1.7, 0.9, 0.28, 0.76, 0.82], [2.25, 0.76, 0.36, 0.6, 0.65]],
    cabin: [[-1.6, 0.76, 0.68, 0.96, 1.0], [-1.05, 0.8, 0.66, 0.93, 1.42], [0.15, 0.82, 0.67, 0.9, 1.46], [0.45, 0.82, 0.66, 0.89, 1.4], [1.15, 0.8, 0.72, 0.88, 0.9]],
    roof: [-1.05, 0.45], spoiler: "none",
  },
  van: {
    length: 5.0, wheelR: 0.36, front: 1.65, rear: -1.55,
    body: [[-2.5, 0.95, 0.36, 1.1, 1.18], [-2.3, 1.02, 0.3, 1.12, 1.2], [1.4, 1.02, 0.3, 1.1, 1.18], [2.1, 0.98, 0.32, 1.0, 1.08], [2.5, 0.86, 0.4, 0.75, 0.8]],
    cabin: [[-2.48, 0.94, 0.88, 1.18, 2.2], [0.9, 0.96, 0.88, 1.18, 2.28], [1.35, 0.95, 0.85, 1.17, 2.1], [2.05, 0.9, 0.84, 1.1, 1.13]],
    roof: [-2.48, 0.9], spoiler: "none",
  },
};

function sample(keys: number[][], z: number) {
  let i = 0;
  while (i < keys.length - 2 && z > keys[i + 1][0]) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const t = Math.min(1, Math.max(0, (z - a[0]) / (b[0] - a[0])));
  return a.map((v, k) => v + (b[k] - v) * t);
}

/** Skins rings along z. Each strip shares vertices lengthwise for smooth panels with crisp creases. */
function loft(rings: V3[][], target: (strip: number, zMid: number) => Geo, centre: (k: number) => number) {
  for (let s = 0; s < rings[0].length - 1; s++) {
    for (let k = 0; k < rings.length - 1; k++) {
      const a = rings[k][s];
      const b = rings[k][s + 1];
      const c = rings[k + 1][s + 1];
      const d = rings[k + 1][s];
      const cy = centre(k);
      const out: V3 = [(a[0] + b[0] + c[0] + d[0]) / 4, (a[1] + b[1] + c[1] + d[1]) / 4 - cy, 0];
      if (Math.abs(out[0]) < 1e-3 && Math.abs(out[1]) < 1e-3) out[1] = 1;
      target(s, (a[2] + d[2]) / 2).quad(a, b, c, d, out);
    }
  }
}

function cap(g: Geo, ring: V3[], dir: number) {
  const n: V3 = [0, 0, dir];
  const cy = ring.reduce((s, p) => s + p[1], 0) / ring.length;
  const c = g.vert([0, cy, ring[0][2]], n);
  const ids = ring.map((p) => g.vert(p, n));
  for (let i = 0; i < ids.length - 1; i++) g.face(c, ids[i], ids[i + 1], n);
}

function buildShell(shape: Shape, parts: Parts) {
  const { body, cabin, wheelR, front, rear, length } = shape;
  const zs = new Set<number>(body.map((b) => b[0]));
  for (let z = -length / 2; z <= length / 2; z += 0.14) zs.add(+z.toFixed(3));
  for (const w of [front, rear]) for (let a = -1; a <= 1.001; a += 0.2) zs.add(+(w + a * (wheelR + 0.09)).toFixed(3));
  const list = [...zs].filter((z) => z >= body[0][0] && z <= body[body.length - 1][0]).sort((a, b) => a - b);

  for (const side of [1, -1]) {
    const rings: V3[][] = list.map((z) => {
      const [, w, floor, belt, deck] = sample(body, z);
      let yb = floor;
      for (const wz of [front, rear]) {
        const dz = Math.abs(z - wz);
        const R = wheelR + 0.08;
        if (dz < R) yb = Math.max(yb, wheelR + Math.sqrt(R * R - dz * dz));
      }
      const b = Math.max(belt, yb + 0.05);
      const d = Math.max(deck, b + 0.03);
      const low = Math.min(yb + 0.14, b - 0.02);
      const mid = low + (b - low) * 0.6;
      const pts: [number, number][] = [
        [0, floor], [w * 0.62, floor], [w * 0.64, yb], [w * 0.97, yb], [w, low], [w * 1.005, mid], [w * 0.93, b], [w * 0.72, d], [0, d + 0.035],
      ];
      return pts.map(([x, y]) => [x * side, y, z] as V3);
    });
    // the deck under the glasshouse is cabin floor, so it is trimmed rather than painted
    loft(rings, (s, z) => (s < 4 || (s === 7 && z > cabin[1][0] && z < cabin[cabin.length - 1][0] - 0.15) ? parts.trim : parts.paint), () => 0.55);
    cap(parts.trim, rings[0], -1);
    cap(parts.paint, rings[rings.length - 1], 1);

    const czs = new Set<number>(cabin.map((c) => c[0]));
    czs.add(shape.roof[0]);
    czs.add(shape.roof[1]);
    const clist = [...czs].sort((a, b) => a - b);
    const crings: V3[][] = clist.map((z) => {
      const [, bw, tw, base, top] = sample(cabin, z);
      return ([[bw, base - 0.04], [tw, top - 0.03], [tw * 0.86, top], [0, top + 0.035]] as [number, number][]).map(([x, y]) => [x * side, y, z] as V3);
    });
    loft(
      crings,
      (s, z) => (s > 0 && z > shape.roof[0] && z < shape.roof[1] ? parts.paint : parts.glass),
      () => 0.8,
    );
    // pillars
    const pillar = (z0: number, z1: number) => {
      const a = sample(cabin, z0);
      const b = sample(cabin, z1);
      const off = 0.012;
      parts.paint.quad(
        [side * (a[1] + off), a[3] - 0.04, z0],
        [side * (a[2] + off), a[4] - 0.02, z0],
        [side * (b[2] + off), b[4] - 0.02, z0 + 0.09],
        [side * (b[1] + off), b[3] - 0.04, z0 + 0.09],
        [side, 0.3, 0],
      );
    };
    const mid = (shape.roof[0] + shape.roof[1]) / 2;
    pillar(mid - 0.05, mid + 0.04);
    // mirrors
    const mz = cabin[cabin.length - 1][0] - 0.35;
    const [, mw, , mbase] = sample(cabin, mz);
    parts.trim.box(side * (mw + 0.14), mbase + 0.02, mz, 0.24, 0.05, 0.07);
    parts.paint.box(side * (mw + 0.3), mbase + 0.09, mz, 0.2, 0.13, 0.17);
    // side skirts
    parts.trim.box(side * (sample(body, 0)[1] - 0.02), sample(body, 0)[2] + 0.04, (front + rear) / 2, 0.09, 0.1, front - rear - wheelR * 2 - 0.2);
  }

  const zf = body[body.length - 1];
  const zr = body[0];
  const F = zf[0];
  const R = zr[0];
  // lamps sit just proud of the nose and tail
  const lampY = sample(body, F - 0.22);
  for (const side of [1, -1]) {
    parts.head.box(side * lampY[1] * 0.64, lampY[4] + 0.012, F - 0.24, 0.42, 0.055, 0.2, side * 0.25);
    parts.head.box(side * zf[1] * 0.66, (zf[2] + zf[3]) / 2 + 0.02, F + 0.008, 0.36, 0.06, 0.03);
    parts.tail.box(side * zr[1] * 0.6, zr[3] - 0.07, R - 0.012, zr[1] * 0.62, 0.1, 0.04);
    parts.chrome.box(side * 0.42, zr[2] + 0.07, R - 0.03, 0.2, 0.1, 0.1);
    parts.trim.box(side * 0.42, zr[2] + 0.07, R - 0.085, 0.13, 0.06, 0.02);
  }
  parts.tail.box(0, zr[3] - 0.07, R - 0.008, zr[1] * 0.5, 0.025, 0.03);
  parts.trim.box(0, zf[2] + 0.05, F + 0.005, zf[1] * 0.75, (zf[3] - zf[2]) * 0.55, 0.04);
  parts.trim.box(0, zf[2] - 0.015, F - 0.08, zf[1] * 1.9, 0.045, 0.34);
  parts.trim.box(0, zr[2] + 0.02, R + 0.06, zr[1] * 1.55, 0.16, 0.24);
  for (let x = -0.45; x <= 0.46; x += 0.3) parts.trim.box(x, zr[2] - 0.02, R - 0.04, 0.035, 0.14, 0.22);
  parts.chrome.box(0, zr[3] - 0.24, R - 0.012, 0.44, 0.13, 0.02);

  const deck = sample(body, R + 0.2)[4];
  if (shape.spoiler === "wing") {
    for (const s of [1, -1]) {
      parts.trim.box(s * 0.55, deck + 0.14, R + 0.28, 0.07, 0.3, 0.14);
      parts.trim.box(s * 0.98, deck + 0.3, R + 0.22, 0.05, 0.2, 0.44);
    }
    parts.paint.box(0, deck + 0.31, R + 0.24, 1.96, 0.05, 0.36);
  } else if (shape.spoiler === "lip") parts.paint.box(0, deck + 0.025, R + 0.14, zr[1] * 1.75, 0.05, 0.2);
  else if (shape.spoiler === "duck") {
    parts.paint.box(0, deck + 0.05, R + 0.13, zr[1] * 1.85, 0.12, 0.16);
    parts.trim.box(0.24, sample(body, 1.2)[4] + 0.045, 1.2, 0.22, 0.012, 1.7);
    parts.trim.box(-0.24, sample(body, 1.2)[4] + 0.045, 1.2, 0.22, 0.012, 1.7);
  } else if (shape.spoiler === "roof") {
    const c = sample(cabin, shape.roof[0]);
    parts.paint.box(0, c[4] + 0.04, shape.roof[0] - 0.12, c[2] * 1.8, 0.05, 0.36);
  }
}

/** Wheel centred at origin with its axle along X; `side` picks which face gets the rim. */
function buildWheel(tire: Geo, rim: Geo, r: number, side: number, detail: boolean) {
  const seg = detail ? 22 : 10;
  const w = 0.3;
  const P = (x: number, rad: number, a: number): V3 => [x, Math.cos(a) * rad, Math.sin(a) * rad];
  const ring = (g: Geo, x0: number, r0: number, x1: number, r1: number, nx: number, col?: RGB) => {
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const b = ((k + 1) / seg) * Math.PI * 2;
      const m = (a + b) / 2;
      const radial = Math.abs(r1 - r0) < 0.001 ? 1 : 0.2;
      g.quad(P(x0, r0, a), P(x0, r0, b), P(x1, r1, b), P(x1, r1, a), [nx, Math.cos(m) * radial, Math.sin(m) * radial], undefined, col);
    }
  };
  const o = side * (w / 2);
  ring(tire, -w / 2 + 0.04, r, w / 2 - 0.04, r, 0);
  for (const s of [-1, 1]) {
    ring(tire, s * (w / 2 - 0.04), r, s * (w / 2), r - 0.045, s);
    ring(tire, s * (w / 2), r - 0.045, s * (w / 2), r * 0.68, s);
  }
  ring(rim, o * 1.01, r * 0.69, o * 1.02, r * 0.6, side);
  ring(tire, o * 0.55, r * 0.6, o * 0.55, 0.001, side);
  ring(rim, o * 1.04, r * 0.16, o * 1.06, 0.001, side);
  const spokes = detail ? 7 : 5;
  for (let k = 0; k < spokes; k++) {
    const a = (k / spokes) * Math.PI * 2;
    const q = 0.13;
    rim.quad(P(o * 0.95, r * 0.12, a - q * 2), P(o * 1.01, r * 0.64, a - q), P(o * 1.01, r * 0.64, a + q), P(o * 0.95, r * 0.12, a + q * 2), [side, 0, 0]);
  }
}

export interface CarModel {
  root: TransformNode;
  chassis: TransformNode; // body with suspension motion
  wheels: { steer: TransformNode; spin: TransformNode }[];
  paint: PBRMaterial;
  tail: StandardMaterial;
  head: StandardMaterial;
  glassMeshes: Mesh[];
  interior: TransformNode;
  steeringWheel: TransformNode;
  rpmLeds: StandardMaterial[];
  meshes: Mesh[];
  shape: Shape;
}

export function buildCar(scene: Scene, style: BodyStyle, color: string, name: string): CarModel {
  const shape = SHAPES[style];
  const root = new TransformNode(name, scene);
  const chassis = new TransformNode(name + "_chassis", scene);
  chassis.parent = root;
  const paint = pbr(scene, name + "paint", color, 0.62, 0.26);
  paint.clearCoat.isEnabled = true;
  paint.clearCoat.roughness = 0.05;
  paint.environmentIntensity = 1.15;
  const glass = pbr(scene, name + "glass", "#0c1219", 0.85, 0.04);
  glass.alpha = 0.86;
  glass.environmentIntensity = 1.4;
  const trim = pbr(scene, name + "trim", "#121317", 0.3, 0.48);
  const chrome = pbr(scene, name + "chrome", "#d8dde3", 1, 0.18);
  const tire = pbr(scene, name + "tire", "#141416", 0, 0.92);
  const rim = pbr(scene, name + "rim", "#d3d9e0", 0.65, 0.3);
  rim.emissiveColor = new Color3(0.035, 0.038, 0.045);
  const head = unlit(scene, name + "head", "#dfefff");
  const tail = unlit(scene, name + "tail", "#70060c");
  const parts = newParts();
  buildShell(shape, parts);
  const meshes: Mesh[] = [];
  const make = (g: Geo, m: PBRMaterial | StandardMaterial, parent: TransformNode) => {
    const mesh = g.toMesh(name + m.name, scene, m);
    mesh.parent = parent;
    meshes.push(mesh);
    return mesh;
  };
  make(parts.paint, paint, chassis);
  const glassMesh = make(parts.glass, glass, chassis);
  make(parts.trim, trim, chassis);
  make(parts.chrome, chrome, chassis);
  make(parts.head, head, chassis);
  make(parts.tail, tail, chassis);

  const wheels = ([[-1, shape.front], [1, shape.front], [-1, shape.rear], [1, shape.rear]] as const).map(([side, z], i) => {
    const steer = new TransformNode(name + "steer" + i, scene);
    steer.parent = root;
    const half = sample(shape.body, z)[1];
    steer.position.set(side * (half - 0.14), shape.wheelR, z);
    const spin = new TransformNode(name + "spin" + i, scene);
    spin.parent = steer;
    const t = new Geo();
    const r = new Geo();
    buildWheel(t, r, shape.wheelR, side, true);
    make(t, tire, spin);
    make(r, rim, spin);
    return { steer, spin };
  });

  // cockpit interior (shown only from the driver's seat)
  const interior = new TransformNode(name + "interior", scene);
  interior.parent = chassis;
  const dash = new Geo();
  const a = sample(shape.cabin, shape.cabin[shape.cabin.length - 1][0]);
  const dashZ = a[0] - 0.42;
  const dashY = Math.max(a[3] - 0.02, sample(shape.body, dashZ)[4] + 0.1);
  dash.box(0, dashY - 0.12, dashZ, 1.55, 0.14, 0.4);
  dash.box(-0.38, dashY - 0.03, dashZ - 0.12, 0.42, 0.05, 0.14);
  for (const s of [-1, 1]) {
    const x0 = s * a[1];
    const roof = sample(shape.cabin, shape.roof[1]);
    dash.quad([x0, a[3], a[0]], [x0 - s * 0.045, a[3], a[0]], [s * (roof[2] - 0.01), roof[4] + 0.14, roof[0]], [s * (roof[2] + 0.04), roof[4] + 0.14, roof[0]], [0, 0.2, -1]);
    dash.box(s * 0.86, dashY - 0.2, dashZ - 0.75, 0.07, 0.14, 1.3);
  }
  const roofF = sample(shape.cabin, shape.roof[1]);
  dash.box(0, roofF[4] + 0.15, shape.roof[1], roofF[2] * 2 + 0.06, 0.045, 0.1);
  dash.box(0, roofF[4] + 0.07, shape.roof[1] + 0.04, 0.2, 0.06, 0.03);
  const inMat = pbr(scene, name + "inner", "#17181d", 0.1, 0.7);
  inMat.backFaceCulling = false;
  make(dash, inMat, interior);
  const screen = new Geo();
  screen.box(-0.02, dashY - 0.09, dashZ - 0.205, 0.18, 0.06, 0.012);
  make(screen, unlit(scene, name + "screen", "#1fb8d8"), interior);
  const steeringWheel = new TransformNode(name + "sw", scene);
  steeringWheel.parent = interior;
  steeringWheel.position.set(-0.38, dashY - 0.03, dashZ - 0.28);
  // premium wheel: leather flat-bottom rim, carbon spokes, BMW-style roundel,
  // paddle shifters and an RPM shift-light strip (LEDs driven from syncCar)
  const sw = new Geo();
  const SEGS = 24;
  const RIM_OUT = 0.19;
  const RIM_IN = 0.145;
  for (let k = 0; k < SEGS; k++) {
    const q = (k / SEGS) * Math.PI * 2 + Math.PI / 2;
    const q2 = ((k + 1) / SEGS) * Math.PI * 2 + Math.PI / 2;
    const P = (ang: number, r: number, y: number): V3 => [Math.cos(ang) * r, Math.sin(ang) * r + y, 0];
    // flat bottom: pull the lower arc onto a chord
    const flat = Math.abs(q - 1.5 * Math.PI) < 0.5 || Math.abs(q2 - 1.5 * Math.PI) < 0.5;
    const dy = flat ? -0.02 : 0;
    sw.quad(P(q, RIM_OUT, dy), P(q2, RIM_OUT, dy), P(q2, RIM_IN, dy), P(q, RIM_IN, dy), [0, 0, -1]);
    // rim depth so it reads as a band, not a sticker
    sw.quad(P(q2, RIM_OUT, dy), P(q, RIM_OUT, dy), P(q, RIM_OUT, dy - 0.03), P(q2, RIM_OUT, dy - 0.03), [Math.cos(q2), Math.sin(q2), 0]);
    sw.quad(P(q, RIM_IN, dy), P(q2, RIM_IN, dy), P(q2, RIM_IN, dy - 0.03), P(q, RIM_IN, dy - 0.03), [-Math.cos(q), -Math.sin(q), 0]);
  }
  const rimMat = unlit(scene, name + "wheelgrip", "#33363f");
  rimMat.backFaceCulling = false;
  make(sw, rimMat, steeringWheel);
  const sp = new Geo();
  for (const a of [0, Math.PI]) sp.box(Math.cos(a) * 0.09, Math.sin(a) * 0.09, -0.015, 0.19, 0.035, 0.014, a);
  sp.box(0, -0.055, -0.015, 0.05, 0.15, 0.014);
  const carbon = pbr(scene, name + "carbon", "#141519", 0.35, 0.42);
  make(sp, carbon, steeringWheel);
  // BMW-style roundel on the hub
  const roundel = canvasTexture(scene, 128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fillStyle = "#0c0d10";
    g.fill();
    g.beginPath();
    g.arc(64, 64, 47, 0, Math.PI * 2);
    g.fillStyle = "#f4f6f9";
    g.fill();
    for (const [sx, sy, col] of [[1, 1, "#2f7fd1"], [-1, 1, "#eef1f6"], [-1, -1, "#2f7fd1"], [1, -1, "#eef1f6"]] as const) {
      g.beginPath();
      g.moveTo(64, 64);
      g.arc(64, 64, 45, sx > 0 === sy > 0 ? 0 : Math.PI / 2, sx > 0 === sy > 0 ? Math.PI / 2 : Math.PI, sy < 0);
      g.closePath();
      g.fillStyle = col;
      g.fill();
    }
    g.beginPath();
    g.arc(64, 64, 45, 0, Math.PI * 2);
    g.lineWidth = 3;
    g.strokeStyle = "#1b2430";
    g.stroke();
  });
  const hub = new Geo();
  hub.box(0, 0.01, -0.008, 0.075, 0.075, 0.012);
  make(hub, carbon, steeringWheel);
  const cap = new Geo();
  cap.quad([-0.026, -0.016, -0.015], [0.026, -0.016, -0.015], [0.026, 0.036, -0.015], [-0.026, 0.036, -0.015], [0, 0, 1]);
  const roundelMat = new StandardMaterial(name + "roundel", scene);
  roundelMat.diffuseTexture = roundel;
  roundelMat.specularColor = new Color3(0.05, 0.05, 0.05);
  roundelMat.emissiveColor = new Color3(0.22, 0.22, 0.24);
  roundelMat.backFaceCulling = false;
  make(cap, roundelMat as unknown as PBRMaterial, steeringWheel);
  // paddle shifters behind the rim
  const pd = new Geo();
  for (const s of [-1, 1]) pd.box(s * 0.105, 0.01, -0.03, 0.045, 0.085, 0.01, s * 0.12);
  make(pd, carbon, steeringWheel);
  // RPM shift lights arched across the top
  const rpmLeds: StandardMaterial[] = [];
  const led = new Geo();
  for (let k = 0; k < 9; k++) {
    const a = (-1 + (2 * k) / 8) * 1.05 + Math.PI / 2;
    led.box(Math.cos(a) * 0.212, Math.sin(a) * 0.212, -0.012, 0.016, 0.013, 0.01, -a);
    const m = unlit(scene, name + "led" + k, "#20242c");
    rpmLeds.push(m);
    make(led, m, steeringWheel);
  }
  interior.setEnabled(false);

  return { root, chassis, wheels, paint, tail, head, glassMeshes: [glassMesh], interior, steeringWheel, rpmLeds, meshes, shape };
}

export type NpcKind = "sedan" | "taxi" | "sports" | "bus" | "truck" | "van" | "rickshaw" | "motorcycle";

export const NPC_SIZE: Record<NpcKind, { len: number; wid: number; mass: number; speed: number; accel: number }> = {
  sedan: { len: 4.5, wid: 1.85, mass: 1.3, speed: 19, accel: 2.6 },
  taxi: { len: 4.5, wid: 1.85, mass: 1.3, speed: 20, accel: 2.8 },
  sports: { len: 4.5, wid: 1.95, mass: 1.2, speed: 27, accel: 4.2 },
  van: { len: 5, wid: 2.05, mass: 1.9, speed: 17, accel: 2 },
  bus: { len: 11, wid: 2.55, mass: 6, speed: 14, accel: 1.2 },
  truck: { len: 10, wid: 2.5, mass: 7, speed: 15, accel: 1.1 },
  rickshaw: { len: 2.9, wid: 1.45, mass: 0.6, speed: 12, accel: 1.6 },
  motorcycle: { len: 2.3, wid: 0.85, mass: 0.35, speed: 15, accel: 3 },
};

/** Builds a two-draw-call traffic template (vertex-coloured body + lights) used for instancing. */
export function buildNpcTemplate(scene: Scene, kind: NpcKind, color: string, bodyMat: PBRMaterial, lightMat: StandardMaterial) {
  const parts = newParts();
  const wheels: [number, number, number][] = [];
  let r = 0.34;
  if (kind === "rickshaw") {
    // Pakistani auto-rickshaw: green tub, yellow canopy, one front wheel
    r = 0.3;
    parts.paint.box(0, 0.62, -0.15, 1.3, 0.5, 1.7);
    parts.paint.box(0, 0.97, -0.5, 1.34, 0.6, 0.9);
    parts.sign.box(0, 1.52, -0.15, 1.42, 0.16, 1.9);
    parts.sign.box(0, 1.24, -1.08, 1.42, 0.6, 0.06);
    for (const s of [-1, 1]) {
      parts.sign.box(s * 0.69, 1.24, -0.15, 0.06, 0.62, 1.9);
      parts.glass.box(s * 0.58, 1.08, 0.66, 0.44, 0.5, 0.05);
    }
    parts.glass.box(0, 1.08, 0.86, 1.0, 0.55, 0.05);
    parts.trim.box(0, 0.42, 0.98, 0.52, 0.18, 0.3);
    parts.chrome.box(0, 0.78, 1.16, 0.55, 0.05, 0.05);
    parts.head.box(0, 0.85, 1.18, 0.26, 0.2, 0.06);
    parts.tail.box(0, 0.85, -1.14, 0.24, 0.14, 0.04);
    wheels.push([0, r, 1.05], [-1, r, -0.85], [1, r, -0.85]);
  } else if (kind === "motorcycle") {
    // bike with a rider, one wheel each end
    r = 0.34;
    parts.paint.box(0, 0.72, 0.1, 0.3, 0.26, 1.5);
    parts.trim.box(0, 0.9, -0.55, 0.36, 0.12, 0.55);
    parts.trim.box(0, 1.12, 0.42, 0.44, 0.16, 0.5);
    parts.paint.box(0, 1.16, -0.38, 0.4, 0.5, 0.32);
    parts.trim.box(0, 1.5, -0.32, 0.27, 0.27, 0.27);
    parts.trim.box(-0.24, 1.2, 0.44, 0.08, 0.4, 0.08);
    parts.trim.box(0.24, 1.2, 0.44, 0.08, 0.4, 0.08);
    parts.head.box(0, 0.82, 1.1, 0.22, 0.15, 0.06);
    parts.tail.box(0, 0.82, -0.68, 0.18, 0.1, 0.04);
    wheels.push([0, r, 0.74], [0, r, -0.72]);
  } else if (kind === "bus" || kind === "truck") {
    r = 0.52;
    const len = NPC_SIZE[kind].len;
    const half = len / 2;
    if (kind === "bus") {
      parts.paint.box(0, 1.15, 0, 2.55, 1.3, len);
      parts.glass.box(0, 2.3, 0, 2.5, 1.0, len - 0.1);
      parts.paint.box(0, 3.0, 0, 2.56, 0.42, len);
      for (let z = -half + 0.1; z <= half; z += 1.55) parts.paint.box(0, 2.3, Math.min(half - 0.1, z), 2.57, 1.0, 0.14);
      parts.sign.box(0, 3.02, half + 0.02, 1.6, 0.26, 0.03);
      parts.trim.box(0, 0.6, 0, 2.58, 0.22, len + 0.05);
    } else {
      parts.paint.box(0, 1.8, half - 1.2, 2.45, 2.3, 2.3);
      parts.glass.box(0, 2.35, half - 0.03, 2.2, 0.85, 0.08);
      parts.glass.box(0, 2.35, half - 0.75, 2.47, 0.8, 0.8);
      parts.rim.box(0, 2.2, -1.2, 2.5, 2.7, len - 2.8);
      for (let z = -half + 0.6; z < half - 2.8; z += 1.2) parts.chrome.box(0, 2.2, z, 2.54, 2.6, 0.08);
      parts.trim.box(0, 0.75, -0.3, 2.2, 0.3, len - 0.8);
    }
    for (const s of [-1, 1]) {
      parts.head.box(s * 0.85, 0.85, half + 0.03, 0.4, 0.18, 0.04);
      parts.tail.box(s * 0.95, 0.85, -half - 0.03, 0.3, 0.25, 0.04);
    }
    wheels.push([-1, r, half - 1.6], [1, r, half - 1.6], [-1, r, -half + 1.6], [1, r, -half + 1.6]);
    if (kind === "truck") wheels.push([-1, r, -half + 2.8], [1, r, -half + 2.8]);
  } else {
    const style: Style = kind === "sports" ? "coupe" : kind === "van" ? "van" : "sedan";
    const shape = SHAPES[style];
    buildShell(shape, parts);
    r = shape.wheelR;
    for (const z of [shape.front, shape.rear]) for (const s of [-1, 1]) wheels.push([s, r, z]);
    if (kind === "taxi") {
      parts.sign.box(0, 1.6, -0.35, 0.62, 0.2, 0.3);
      for (const s of [-1, 1]) for (let z = -1.4; z < 1.2; z += 0.36) parts.trim.box(s * 0.935, 0.66, z, 0.02, 0.1, 0.18);
    }
  }
  for (const [s, wr, z] of wheels) {
    const t = new Geo();
    const rm = new Geo();
    buildWheel(t, rm, wr, s, false);
    const x = s * (NPC_SIZE[kind].wid / 2 - 0.15);
    for (const [src, dst] of [[t, parts.tire], [rm, parts.rim]] as const) {
      const base = dst.p.length / 3;
      for (let k = 0; k < src.p.length; k += 3) dst.p.push(src.p[k] + x, src.p[k + 1] + wr, src.p[k + 2] + z);
      for (const v of src.n) dst.n.push(v);
      for (const v of src.uv) dst.uv.push(v);
      for (const v of src.c) dst.c.push(v);
      for (const v of src.i) dst.i.push(v + base);
    }
  }
  const body = new Geo();
  const lights = new Geo();
  const colors: Record<Part, RGB> = {
    paint: hexRGB(color), glass: hexRGB("#1b2a3a"), trim: hexRGB("#17181c"), chrome: hexRGB("#b8bec6"), tire: hexRGB("#151517"), rim: hexRGB("#b5bac2"),
    head: [1, 0.96, 0.85], tail: [0.85, 0.03, 0.03], sign: [1, 0.75, 0.2],
  };
  for (const key of Object.keys(parts) as Part[]) {
    const src = parts[key];
    const dst = key === "head" || key === "tail" || key === "sign" ? lights : body;
    const base = dst.p.length / 3;
    for (const v of src.p) dst.p.push(v);
    for (const v of src.n) dst.n.push(v);
    for (const v of src.uv) dst.uv.push(v);
    for (let k = 0; k < src.p.length / 3; k++) {
      const c = colors[key];
      // unlit lights are displayed in gamma space
      dst.c.push(c[0], c[1], c[2], 1);
    }
    for (const v of src.i) dst.i.push(v + base);
  }
  const a = body.toMesh(`npc_${kind}_${color}`, scene, bodyMat, { colors: true });
  const b = lights.toMesh(`npcl_${kind}_${color}`, scene, lightMat, { colors: true });
  a.isVisible = false;
  b.isVisible = false;
  return [a, b];
}

export function npcMaterials(scene: Scene) {
  const body = new PBRMaterial("npcBody", scene);
  body.metallic = 0.4;
  body.roughness = 0.34;
  body.albedoColor = Color3.White();
  const light = new StandardMaterial("npcLight", scene);
  light.disableLighting = true;
  light.emissiveColor = Color3.White();
  light.diffuseColor = Color3.Black();
  return { body, light };
}
