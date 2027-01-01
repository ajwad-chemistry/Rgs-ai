import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import type { Scene } from "@babylonjs/core/scene";
import type { Material } from "@babylonjs/core/Materials/material";

export type V3 = [number, number, number];
export type RGB = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export function hexRGB(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  // vertex colours are consumed in linear space by PBR
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255].map((c) => Math.pow(c, 2.2)) as RGB;
}

/** Accumulates triangles so thousands of static parts become a handful of draw calls. */
export class Geo {
  p: number[] = [];
  n: number[] = [];
  uv: number[] = [];
  c: number[] = [];
  i: number[] = [];

  get empty() {
    return this.i.length === 0;
  }

  vert(p: V3, n: V3, u = 0, v = 0, col: RGB = [1, 1, 1]) {
    const id = this.p.length / 3;
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.c.push(col[0], col[1], col[2], 1);
    return id;
  }

  /** Adds a triangle wound so that it faces along `facing` (Babylon left-handed convention). */
  face(a: number, b: number, c: number, facing: V3) {
    const P = (k: number): V3 => [this.p[k * 3], this.p[k * 3 + 1], this.p[k * 3 + 2]];
    const g = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    if (dot(g, facing) > 0) this.i.push(a, c, b);
    else this.i.push(a, b, c);
  }

  /** Quad with corners in ring order. */
  quad(a: V3, b: V3, c: V3, d: V3, facing: V3, uvs: number[] = [0, 0, 1, 0, 1, 1, 0, 1], col?: RGB) {
    let nn = norm(cross(sub(b, a), sub(c, a)));
    if (dot(nn, nn) < 0.5 || Math.hypot(...cross(sub(b, a), sub(c, a))) < 1e-6) nn = norm(cross(sub(c, a), sub(d, a)));
    if (dot(nn, facing) < 0) nn = [-nn[0], -nn[1], -nn[2]];
    const i0 = this.vert(a, nn, uvs[0], uvs[1], col);
    const i1 = this.vert(b, nn, uvs[2], uvs[3], col);
    const i2 = this.vert(c, nn, uvs[4], uvs[5], col);
    const i3 = this.vert(d, nn, uvs[6], uvs[7], col);
    this.face(i0, i1, i2, nn);
    this.face(i0, i2, i3, nn);
  }

  /** Box centred at (x,y,z), rotated by yaw. UVs are in world units divided by the tile size. */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, col?: RGB, tileU = 1, tileV = 1, faces = "all" as "all" | "sides" | "top") {
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const P = (lx: number, ly: number, lz: number): V3 => [x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs];
    const D = (lx: number, lz: number): V3 => [lx * cs + lz * sn, 0, -lx * sn + lz * cs];
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    const uvr = (w: number, h: number) => [w / tileU, 0, 0, 0, 0, h / tileV, w / tileU, h / tileV];
    if (faces !== "top") {
      this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz), D(0, 1), uvr(sx, sy), col);
      this.quad(P(hx, -hy, -hz), P(-hx, -hy, -hz), P(-hx, hy, -hz), P(hx, hy, -hz), D(0, -1), uvr(sx, sy), col);
      this.quad(P(hx, -hy, hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), D(1, 0), uvr(sz, sy), col);
      this.quad(P(-hx, -hy, -hz), P(-hx, -hy, hz), P(-hx, hy, hz), P(-hx, hy, -hz), D(-1, 0), uvr(sz, sy), col);
    }
    if (faces !== "sides") this.quad(P(-hx, hy, -hz), P(hx, hy, -hz), P(hx, hy, hz), P(-hx, hy, hz), [0, 1, 0], uvr(sx, sz), col);
    if (faces === "all") this.quad(P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, -hy, -hz), P(-hx, -hy, -hz), [0, -1, 0], uvr(sx, sz), col);
  }

  /** Tapered prism around the Y axis (tree trunks, poles, canopies). */
  cone(x: number, y: number, z: number, r0: number, r1: number, h: number, seg: number, col?: RGB) {
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const b = ((k + 1) / seg) * Math.PI * 2;
      const m = (a + b) / 2;
      this.quad(
        [x + Math.cos(a) * r0, y, z + Math.sin(a) * r0],
        [x + Math.cos(b) * r0, y, z + Math.sin(b) * r0],
        [x + Math.cos(b) * r1, y + h, z + Math.sin(b) * r1],
        [x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1],
        [Math.cos(m), 0.2, Math.sin(m)],
        undefined,
        col,
      );
    }
  }

  toMesh(name: string, scene: Scene, material: Material, opts: { colors?: boolean; updatable?: boolean } = {}) {
    const mesh = new Mesh(name, scene);
    const vd = new VertexData();
    vd.positions = this.p;
    vd.normals = this.n;
    vd.uvs = this.uv;
    if (opts.colors) vd.colors = this.c;
    vd.indices = this.i;
    vd.applyToMesh(mesh, opts.updatable);
    mesh.material = material;
    mesh.isPickable = false;
    return mesh;
  }
}
