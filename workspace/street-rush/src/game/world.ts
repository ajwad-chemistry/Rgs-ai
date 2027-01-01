import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Constants } from "@babylonjs/core/Engines/constants";
import type { Scene } from "@babylonjs/core/scene";
import type { Material } from "@babylonjs/core/Materials/material";
import type { BaseTexture } from "@babylonjs/core/Materials/Textures/baseTexture";
import { Geo, type V3 } from "./geo";
import { facadeTextures, noiseTexture, radialTexture, rng, roadTexture, signTexture, ROAD_HALF, type FacadeStyle } from "./textures";
import { LIBRARY, type BuildingCat, type BuildingDesign } from "./city/library";
import { districtAt, pickDesign } from "./city/districts";
import { emitBuilding } from "./city/builder";
import { StaticColliders } from "./city/colliders";
import { planProps, type PropSpec } from "./city/props";
import { Track } from "./track";

const CHUNK = 220;

export interface Signal {
  s: number;
  offset: number;
  state: "green" | "yellow" | "red";
  lenses: Mesh[]; // red, amber, green
}

export function pbr(scene: Scene, name: string, color: string, metallic: number, roughness: number) {
  const m = new PBRMaterial(name, scene);
  m.albedoColor = Color3.FromHexString(color).toLinearSpace();
  m.metallic = metallic;
  m.roughness = roughness;
  return m;
}

export function unlit(scene: Scene, name: string, color: string) {
  const m = new StandardMaterial(name, scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.FromHexString(color);
  m.diffuseColor = Color3.Black();
  return m;
}

export class World {
  track = new Track();
  signals: Signal[] = [];
  chunks: { x: number; z: number; meshes: Mesh[] }[] = [];
  casters: Mesh[] = [];
  receivers: Mesh[] = [];
  root: TransformNode;
  tunnel: [number, number];
  roadMat!: PBRMaterial;
  private groundMat!: PBRMaterial;
  private facadeMats: PBRMaterial[] = [];
  private poolMat!: StandardMaterial;
  private lampMat!: StandardMaterial;
  private tunnelLightMat!: StandardMaterial;
  private neonMat!: StandardMaterial;
  private lensOn: StandardMaterial[] = [];
  private lensOff!: StandardMaterial;

  private mats: Record<string, Material> = {};
  private geos = new Map<string, { geo: Geo; mat: string; cx: number; cz: number }>();
  private placed: { x: number; z: number; r: number }[] = [];
  private rand = rng(2024);
  private intersections: number[];

  // ── city engine state ──
  /** Static collision registry for buildings and breakable props. */
  readonly colliders = new StaticColliders();
  /** Rich detail (LOD0 frontage) on capable quality tiers. */
  private cityRich = true;
  private cityIndex = 0;
  private designPool: Map<BuildingCat, number[]> = (() => {
    const m = new Map<BuildingCat, number[]>();
    LIBRARY.forEach((x, i) => {
      let l = m.get(x.cat);
      if (!l) m.set(x.cat, (l = []));
      l.push(i);
    });
    return m;
  })();
  private propSpecs: PropSpec[] = [];
  private propAlive: boolean[] = [];
  private propInstances: InstancedMesh[] = [];
  private propMasters: Mesh[] = [];
  private propMastersBuilt = false;

  constructor(private scene: Scene) {
    this.root = new TransformNode("world", scene);
    const t = this.track;
    this.tunnel = [t.sAtFrac(0.648), t.sAtFrac(0.679)];
    this.intersections = [t.sAtFrac(0.128), t.sAtFrac(0.3), t.sAtFrac(0.823), t.sAtFrac(0.918)];
  }

  inTunnel(s: number) {
    return s > this.tunnel[0] && s < this.tunnel[1];
  }

  private geo(mat: string, x: number, z: number) {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    const key = `${mat}|${cx}|${cz}`;
    let e = this.geos.get(key);
    if (!e) this.geos.set(key, (e = { geo: new Geo(), mat, cx, cz }));
    return e.geo;
  }

  createMaterials() {
    const sc = this.scene;
    const road = pbr(sc, "road", "#ffffff", 0, 0.82);
    road.albedoTexture = roadTexture(sc);
    road.albedoTexture.anisotropicFilteringLevel = 8;
    road.zOffset = -2;
    this.roadMat = road;
    this.mats.road = road;

    const tex = (name: string, base: string, seed: number, grid = false, rough = 0.9) => {
      const m = pbr(sc, name, "#ffffff", 0, rough);
      m.albedoTexture = noiseTexture(sc, base, seed, grid);
      this.mats[name] = m;
      return m;
    };
    this.groundMat = tex("ground", "#3f443f", 3);
    tex("sidewalk", "#8b8984", 4, true);
    tex("concrete", "#9a978f", 5);
    tex("tunnel", "#8d8f93", 6, true, 0.5);
    tex("roof", "#44454a", 8);
    tex("side", "#41434a", 9);

    for (const style of ["glassBlue", "glassGold", "office", "brick", "cream", "shop"] as FacadeStyle[]) {
      const { albedo, emissive } = facadeTextures(sc, style);
      const glass = style.startsWith("glass");
      const m = pbr(sc, style, "#ffffff", glass ? 0.55 : 0, glass ? 0.16 : 0.85);
      m.albedoTexture = albedo;
      m.emissiveTexture = emissive;
      m.emissiveColor = Color3.Black();
      this.mats[style] = m;
      this.facadeMats.push(m);
    }

    const flat = (name: string, c: string, metal: number, rough: number) => (this.mats[name] = pbr(sc, name, c, metal, rough));
    flat("steel", "#8e959d", 0.8, 0.4);
    flat("barrier", "#c4c2bb", 0, 0.8);
    flat("cable", "#d8432f", 0.3, 0.5);
    flat("trunk", "#4a3426", 0, 1);
    flat("leaf", "#2f6a2f", 0, 0.9);
    flat("leaf2", "#4d7d2a", 0, 0.9);
    flat("dark", "#1c1d21", 0.3, 0.6);
    const water = flat("water", "#0e3a4d", 0.6, 0.08);
    water.zOffset = -1;

    this.lampMat = unlit(sc, "lamp", "#ffe3b0");
    this.mats.lamp = this.lampMat;
    this.tunnelLightMat = unlit(sc, "tunnelLight", "#fff2d0");
    this.mats.tunnelLight = this.tunnelLightMat;
    this.neonMat = unlit(sc, "neon", "#29e6ff");
    this.mats.neon = this.neonMat;
    this.mats.paint = unlit(sc, "paintW", "#b9bbb6");

    const pool = new StandardMaterial("pool", sc);
    pool.disableLighting = true;
    pool.emissiveColor = new Color3(1, 0.72, 0.38);
    pool.opacityTexture = radialTexture(sc);
    pool.alphaMode = Constants.ALPHA_ADD;
    pool.disableDepthWrite = true;
    pool.zOffset = -6;
    pool.alpha = 0;
    this.poolMat = pool;
    this.mats.pool = pool;

    // mirror-black puddles: barely lit, reflect the environment at night
    const puddle = new PBRMaterial("puddle", sc);
    puddle.albedoColor = new Color3(0.015, 0.016, 0.02);
    puddle.metallic = 0.95;
    puddle.roughness = 0.05;
    puddle.environmentIntensity = 2.2;
    puddle.alpha = 0.85;
    puddle.zOffset = -3;
    this.mats.puddle = puddle;

    const landmark = (name: string, c: string, metal: number, rough: number) => (this.mats[name] = pbr(sc, name, c, metal, rough));
    landmark("mosque", "#d8cfb4", 0, 0.85);
    landmark("dome", "#1f7a4d", 0.1, 0.35);
    landmark("mall", "#c9d3dc", 0.15, 0.4);
    landmark("rock", "#6b655c", 0, 0.95);

    this.lensOn = [unlit(sc, "lr", "#ff2a2a"), unlit(sc, "la", "#ffc21a"), unlit(sc, "lg", "#27ff8a")];
    this.lensOff = unlit(sc, "loff", "#141414");
  }

  /** Ribbon following the road between two lateral/height offsets. */
  private ribbon(mat: string, s0: number, s1: number, a: [number, number], b: [number, number], facing: "up" | "down" | "in" | "out", tileV = 8, tileU = 0, ds = 4) {
    const t = this.track;
    const len = s1 - s0;
    const n = Math.max(1, Math.ceil(len / ds));
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u1 = tileU ? width / tileU : 1;
    for (let k = 0; k < n; k++) {
      const sa = s0 + (len * k) / n;
      const sb = s0 + (len * (k + 1)) / n;
      const p0 = t.at(sa, a[0]);
      const p1 = t.at(sa, b[0]);
      const p2 = t.at(sb, b[0]);
      const p3 = t.at(sb, a[0]);
      const rx = Math.cos(p0.heading);
      const rz = -Math.sin(p0.heading);
      const side = Math.sign(a[0] + b[0]) || 1;
      const face: V3 =
        facing === "up" ? [0, 1, 0] : facing === "down" ? [0, -1, 0] : facing === "in" ? [-rx * side, 0, -rz * side] : [rx * side, 0, rz * side];
      this.geo(mat, p0.x, p0.z).quad(
        [p0.x, p0.y + a[1], p0.z],
        [p1.x, p1.y + b[1], p1.z],
        [p2.x, p2.y + b[1], p2.z],
        [p3.x, p3.y + a[1], p3.z],
        face,
        [0, sa / tileV, u1, sa / tileV, u1, sb / tileV, 0, sb / tileV],
      );
    }
  }

  /** Distance from a point to the nearest road centreline (coarse). */
  private roadDistance(x: number, z: number) {
    const t = this.track;
    let best = Infinity;
    for (let i = 0; i < t.n; i += 5) {
      const d = (t.x[i] - x) ** 2 + (t.z[i] - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  private inRiver(x: number, z: number, pad = 0) {
    return z > -3260 - pad && z < -2860 + pad && x > -1600 - pad && x < 2200 + pad;
  }

  private free(x: number, z: number, r: number) {
    for (const p of this.placed) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r) ** 2) return false;
    return true;
  }

  private building(x: number, z: number, w: number, dp: number, h: number, yaw: number, style: string, detail: boolean) {
    const r = this.rand;
    const base = style === "shop" ? 0 : detail && style !== "glassBlue" && style !== "glassGold" ? 6 : 0;
    if (base) this.geo("shop", x, z).box(x, base / 2, z, w + 0.3, base, dp + 0.3, yaw, undefined, 12, 24, "sides");
    // lit shop awnings projecting over the pavement
    if (base && r() < 0.7) {
      const aside = r() < 0.5 ? 1 : -1;
      const lat = aside * (w / 2 + 0.85);
      const ax = x + Math.cos(yaw) * lat;
      const az = z - Math.sin(yaw) * lat;
      this.geo(r() < 0.45 ? "neon" : "steel", x, z).box(ax, 3.55, az, 1.7, 0.15, dp * (0.6 + r() * 0.3), yaw);
      const sup = this.geo("steel", x, z);
      const sx = x + Math.cos(yaw) * aside * (w / 2 + 0.1);
      const sz = z - Math.sin(yaw) * aside * (w / 2 + 0.1);
      sup.box(sx, 3.45, sz, 0.1, 0.9, 0.1, yaw);
    }
    const g = this.geo(style, x, z);
    const roof = this.geo("roof", x, z);
    g.box(x, base + (h - base) / 2, z, w, h - base, dp, yaw, undefined, 12, 24, "sides");
    roof.box(x, h, z, w + 0.6, 0.5, dp + 0.6, yaw, undefined, 8, 8);
    if (h > 55 && r() < 0.7) {
      const h2 = h * (0.15 + r() * 0.2);
      g.box(x, h + h2 / 2, z, w * 0.65, h2, dp * 0.65, yaw, undefined, 12, 24, "sides");
      roof.box(x, h + h2, z, w * 0.68, 0.5, dp * 0.68, yaw, undefined, 8, 8);
      this.geo("steel", x, z).cone(x, h + h2, z, 0.35, 0.08, 9, 5);
      this.geo("tunnelLight", x, z).box(x, h + h2 + 9.2, z, 0.5, 0.5, 0.5);
    } else if (detail) {
      for (let k = 0; k < 2; k++) this.geo("steel", x, z).box(x + (r() - 0.5) * w * 0.5, h + 1, z + (r() - 0.5) * dp * 0.5, 2 + r() * 2, 1.6, 2, yaw);
      // rooftop water tanks and satellite dishes, a South Asian skyline staple
      if (h < 34 && r() < 0.6) {
        const tx = x + (r() - 0.5) * w * 0.55;
        const tz = z + (r() - 0.5) * dp * 0.55;
        const tank = this.geo("steel", x, z);
        tank.box(tx, h + 0.7, tz, 1.8, 1.4, 1.8, yaw);
        tank.box(tx, h + 1.6, tz, 0.2, 0.6, 0.2, yaw);
        tank.cone(tx, h + 1.9, tz, 0.5, 0.4, 0.5, 6);
      }
      if (r() < 0.35) {
        const dx = x + (r() - 0.5) * w * 0.5;
        const dz = z + (r() - 0.5) * dp * 0.5;
        this.geo("barrier", x, z).cone(dx, h + 0.6, dz, 0.9, 0.12, 1.1, 8);
        this.geo("steel", x, z).box(dx, h + 0.25, dz, 0.14, 0.5, 0.14, yaw);
      }
    }
    if (detail && h > 20 && r() < 0.16) this.geo("neon", x, z).box(x, h - 2, z, w + 0.15, 0.45, dp + 0.15, yaw, undefined, 1, 1, "sides");
    // protruding balconies on the street-facing side
    if (detail && h >= 15 && r() < 0.75) {
      const c = this.geo("concrete", x, z);
      const bside = r() < 0.5 ? 1 : -1;
      for (let by = 6; by <= h - 3.5; by += 6) {
        const lat = bside * (w / 2 + 0.55);
        const bx = x + Math.cos(yaw) * lat;
        const bz = z - Math.sin(yaw) * lat;
        c.box(bx, by, bz, 1.1, 0.14, 2.6, yaw);
        c.box(bx, by + 0.5, bz, 0.1, 0.5, 2.6, yaw);
      }
    }
  }

  buildRoad() {
    const t = this.track;
    const L = t.length;
    this.ribbon("road", 0, L, [-ROAD_HALF, 0.02], [ROAD_HALF, 0.02], "up", L / Math.round(L / 16), 0, 3);
    for (const side of [-1, 1]) {
      // concrete barrier with a reflective cap rail
      this.ribbon("barrier", 0, L, [side * 9.55, 0], [side * 9.75, 0.85], "in", 4, 1);
      this.ribbon("barrier", 0, L, [side * 9.75, 0.85], [side * 10, 0.85], "up", 4, 1);
      this.ribbon("barrier", 0, L, [side * 10, 0.85], [side * 10, 0], "out", 4, 1);
      this.ribbon("steel", 0, L, [side * 9.73, 0.92], [side * 9.82, 1.04], "in", 4);
    }
    // sidewalks at ground level, deck edges where elevated
    for (let s = 0; s < L; s += 12) {
      const e = Math.min(L, s + 12);
      const y = t.at(s + 6).y;
      for (const side of [-1, 1]) {
        if (y < 0.4 && !this.inTunnel(s)) this.ribbon("sidewalk", s, e, [side * 10, 0.06], [side * 13.5, 0.06], "up", 4, 4, 6);
        if (y >= 0.4) {
          this.ribbon("concrete", s, e, [side * 10, 0.3], [side * 10.2, -1.6], "out", 8, 2, 6);
        }
      }
      if (y >= 0.4) this.ribbon("concrete", s, e, [-10.2, -1.6], [10.2, -1.6], "down", 8, 4, 6);
    }
    // bridge piers
    for (let s = 0; s < L; s += 34) {
      const p = t.at(s);
      if (p.y > 2.6) {
        this.geo("concrete", p.x, p.z).box(p.x, (p.y - 1.6) / 2 - 0.2, p.z, 9, p.y - 1.2, 2.2, p.heading, undefined, 4, 4);
      }
    }
    // suspension towers over the river
    const towers = [t.sAtFrac(0.482), t.sAtFrac(0.518)];
    for (const s of towers) {
      const p = t.at(s);
      for (const side of [-1, 1]) {
        const q = t.at(s, side * 11.4);
        this.geo("cable", p.x, p.z).box(q.x, (p.y + 34) / 2, q.z, 1.6, p.y + 34, 2.4, p.heading);
      }
      this.geo("cable", p.x, p.z).box(p.x, p.y + 30, p.z, 24.4, 2, 1.8, p.heading);
      this.geo("cable", p.x, p.z).box(p.x, p.y + 17, p.z, 24.4, 1.2, 1.4, p.heading);
      this.geo("tunnelLight", p.x, p.z).box(p.x, p.y + 35, p.z, 1, 1, 1);
      // cables
      for (const dir of [-1, 1])
        for (let k = 1; k <= 7; k++) {
          const off = dir * k * 11;
          for (const side of [-1, 1]) {
            const a = t.at(s, side * 11.4);
            const b = t.at(s + off, side * 10.1);
            const g = this.geo("cable", a.x, a.z);
            const A: V3 = [a.x, a.y + 31, a.z];
            const B: V3 = [b.x, b.y + 0.9, b.z];
            const rx = Math.cos(a.heading) * 0.09;
            const rz = -Math.sin(a.heading) * 0.09;
            g.quad([A[0] - rx, A[1], A[2] - rz], [A[0] + rx, A[1], A[2] + rz], [B[0] + rx, B[1], B[2] + rz], [B[0] - rx, B[1], B[2] - rz], [Math.sin(a.heading), 0.4, Math.cos(a.heading)]);
            g.quad([A[0], A[1] - 0.12, A[2]], [A[0], A[1] + 0.12, A[2]], [B[0], B[1] + 0.12, B[2]], [B[0], B[1] - 0.12, B[2]], [rx * side, 0, rz * side]);
          }
        }
    }
    // ground and river
    const ground = new Geo();
    ground.quad([-3400, -0.12, -3400], [3400, -0.12, -3400], [3400, -0.12, 3400], [-3400, -0.12, 3400], [0, 1, 0], [0, 0, 420, 0, 420, 420, 0, 420]);
    const gm = ground.toMesh("ground", this.scene, this.mats.ground);
    gm.parent = this.root;
    this.receivers.push(gm);
    const water = new Geo();
    water.quad([-1600, -0.05, -3250], [2200, -0.05, -3250], [2200, -0.05, -2870], [-1600, -0.05, -2870], [0, 1, 0]);
    water.toMesh("water", this.scene, this.mats.water).parent = this.root;
    for (const z of [-2868, -3252]) this.geo("concrete", 300, z).box(300, 0.4, z, 3800, 1, 3, 0, undefined, 4, 4);
  }

  buildTunnel() {
    const [a, b] = this.tunnel;
    for (const side of [-1, 1]) {
      this.ribbon("tunnel", a, b, [side * 10.6, 0], [side * 10.6, 6.6], "in", 6, 6);
      this.ribbon("concrete", a, b, [side * 14, 0], [side * 12, 9], "out", 8, 4, 8);
      this.ribbon("tunnelLight", a + 2, b - 2, [side * 10.55, 4.6], [side * 10.55, 4.85], "in", 6);
    }
    this.ribbon("tunnel", a, b, [-10.6, 6.6], [10.6, 6.6], "down", 6, 6);
    this.ribbon("concrete", a, b, [-12, 9], [12, 9], "up", 8, 4, 8);
    const t = this.track;
    for (let s = a + 8; s < b; s += 14) {
      const p = t.at(s);
      for (const d of [-4, 4]) {
        const q = t.at(s, d);
        this.geo("tunnelLight", p.x, p.z).box(q.x, p.y + 6.5, q.z, 0.7, 0.1, 4, p.heading);
      }
    }
    for (const [s, dir] of [[a, -1], [b, 1]] as const) {
      const p = t.at(s);
      const g = this.geo("concrete", p.x, p.z);
      for (const side of [-1, 1]) {
        const q = t.at(s, side * 12.6);
        g.box(q.x, 4.8, q.z, 4, 9.6, 1.6, p.heading, undefined, 4, 4);
      }
      g.box(p.x, 8.3, p.z, 29, 3.2, 1.6, p.heading, undefined, 4, 4);
      const q = t.at(s + dir * 0.9);
      this.sign(["SKYLINE TUNNEL", "KEEP YOUR LINE"], "#0d5b3b", q.x, 8.3, q.z, p.heading + (dir > 0 ? Math.PI : 0), 10, 2.8);
    }
  }

  private signCache = new Map<string, StandardMaterial>();
  /** Single-sided sign whose face is visible to traffic travelling along `heading`. */
  private sign(lines: string[], bg: string, x: number, y: number, z: number, heading: number, w: number, h: number, fg = "#ffffff") {
    const key = lines.join("|") + bg + fg;
    let m = this.signCache.get(key);
    if (!m) {
      m = new StandardMaterial("sign" + key, this.scene);
      m.disableLighting = true;
      m.emissiveTexture = signTexture(this.scene, lines, bg, fg, 512, Math.round((512 * h) / w));
      m.diffuseColor = Color3.Black();
      this.signCache.set(key, m);
    }
    const plane = MeshBuilder.CreatePlane("sign", { width: w, height: h }, this.scene);
    plane.position.set(x, y, z);
    plane.rotation.y = heading;
    plane.material = m;
    plane.parent = this.root;
    plane.isPickable = false;
    plane.freezeWorldMatrix();
    this.chunkFor(x, z).meshes.push(plane);
  }

  private chunkFor(x: number, z: number) {
    const cx = (Math.floor(x / CHUNK) + 0.5) * CHUNK;
    const cz = (Math.floor(z / CHUNK) + 0.5) * CHUNK;
    let c = this.chunks.find((k) => k.x === cx && k.z === cz);
    if (!c) this.chunks.push((c = { x: cx, z: cz, meshes: [] }));
    return c;
  }

  /** Buildings for one stretch of road; called in slices so loading progress stays real. */
  buildBuildings(part: number, parts: number) {
    const t = this.track;
    const r = this.rand;
    const L = t.length;
    for (let s = (part * L) / parts; s < ((part + 1) * L) / parts; s += 21) {
      if (this.intersections.some((i) => Math.abs(t.delta(i, s)) < 20)) continue;
      // TEN original districts tile the buildable windows of the ring; the
      // industrial edge, grand bridge and mountain pass keep their dedicated builders.
      const f = s / L;
      const dist = districtAt(f);
      if (!dist) continue;
      for (const side of [-1, 1]) {
        for (let row = 0; row < 2; row++) {
          const d = side * (row === 0 ? 15.5 + r() * 4 : 48 + r() * 28);
          const p = t.at(s + r() * 6, d);
          const { di, accent } = pickDesign(dist, this.cityIndex++, this.designPool);
          const design = LIBRARY[di];
          const scaled: BuildingDesign = {
            ...design,
            w: Math.min(design.w, row === 0 ? 24 : 30),
            d: Math.min(design.d, row === 0 ? 20 : 28),
            h: Math.min(design.h, dist.maxH),
            accent: accent ?? design.accent,
          };
          const radius = Math.max(scaled.w, scaled.d) * 0.56;
          if (this.inRiver(p.x, p.z, radius) || this.roadDistance(p.x, p.z) < 14.5 + radius || !this.free(p.x, p.z, radius)) continue;
          this.placed.push({ x: p.x, z: p.z, r: radius });
          this.colliders.add(p.x, p.z, radius, "building");
          emitBuilding((mat) => this.geo(mat, p.x, p.z), scaled, p.x, p.z, p.heading, row === 0 ? (this.cityRich ? 0 : 1) : 1, accent);
        }
      }
    }
  }

  /** Toggles rich frontage detail (called from the quality system). */
  setCityDetail(rich: boolean) {
    this.cityRich = rich;
  }

  /** Deterministic roadside breakables, streamed per build slice. */
  buildBreakables(part: number, parts: number) {
    const t = this.track;
    if (!this.propSpecs.length) {
      this.propSpecs = planProps(t.length, {
        at: (s, lat) => {
          const p = t.at(s, lat);
          return { x: p.x, z: p.z, heading: p.heading };
        },
        inTunnel: (s) => this.inTunnel(s),
        blocked: (s) => {
          if (this.intersections.some((i) => Math.abs(t.delta(i, s)) < 20)) return true;
          const q = t.at(s, 9);
          return this.inRiver(q.x, q.z, 12) || !districtAt(s / t.length);
        },
      });
    }
    const from = (part * t.length) / parts;
    const to = ((part + 1) * t.length) / parts;
    const specs = this.propSpecs.filter((p) => p.s >= from && p.s < to);
    if (!specs.length) return;
    if (!this.propMastersBuilt) this.buildPropMasters();
    for (const spec of specs) {
      const idx = this.propAlive.length;
      const master = this.propMasters[spec.kind === "cone" ? 0 : spec.kind === "barrier" ? 1 : 2];
      const inst = master.createInstance(`prop${idx}`);
      inst.position.set(spec.x, spec.kind === "cone" ? 0.38 : spec.kind === "barrier" ? 0.34 : 1.3, spec.z);
      inst.rotation.y = spec.yaw;
      this.propInstances.push(inst);
      this.propAlive.push(true);
      this.colliders.add(spec.x, spec.z, 0.42, "prop", idx);
    }
  }

  /** One master mesh per prop kind; instances render in a single draw per kind. */
  private buildPropMasters() {
    const sc = this.scene;
    const coneMat = new StandardMaterial("coneMat", sc);
    coneMat.diffuseColor = Color3.FromHexString("#ff7a2e");
    coneMat.specularColor = new Color3(0.08, 0.08, 0.08);
    const cone = MeshBuilder.CreateCylinder("coneM", { diameterTop: 0.08, diameterBottom: 0.52, height: 0.76, tessellation: 9 }, sc);
    cone.material = coneMat;
    const barrier = MeshBuilder.CreateBox("barM", { width: 1.9, height: 0.34, depth: 0.42 }, sc);
    barrier.material = this.mats.barrier;
    const sign = MeshBuilder.CreateBox("signM", { width: 0.16, height: 2.6, depth: 0.85 }, sc);
    sign.material = this.mats.steel;
    this.propMasters = [cone, barrier, sign];
    // masters park far below the city; instances carry the visible geometry
    for (const m of this.propMasters) {
      m.position.y = -500;
      m.parent = this.root;
    }
    this.propMastersBuilt = true;
  }

  /** City collision query at a world point: smashes a prop, reports walls, or null. */
  cityHit(x: number, z: number): "break" | "wall" | null {
    const h = this.colliders.query(x, z, 1.15);
    if (!h) return null;
    if (h.kind === "prop") {
      const idx = h.prop!;
      if (!this.propAlive[idx]) return null;
      this.propAlive[idx] = false;
      this.propInstances[idx].setEnabled(false);
      return "break";
    }
    return "wall";
  }

  /** Factories, warehouses and container yards for the industrial district. */
  buildIndustrial() {
    const t = this.track;
    const r = this.rand;
    for (let i = 0; i < 460; i++) {
      const f = 0.118 + r() * 0.125;
      const s = t.sAtFrac(f);
      const side = r() < 0.5 ? -1 : 1;
      const d = side * (17 + r() * 60);
      const p = t.at(s, d);
      if (this.inRiver(p.x, p.z, 24) || this.roadDistance(p.x, p.z) < 15 || !this.free(p.x, p.z, 15)) continue;
      const yaw = p.heading;
      const kind = r();
      if (kind < 0.38) {
        // factory hall with a lit clerestory band and twin chimneys
        const w = 26 + r() * 22;
        const dp = 18 + r() * 14;
        const h = 9 + r() * 5;
        const g = this.geo("steel", p.x, p.z);
        g.box(p.x, h / 2, p.z, w, h, dp, yaw);
        this.geo("roof", p.x, p.z).box(p.x, h + 0.35, p.z, w + 0.6, 0.7, dp + 0.6, yaw);
        this.geo("tunnelLight", p.x, p.z).box(p.x, h - 1.2, p.z, w * 0.8, 0.22, dp * 0.92, yaw);
        for (let k = 0; k < 2; k++) {
          const lat = (k === 0 ? 1 : -1) * w * 0.32;
          const cx = p.x + Math.cos(yaw) * lat;
          const cz = p.z - Math.sin(yaw) * lat;
          this.geo("concrete", p.x, p.z).cone(cx, h, cz, 1.5, 1.8, 14 + r() * 12, 8);
        }
        this.placed.push({ x: p.x, z: p.z, r: Math.max(w, dp) * 0.7 });
      } else if (kind < 0.72) {
        // warehouse with loading doors facing the road
        const w = 15 + r() * 9;
        const dp = 30 + r() * 18;
        const h = 7 + r() * 3;
        const g = this.geo("steel", p.x, p.z);
        g.box(p.x, h / 2, p.z, w, h, dp, yaw);
        this.geo("roof", p.x, p.z).box(p.x, h + 0.3, p.z, w + 0.5, 0.6, dp + 0.5, yaw);
        const front = t.at(s, d - side * (dp / 2 + 0.2));
        for (let k = -2; k <= 2; k++) {
          const q = t.at(s + k * 5, d - side * (dp / 2 + 0.15));
          this.geo("dark", p.x, p.z).box(q.x, 2.2, q.z, 3.4, 3.6, 0.12, yaw);
        }
        void front;
        this.placed.push({ x: p.x, z: p.z, r: Math.max(w, dp) * 0.62 });
      } else {
        // container stacks
        const n = 2 + Math.floor(r() * 3);
        for (let k = 0; k < n; k++) {
          const q = t.at(s + (r() - 0.5) * 18, d + (r() - 0.5) * 14);
          if (this.roadDistance(q.x, q.z) < 15.5) continue;
          const mat = ["steel", "cable", "concrete", "leaf2"][Math.floor(r() * 4)];
          this.geo(mat, q.x, q.z).box(q.x, 1.3 + (r() < 0.35 ? 2.6 : 0), q.z, 6.1, 2.6, 2.5, yaw + (r() - 0.5) * 0.5);
        }
        this.placed.push({ x: p.x, z: p.z, r: 13 });
      }
    }
  }

  /** Rocky crags and forest flanks around the mountain pass, plus a distant backdrop. */
  buildMountains() {
    const t = this.track;
    const r = this.rand;
    for (let i = 0; i < 130; i++) {
      const f = 0.555 + r() * 0.235;
      const s = t.sAtFrac(f);
      const side = r() < 0.72 ? 1 : -1;
      const d = side * (70 + r() * 430);
      const p = t.at(s, d);
      if (this.inRiver(p.x, p.z, 40) || this.roadDistance(p.x, p.z) < 58 || !this.free(p.x, p.z, 30)) continue;
      const R = 60 + r() * 190;
      const h = R * (0.8 + r() * 0.9);
      const g = this.geo("rock", p.x, p.z);
      g.cone(p.x, -2, p.z, R, R * 0.62, h * 0.45, 9);
      g.cone(p.x, h * 0.4 - 2, p.z, R * 0.66, R * 0.34, h * 0.38, 9);
      g.cone(p.x, h * 0.74 - 2, p.z, R * 0.36, 0.02, h * 0.28, 8);
      this.placed.push({ x: p.x, z: p.z, r: R * 0.8 });
      // forest skirt
      for (let k = 0, m = 0; k < 10 && m < 4; k++) {
        const q = t.at(s + (r() - 0.5) * 120, d + (r() < 0.5 ? -1 : 1) * (R * 0.7 + r() * 60));
        if (this.roadDistance(q.x, q.z) < 50) continue;
        this.tree(q.x, 0, q.z);
        m++;
      }
    }
    // dense roadside forest on the pass itself
    for (let i = 0; i < 300; i++) {
      const f = 0.55 + r() * 0.24;
      const s = t.sAtFrac(f);
      const q = t.at(s, (r() < 0.5 ? -1 : 1) * (14.5 + r() * 40));
      if (this.roadDistance(q.x, q.z) < 13.5 || !this.free(q.x, q.z, 2)) continue;
      this.tree(q.x, 0, q.z);
    }
  }

  /** Landmark Pakistani places along the circuit: mosque, malls, storefronts, school, dhaba. */
  buildLandmarks() {
    const t = this.track;
    const r = this.rand;
    const mosque = (s: number) => {
      const p = t.at(s, 30);
      if (this.inRiver(p.x, p.z, 30)) return;
      const yaw = p.heading;
      const g = this.geo("mosque", p.x, p.z);
      // prayer hall with an arcade front
      g.box(p.x, 6, p.z, 26, 12, 20, yaw);
      const dome = this.geo("dome", p.x, p.z);
      // onion dome: stacked tapering drums
      dome.cone(p.x, 12, p.z, 5.2, 5.6, 1.6, 14);
      dome.cone(p.x, 13.6, p.z, 5.6, 4.2, 2.4, 14);
      dome.cone(p.x, 16, p.z, 4.2, 1.6, 3.2, 14);
      dome.cone(p.x, 19.2, p.z, 0.5, 0.12, 2.6, 6);
      for (const side of [-1, 1]) {
        const q = t.at(s, 30 + side * 14);
        const m = this.geo("mosque", q.x, q.z);
        m.box(q.x, 11, q.z, 2.6, 22, 2.6, yaw);
        m.box(q.x, 22.6, q.z, 3.2, 1.2, 3.2, yaw);
        dome.cone(q.x, 23.2, q.z, 1.4, 0.14, 3.4, 8);
        dome.cone(q.x, 26.6, q.z, 0.16, 0.05, 1.4, 5);
        for (let k = 1; k <= 3; k++) m.box(q.x, 3 + k * 5.5, q.z, 3.1, 0.35, 3.1, yaw);
      }
      this.placed.push({ x: p.x, z: p.z, r: 32 });
      const front = t.at(s + 1.2, 19.5);
      this.sign(["جامع مسجد", "JAMA MASJID"], "#0d5b3b", front.x, 8.4, front.z, p.heading + Math.PI, 9, 3);
      const glow = t.at(s + 0.9, 19);
      this.geo("tunnelLight", glow.x, glow.z).box(glow.x, 10.2, glow.z, 12, 0.25, 0.25, yaw);
    };
    const mall = (s: number, name: string, bg: string) => {
      const p = t.at(s, -27.5);
      if (this.inRiver(p.x, p.z, 40)) return;
      const yaw = p.heading;
      const g = this.geo("mall", p.x, p.z);
      g.box(p.x, 10, p.z, 34, 20, 26, yaw);
      const roof = this.geo("roof", p.x, p.z);
      roof.box(p.x, 20.2, p.z, 34.6, 0.5, 26.6, yaw);
      // glass entrance band with lit strips
      this.geo("glassBlue", p.x, p.z).box(p.x, 2.6, p.z, 34.2, 5.2, 26.2, yaw);
      for (let k = -2; k <= 2; k++) {
        const q = t.at(s + k * 6.4, -14.4);
        this.geo("tunnelLight", q.x, q.z).box(q.x, 5.4, q.z, 5, 0.3, 0.2, yaw);
      }
      const q = t.at(s, -14.1);
      this.placed.push({ x: p.x, z: p.z, r: 34 });
      this.sign([name, "شاپنگ مال · OPEN TILL 10"], bg, q.x, 12.5, q.z, p.heading + Math.PI, 16, 4.6);
    };
    const storefront = (s: number, name: string, sub: string, bg: string, fg = "#ffffff") => {
      const side = r() < 0.5 ? -1 : 1;
      const p = t.at(s, side * 14.6);
      if (this.inRiver(p.x, p.z, 16) || !this.free(p.x, p.z, 9)) return;
      const yaw = p.heading + (side > 0 ? 0 : Math.PI);
      const g = this.geo("shop", p.x, p.z);
      g.box(p.x, 3.4, p.z, 13, 6.8, 11, yaw);
      this.geo("roof", p.x, p.z).box(p.x, 6.9, p.z, 13.4, 0.4, 11.4, yaw);
      // glowing shopfront sign + window band
      this.geo("tunnelLight", p.x, p.z).box(p.x, 5.6, p.z, 11.6, 0.18, 10.8, yaw);
      this.placed.push({ x: p.x, z: p.z, r: 10 });
      const q = t.at(s, side * 9.1);
      this.sign([name, sub], bg, q.x, 6.1, q.z, q.heading + (side > 0 ? 0 : Math.PI), 9, 3.2, fg);
    };
    const showroom = (s: number, name: string, sub: string) => {
      const p = t.at(s, -15.5);
      if (this.inRiver(p.x, p.z, 18) || !this.free(p.x, p.z, 12)) return;
      const yaw = p.heading;
      const g = this.geo("mall", p.x, p.z);
      g.box(p.x, 3.6, p.z, 17, 7.2, 13, yaw);
      this.geo("glassBlue", p.x, p.z).box(p.x, 2.4, p.z, 17.2, 4.6, 13.2, yaw);
      this.geo("roof", p.x, p.z).box(p.x, 7.3, p.z, 17.4, 0.4, 13.4, yaw);
      this.geo("tunnelLight", p.x, p.z).box(p.x, 6.1, p.z, 14.5, 0.2, 12.6, yaw);
      this.placed.push({ x: p.x, z: p.z, r: 13 });
      const q = t.at(s, -9.2);
      this.sign([name, sub], "#151b2e", q.x, 6.3, q.z, q.heading + Math.PI, 10, 3.4, "#ffd23e");
    };
    const petrol = (s: number) => {
      const side = this.rand() < 0.5 ? -1 : 1;
      const p = t.at(s, side * 17);
      if (this.inRiver(p.x, p.z, 20) || !this.free(p.x, p.z, 14)) return;
      const yaw = p.heading;
      const g = this.geo("steel", p.x, p.z);
      // canopy on four columns over the forecourt
      for (const a of [-1, 1]) {
        for (const b of [-1, 1]) {
          const q = t.at(s + a * 4.5, side * (17 + b * 5.5));
          g.box(q.x, 2.75, q.z, 0.42, 5.5, 0.42, yaw);
        }
      }
      const c = t.at(s, side * 17);
      this.geo("mall", c.x, c.z).box(c.x, 5.9, c.z, 20, 0.5, 13, yaw);
      this.geo("tunnelLight", c.x, c.z).box(c.x, 5.55, c.z, 19, 0.16, 12, yaw);
      const kiosk = t.at(s + 7, side * 19);
      this.geo("shop", kiosk.x, kiosk.z).box(kiosk.x, 1.8, kiosk.z, 8, 3.6, 7, yaw);
      for (const pump of [-3.5, 3.5]) {
        const q = t.at(s + pump, side * 16.2);
        this.geo("dark", q.x, q.z).box(q.x, 0.9, q.z, 0.7, 1.8, 1.1, yaw);
        this.geo("tunnelLight", q.x, q.z).box(q.x, 1.9, q.z, 0.5, 0.18, 0.9, yaw);
      }
      const q = t.at(s, side * 10.4);
      this.placed.push({ x: p.x, z: p.z, r: 15 });
      this.sign([side > 0 ? "PETROL PUMP" : "FUEL STATION", "DIESEL · PETROL · CNG"], "#123a1f", q.x, 8.2, q.z, q.heading + (side > 0 ? 0 : Math.PI), 7, 3.2);
      // tall roadside totem
      const tt = t.at(s, side * 10.2);
      this.geo("steel", tt.x, tt.z).box(tt.x, 5, tt.z, 0.5, 10, 0.5, yaw);
    };
    const market = (s: number) => {
      const side = -1;
      const r = this.rand;
      for (let k = 0; k < 9; k++) {
        const q = t.at(s + (k - 4) * 6.5 + (r() - 0.5) * 2, side * (12.6 + r() * 2.2));
        if (this.roadDistance(q.x, q.z) < 11.5 || !this.free(q.x, q.z, 3.4)) continue;
        const stall = this.geo(["cable", "leaf2", "mall", "steel"][Math.floor(r() * 4)], q.x, q.z);
        stall.box(q.x, 1.05, q.z, 4.6, 2.1, 2.6, q.heading);
        stall.box(q.x, 2.5, q.z, 5.2, 0.14, 3.2, q.heading);
        this.geo("tunnelLight", q.x, q.z).box(q.x, 2.38, q.z, 4.4, 0.1, 2.4, q.heading);
        this.placed.push({ x: q.x, z: q.z, r: 3.6 });
      }
      const q = t.at(s, side * 10.6);
      this.sign(["SABZI MARKET", "سبزی مارکیٹ · FRESH DAILY"], "#7a3a0c", q.x, 6.6, q.z, q.heading + Math.PI, 8, 3, "#ffd23e");
    };
    mosque(t.sAtFrac(0.3));
    mall(t.sAtFrac(0.795), "EMPIRE MALL", "#1d3a6b");
    mall(t.sAtFrac(0.845), "LIBERTY MALL", "#5b1a3c");
    storefront(t.sAtFrac(0.33), "KRISPY CHICKEN", "FINGER LICKIN' GOOD", "#a3121a");
    storefront(t.sAtFrac(0.86), "MFC", "MFC SHOPPING CENTRE", "#0b6f8a");
    storefront(t.sAtFrac(0.88), "MAC BURGER", "I'M LOVIN' IT", "#b8131c", "#ffd23e");
    storefront(t.sAtFrac(0.36), "CITY SCHOOL", "CAMBRIDGE SYSTEM", "#23304a");
    storefront(t.sAtFrac(0.24), "DHABA", "دھابہ · HOT CHAI & KARAHI", "#a1500e");
    showroom(t.sAtFrac(0.9), "MOTOR CLASSIC", "LUXURY SHOWROOM");
    showroom(t.sAtFrac(0.807), "AUTO VILLA", "EXOTIC SHOWROOM");
    petrol(t.sAtFrac(0.2));
    petrol(t.sAtFrac(0.87));
    market(t.sAtFrac(0.255));
  }

  /** Glossy rain puddles scattered across the lanes. */
  buildPuddles() {
    const t = this.track;
    const L = t.length;
    const rnd = rng(777);
    for (let i = 0; i < 260; i++) {
      const s = rnd() * L;
      if (this.inTunnel(s)) continue;
      const p = t.at(s, (rnd() * 2 - 1) * 7.5);
      if (p.y > 0.4) continue;
      const rx = Math.cos(p.heading) * (1.6 + rnd() * 2.6);
      const rz = -Math.sin(p.heading) * (1.6 + rnd() * 2.6);
      const fz = Math.cos(p.heading) * (2 + rnd() * 3.5);
      const fx = Math.sin(p.heading) * (2 + rnd() * 3.5);
      this.geo("puddle", p.x, p.z).quad(
        [p.x - rx - fx, p.y + 0.03, p.z - rz - fz],
        [p.x + rx - fx, p.y + 0.03, p.z + rz - fz],
        [p.x + rx + fx, p.y + 0.03, p.z + rz + fz],
        [p.x - rx + fx, p.y + 0.03, p.z - rz + fz],
        [0, 1, 0],
      );
    }
  }

  buildSkyline() {
    const r = this.rand;
    let placed = 0;
    for (let i = 0; i < 2200 && placed < 340; i++) {
      const x = -2300 + r() * 5200;
      const z = -2700 + r() * 5200;
      const w = 18 + r() * 22;
      if (this.inRiver(x, z, w) || this.roadDistance(x, z) < 80 || !this.free(x, z, w * 0.7)) continue;
      this.placed.push({ x, z, r: w * 0.7 });
      const style = ["glassBlue", "glassGold", "office", "cream", "glassBlue"][Math.floor(r() * 5)];
      this.building(x, z, w, w * (0.7 + r() * 0.5), 30 + r() * r() * 150, r() * 0.6, style, false);
      placed++;
    }
  }

  private tree(x: number, y: number, z: number) {
    const r = this.rand;
    const k = 0.8 + r() * 0.5;
    this.geo("trunk", x, z).cone(x, y, z, 0.22 * k, 0.13 * k, 3 * k, 5);
    const leaf = this.geo(r() < 0.5 ? "leaf" : "leaf2", x, z);
    // irregular rounded crown: a main mass and two offset clumps
    const crown = (cx: number, cy: number, cz: number, rad: number) => {
      const profile = [0.05, 0.72, 1, 0.9, 0.55, 0.05];
      for (let i = 0; i < profile.length - 1; i++) leaf.cone(cx, cy + i * rad * 0.34, cz, rad * profile[i], rad * profile[i + 1], rad * 0.34, 8);
    };
    crown(x, y + 2.4 * k, z, 1.7 * k);
    crown(x + (r() - 0.5) * 1.6 * k, y + 3.3 * k, z + (r() - 0.5) * 1.6 * k, 1.15 * k);
    crown(x + (r() - 0.5) * 1.8 * k, y + 2.7 * k, z + (r() - 0.5) * 1.8 * k, 1 * k);
  }

  buildProps() {
    const t = this.track;
    const L = t.length;
    let k = 0;
    for (let s = 10; s < L - 10; s += 30, k++) {
      if (this.inTunnel(s) || this.inTunnel(s + 8) || this.inTunnel(s - 8)) continue;
      const side = k % 2 ? 1 : -1;
      const p = t.at(s);
      const q = t.at(s, side * 10.7);
      const head = t.at(s, side * 7.6);
      this.geo("steel", q.x, q.z).cone(q.x, p.y - 0.1, q.z, 0.17, 0.1, 8.4, 6);
      const mid = t.at(s, side * 9.2);
      this.geo("steel", q.x, q.z).box(mid.x, p.y + 8.3, mid.z, 3.1, 0.14, 0.14, p.heading);
      this.geo("dark", q.x, q.z).box(head.x, p.y + 8.3, head.z, 0.9, 0.22, 0.45, p.heading);
      this.geo("lamp", q.x, q.z).box(head.x, p.y + 8.16, head.z, 0.7, 0.07, 0.34, p.heading);
      // pool of light on the asphalt
      const c = t.at(s, side * 5.2);
      const front = t.at(s + 9, side * 5.2);
      const back = t.at(s - 9, side * 5.2);
      const rx = Math.cos(c.heading) * 7;
      const rz = -Math.sin(c.heading) * 7;
      this.geo("pool", c.x, c.z).quad(
        [back.x - rx, back.y + 0.09, back.z - rz],
        [back.x + rx, back.y + 0.09, back.z + rz],
        [front.x + rx, front.y + 0.09, front.z + rz],
        [front.x - rx, front.y + 0.09, front.z - rz],
        [0, 1, 0],
      );
    }
    for (let s = 24; s < L; s += 17) {
      if (this.inTunnel(s - 10) || this.inTunnel(s + 10) || this.intersections.some((i) => Math.abs(t.delta(i, s)) < 18)) continue;
      const p = t.at(s);
      if (p.y > 0.3) continue;
      for (const side of [-1, 1]) {
        if (this.rand() < 0.3) continue;
        const q = t.at(s, side * 12.4);
        if (this.roadDistance(q.x, q.z) > 10.5) this.tree(q.x, 0, q.z);
      }
    }
    // bus shelters with bench, ad panel and a litter bin — where people actually wait
    const stops: [number, number][] = [
      [0.055, 1], [0.256, -1], [0.286, 1], [0.34, -1], [0.42, 1], [0.635, 1], [0.81, -1], [0.845, 1], [0.88, -1], [0.93, 1],
    ];
    for (const [frac, side] of stops) {
      const s0 = t.sAtFrac(frac);
      if (this.inTunnel(s0)) continue;
      const p = t.at(s0);
      if (p.y > 0.5) continue;
      const q = t.at(s0, side * 13.9);
      const yaw = p.heading;
      const st = this.geo("steel", q.x, q.z);
      const roof = this.geo("roof", q.x, q.z);
      // two posts + roof slab
      for (const off of [-2.1, 2.1]) {
        const q2 = t.at(s0 + off, side * 13.9);
        st.box(q2.x, q2.y + 1.35, q2.z, 0.14, 2.7, 0.14, yaw);
      }
      roof.box(q.x, q.y + 2.82, q.z, 5, 0.12, 1.8, yaw);
      // back wall of glass + ad panel lit from inside
      const back = t.at(s0, side * 14.7);
      const gl = this.geo("glassBlue", back.x, back.z);
      gl.box(back.x, back.y + 1.35, back.z, 4.6, 2.5, 0.12, yaw);
      const ad = t.at(s0 + 2.1, side * 13.6);
      this.geo("neon", ad.x, ad.z).box(ad.x, ad.y + 1.6, ad.z, 1.5, 1, 0.1, yaw);
      // bench + bin on the pavement
      const bench = t.at(s0 - 0.4, side * 13.4);
      const bc = this.geo("concrete", bench.x, bench.z);
      bc.box(bench.x, bench.y + 0.55, bench.z, 3.4, 0.12, 0.55, yaw);
      for (const off of [-1.4, 1.4]) {
        const q3 = t.at(s0 - 0.4 + off, side * 13.4);
        bc.box(q3.x, q3.y + 0.27, q3.z, 0.12, 0.55, 0.45, yaw);
      }
      const bin = t.at(s0 + 3.2, side * 13.2);
      this.geo("barrier", bin.x, bin.z).cone(bin.x, bin.y + 0.42, bin.z, 0.26, 0.24, 0.84, 8);
    }
    // park greenery in open ground
    for (let i = 0, n = 0; i < 3000 && n < 700; i++) {
      const s = this.rand() * L;
      const p = t.at(s, (this.rand() < 0.5 ? -1 : 1) * (18 + this.rand() * 55));
      if (this.inTunnel(s) || this.inRiver(p.x, p.z, 4) || this.roadDistance(p.x, p.z) < 15 || !this.free(p.x, p.z, 2)) continue;
      this.tree(p.x, 0, p.z);
      n++;
    }
    // overhead gantries and roadside signs
    const gantries = [
      [0.055, "RACING ZONE", "STREET RUSH GRAND TOUR"],
      [0.245, "INDUSTRIAL PORT", "HEAVY VEHICLES KEEP RIGHT"],
      [0.315, "DOWNTOWN", "CITY CENTRE"],
      [0.445, "GRAND BRIDGE", "RIVER CROSSING — SLOW DOWN"],
      [0.575, "MOUNTAIN PASS", "TUNNEL AHEAD — DIP LIGHTS"],
      [0.81, "GOLDEN MILE", "LUXURY DISTRICT"],
      [0.945, "START / FINISH", "1 KM — FINAL STRAIGHT"],
    ] as const;
    for (const [c, a, b] of gantries) {
      const s = t.sAtFrac(c);
      const p = t.at(s);
      for (const side of [-1, 1]) {
        const q = t.at(s, side * 10.5);
        this.geo("steel", p.x, p.z).box(q.x, p.y + 3.8, q.z, 0.4, 7.6, 0.4, p.heading);
      }
      this.geo("steel", p.x, p.z).box(p.x, p.y + 7.6, p.z, 21.4, 0.4, 0.4, p.heading);
      const front = t.at(s - 1.2, 3.8);
      this.sign([a, b], "#0b4f8a", front.x, p.y + 6.7, front.z, p.heading, 9, 2.6);
    }
    for (let k = 0; k < 24; k++) {
      const s = t.sAtFrac(k / 24 + 0.01);
      if (this.inTunnel(s)) continue;
      const q = t.at(s, 10.9);
      this.geo("steel", q.x, q.z).box(q.x, q.y + 1.4, q.z, 0.12, 2.8, 0.12);
      const lim = ["80", "120", "60", "100"][k % 4];
      this.sign([lim, "KM/H"], "#a3141c", q.x, q.y + 3.3, q.z, q.heading, 1.4, 1.4);
    }
    // billboards with in-world brands
    const boards: [number, string, string, string][] = [
      [0.045, "STREET RUSH", "OWN THE ROAD. RULE THE RACE.", "#b01030"],
      [0.325, "VOLTA ENERGY", "CHARGE THE NIGHT", "#4b16a8"],
      [0.775, "NOVA COLA", "TASTE ORBIT", "#c2410c"],
      [0.902, "TORO V10", "BUILT TO FLY", "#0f766e"],
    ];
    for (const [c, a, b, col] of boards) {
      const s = t.sAtFrac(c);
      const q = t.at(s, 14);
      this.geo("dark", q.x, q.z).box(q.x, 5, q.z, 0.6, 10, 0.6);
      this.sign([a, b], col, q.x, 11.5, q.z, q.heading - 0.25, 11, 4.4);
    }
  }

  buildIntersections() {
    const t = this.track;
    this.intersections.forEach((s, idx) => {
      const p = t.at(s);
      const paint = this.geo("paint", p.x, p.z);
      for (const off of [-9, 9]) {
        for (let d = -8; d <= 8; d += 1.6) {
          const q = t.at(s + off, d);
          paint.box(q.x, q.y + 0.035, q.z, 0.8, 0.01, 3.2, q.heading, undefined, 1, 1, "top");
        }
      }
      for (const dir of [1, -1]) {
        const q = t.at(s - dir * 11.6, dir * 4.1);
        paint.box(q.x, q.y + 0.036, q.z, 7.8, 0.01, 0.45, q.heading, undefined, 1, 1, "top");
      }
      // side streets
      for (const side of [-1, 1]) {
        this.cross(s, side);
      }
      // signal heads, one per travel direction
      const lenses: Mesh[][] = [[], [], []];
      for (const dir of [1, -1]) {
        const at = s + dir * 10;
        const post = t.at(at, dir * 10.6);
        const mid = t.at(at, dir * 6.6);
        const g = this.geo("dark", p.x, p.z);
        g.cone(post.x, post.y, post.z, 0.2, 0.16, 6.6, 6);
        g.box(mid.x, mid.y + 6.5, mid.z, 8.2, 0.18, 0.18, post.heading);
        for (const d of [6, 2.4]) {
          const h = t.at(at, dir * d);
          g.box(h.x, h.y + 5.75, h.z, 0.55, 1.6, 0.35, h.heading);
          const face = t.at(at - dir * 0.2, dir * d);
          [0.5, 0, -0.5].forEach((dy, li) => {
            const disc = MeshBuilder.CreateDisc("lens", { radius: 0.19, tessellation: 10, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
            disc.position.set(face.x, face.y + 5.75 + dy, face.z);
            disc.rotation.y = h.heading;
            disc.material = this.lensOff;
            disc.parent = this.root;
            disc.isPickable = false;
            disc.freezeWorldMatrix();
            lenses[li].push(disc);
            this.chunkFor(face.x, face.z).meshes.push(disc);
          });
        }
      }
      // merge lenses of the same colour into one mesh per signal
      const merged = lenses.map((set) => {
        const m = Mesh.MergeMeshes(set, true, true)!;
        m.parent = this.root;
        m.isPickable = false;
        for (const c of this.chunks) c.meshes = c.meshes.filter((x) => !set.includes(x as Mesh));
        return m;
      });
      this.signals.push({ s, offset: idx * 7.3, state: "green", lenses: merged });
    });
  }

  private cross(s: number, side: number) {
    const t = this.track;
    const p = t.at(s);
    const rx = Math.cos(p.heading) * side;
    const rz = -Math.sin(p.heading) * side;
    const fx = Math.sin(p.heading) * 7;
    const fz = Math.cos(p.heading) * 7;
    const a = 10.1;
    const b = 90;
    this.geo("side", p.x, p.z).quad(
      [p.x + rx * a - fx, 0.085, p.z + rz * a - fz],
      [p.x + rx * a + fx, 0.085, p.z + rz * a + fz],
      [p.x + rx * b + fx, 0.085, p.z + rz * b + fz],
      [p.x + rx * b - fx, 0.085, p.z + rz * b - fz],
      [0, 1, 0],
      [0, 0, 2, 0, 2, 10, 0, 10],
    );
    for (let d = 16; d < 80; d += 8) this.geo("paint", p.x, p.z).box(p.x + rx * d, 0.095, p.z + rz * d, 3.5, 0.01, 0.2, p.heading, undefined, 1, 1, "top");
    for (let d = a; d < 90; d += 12) this.placed.push({ x: p.x + rx * d, z: p.z + rz * d, r: 9 });
  }

  /** Turns accumulated geometry into frozen, chunked meshes. Returns progress 0..1 via generator. */
  *finalize() {
    const list = [...this.geos.values()];
    for (let k = 0; k < list.length; k++) {
      const e = list[k];
      if (e.geo.empty) continue;
      const mesh = e.geo.toMesh(`${e.mat}_${e.cx}_${e.cz}`, this.scene, this.mats[e.mat]);
      mesh.parent = this.root;
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
      this.chunkFor((e.cx + 0.5) * CHUNK, (e.cz + 0.5) * CHUNK).meshes.push(mesh);
      if (["road", "sidewalk", "side", "concrete"].includes(e.mat)) this.receivers.push(mesh);
      if (["office", "cream", "brick", "glassBlue", "glassGold", "shop", "leaf", "leaf2", "cable"].includes(e.mat)) this.casters.push(mesh);
      if (k % 25 === 24) yield k / list.length;
    }
    this.geos.clear();
    this.placed = [];
  }

  /** Distance-based level of detail: whole chunks drop out beyond the fog. */
  cull(x: number, z: number, view: number) {
    const lim = (view + CHUNK * 0.75) ** 2;
    for (const c of this.chunks) {
      const on = (c.x - x) ** 2 + (c.z - z) ** 2 < lim;
      if (c.meshes.length && c.meshes[0].isEnabled(false) !== on) for (const m of c.meshes) m.setEnabled(on);
    }
  }

  updateSignals(time: number) {
    for (const sig of this.signals) {
      const t = (time + sig.offset) % 26;
      const state = t < 17 ? "green" : t < 19.5 ? "yellow" : "red";
      if (state !== sig.state || sig.lenses[0].material === this.lensOff && sig.lenses[2].material === this.lensOff) {
        sig.state = state;
        sig.lenses[0].material = state === "red" ? this.lensOn[0] : this.lensOff;
        sig.lenses[1].material = state === "yellow" ? this.lensOn[1] : this.lensOff;
        sig.lenses[2].material = state === "green" ? this.lensOn[2] : this.lensOff;
      }
    }
  }

  applyWeather(night: number, wet: number, env: BaseTexture, envI: number) {
    const glow = night * 0.95;
    for (const m of this.facadeMats) m.emissiveColor.set(glow, glow, glow);
    this.poolMat.alpha = Math.max(0, night - 0.2) * 0.5;
    this.lampMat.emissiveColor.set(0.35 + night * 0.65, 0.33 + night * 0.57, 0.3 + night * 0.35);
    this.neonMat.emissiveColor.set(0.1 + night * 0.1, 0.35 + night * 0.55, 0.4 + night * 0.6);
    this.tunnelLightMat.emissiveColor.set(1, 0.93, 0.78);
    // wet asphalt: darker, glossier and far more reflective
    const road = this.roadMat;
    road.roughness = 0.82 - wet * 0.68;
    road.metallic = wet * 0.35;
    const a = 1 - wet * 0.4;
    road.albedoColor.set(a, a, a * (1 + wet * 0.08));
    road.environmentIntensity = 0.7 + wet * 0.9;
    this.groundMat.roughness = 0.95 - wet * 0.55;
    (this.mats.sidewalk as PBRMaterial).roughness = 0.9 - wet * 0.6;
    this.scene.environmentTexture = env;
    this.scene.environmentIntensity = envI;
  }
}
