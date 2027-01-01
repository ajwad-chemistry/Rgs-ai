/**
 * STREET RUSH city engine — design → geometry emitter.
 *
 * Turns a BuildingDesign into chunk-merged geometry through the world's Geo
 * pipeline (thousands of buildings, a handful of draw calls). Three build
 * levels act as build-time LOD: LOD0 = full detail (entrance, window bands,
 * LED accents, roof structures), LOD1 = massing + roof slab, LOD2 = core
 * silhouette for the far skyline. Facades resolve onto the world's existing
 * PBR facade textures — zero material duplication.
 */
import type { Geo } from "../geo";
import type { BuildingDesign } from "./library";

type GeoSink = (mat: string) => Geo;

/** Maps a design facade onto an existing world material key. */
export function facadeMat(d: BuildingDesign): string {
  switch (d.facade) {
    case "curtain":
      return d.style === "luxury" || d.style === "coastal" ? "glassGold" : "glassBlue";
    case "glassband":
    case "panel":
      return "office";
    case "brick":
      return "brick";
    case "metal":
      return "steel";
    case "concrete":
      return "concrete";
    default:
      return "cream";
  }
}

interface Mass {
  dx: number;
  dz: number;
  sx: number;
  sz: number;
  y: number;
  sy: number;
  yaw: number;
}

/** Massing boxes (and cylinders) for a silhouette, centred on (0,0), axis-aligned to yaw later. */
function masses(d: BuildingDesign): { boxes: Mass[]; cyl?: { r: number; y: number } } {
  const h = d.h;
  const b: Mass[] = [];
  const sb = Math.min(0.4, d.setback);
  const seg = (i: number, n: number, shrink: number, twist = 0): Mass => ({
    dx: 0,
    dz: 0,
    sx: d.w * (1 - shrink * i),
    sz: d.d * (1 - shrink * i),
    y: (h / n) * (i + 0.5),
    sy: h / n,
    yaw: twist * i,
  });
  switch (d.silhouette) {
    case "slab":
      b.push({ dx: 0, dz: 0, sx: d.w, sz: d.d, y: h / 2, sy: h, yaw: 0 });
      break;
    case "tower":
      b.push(seg(0, 1, 0));
      break;
    case "stepped":
      b.push(seg(0, 3, sb), seg(1, 3, sb), seg(2, 3, sb));
      break;
    case "tapered":
      b.push(seg(0, 3, sb * 0.5), seg(1, 3, sb * 0.5), seg(2, 3, sb * 0.5));
      break;
    case "twisted":
      b.push(seg(0, 3, sb * 0.4, 0.14), seg(1, 3, sb * 0.4, 0.14), seg(2, 3, sb * 0.4, 0.14));
      break;
    case "twin":
      b.push(
        { dx: -d.w * 0.26, dz: 0, sx: d.w * 0.44, sz: d.d, y: h / 2, sy: h, yaw: 0 },
        { dx: d.w * 0.26, dz: 0, sx: d.w * 0.44, sz: d.d, y: h / 2, sy: h, yaw: 0 },
        { dx: 0, dz: 0, sx: d.w * 0.5, sz: d.d * 0.4, y: h * 0.78, sy: h * 0.12, yaw: 0 },
      );
      break;
    case "L":
      b.push(
        { dx: -d.w * 0.1, dz: 0, sx: d.w * 0.8, sz: d.d, y: h / 2, sy: h, yaw: 0 },
        { dx: d.w * 0.32, dz: d.d * 0.28, sx: d.w * 0.36, sz: d.d * 0.46, y: h / 2, sy: h, yaw: 0 },
      );
      break;
    case "U":
      b.push(
        { dx: 0, dz: -d.d * 0.14, sx: d.w, sz: d.d * 0.62, y: h / 2, sy: h, yaw: 0 },
        { dx: -d.w * 0.34, dz: d.d * 0.24, sx: d.w * 0.3, sz: d.d * 0.52, y: h / 2, sy: h, yaw: 0 },
        { dx: d.w * 0.34, dz: d.d * 0.24, sx: d.w * 0.3, sz: d.d * 0.52, y: h / 2, sy: h, yaw: 0 },
      );
      break;
    case "cyl":
      return { boxes: [], cyl: { r: Math.max(4, d.w / 2), y: h / 2 } };
    case "wedge":
      b.push(
        { dx: -d.w * 0.12, dz: 0, sx: d.w * 0.76, sz: d.d, y: h / 2, sy: h, yaw: 0.16 },
        { dx: d.w * 0.28, dz: -d.d * 0.05, sx: d.w * 0.44, sz: d.d * 0.7, y: h * 0.4, sy: h * 0.8, yaw: -0.3 },
      );
      break;
    case "angular":
      b.push(
        { dx: -d.w * 0.08, dz: -d.d * 0.05, sx: d.w * 0.7, sz: d.d * 0.8, y: h / 2, sy: h, yaw: 0.2 },
        { dx: d.w * 0.22, dz: d.d * 0.1, sx: d.w * 0.5, sz: d.d * 0.62, y: h * 0.36, sy: h * 0.72, yaw: -0.24 },
      );
      break;
  }
  return { boxes: b };
}

/** Emits one building. Returns the footprint radius used for collision. */
export function emitBuilding(geo: GeoSink, d: BuildingDesign, x: number, z: number, yaw: number, lod: 0 | 1 | 2, accent?: string): number {
  const { boxes, cyl } = masses(d);
  const body = facadeMat(d);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const place = (mx: number, mz: number) => ({ px: x + cos * mx + sin * mz, pz: z - sin * mx + cos * mz });

  if (lod === 2) {
    const p = place(0, 0);
    if (cyl) geo(body).cone(p.px, cyl.y, p.pz, cyl.r, cyl.r, d.h, 10);
    else geo(body).box(p.px, d.h / 2, p.pz, d.w, d.h, d.d, yaw, undefined, 12, 24, "sides");
    geo("roof").box(p.px, d.h + 0.25, p.pz, d.w * 0.8, 0.5, d.d * 0.8, yaw, undefined, 8, 8);
    return Math.max(d.w, d.d) * 0.56;
  }

  // massing
  for (const m of boxes) {
    const p = place(m.dx, m.dz);
    geo(body).box(p.px, m.y, p.pz, m.sx, m.sy, m.sz, yaw + m.yaw, undefined, 12, 24, "sides");
  }
  if (cyl) {
    const p = place(0, 0);
    geo(body).cone(p.px, cyl.y, p.pz, cyl.r, cyl.r, d.h, 14);
  }

  // roof slab everywhere; structures only on LOD0
  {
    const p = place(0, 0);
    geo("roof").box(p.px, d.h + 0.22, p.pz, d.w * 0.72, 0.44, d.d * 0.72, yaw, undefined, 8, 8);
  }

  if (lod === 1) return Math.max(d.w, d.d) * 0.56;

  // ── LOD0 detail ──────────────────────────────────────────────
  // entrance treatment on the street face
  const e = place(0, d.d / 2 + 0.9);
  if (d.entrance === "canopy") {
    geo("steel").box(e.px, 3.6, e.pz, d.w * 0.4, 0.16, 1.8, yaw);
  } else if (d.entrance === "portal") {
    geo(body).box(e.px, 2.2, e.pz, d.w * 0.34, 4.4, 1.2, yaw);
  } else if (d.entrance === "colonnade") {
    for (let k = -1; k <= 1; k++) {
      const c = place(k * d.w * 0.22, d.d / 2 + 1.1);
      geo("concrete").box(c.px, 2.6, c.pz, 0.8, 5.2, 0.8, yaw);
    }
    geo("concrete").box(x, 5.4, z + cos * (d.d / 2 + 1.1), d.w * 0.8, 0.4, 1.3, yaw);
  } else if (d.entrance === "storefront") {
    geo("shop").box(e.px, 1.7, e.pz, d.w * 0.7, 3.4, 1.4, yaw, undefined, 12, 24, "sides");
  }

  // window bands: horizontal glazing strips each ~5 floors (capped for cost)
  const bands = Math.max(1, Math.min(5, Math.floor(d.floors / 5)));
  const bandMat = d.facade === "curtain" ? body : "office";
  for (let k = 1; k <= bands; k++) {
    const y = (d.h / (bands + 1)) * k;
    for (const side of [-1, 1]) {
      const p = place(side * (d.w / 2 + 0.08), 0);
      geo(bandMat).box(p.px, y, p.pz, 0.14, Math.max(0.7, d.h / (bands + 1) * 0.34), d.d * 0.62, yaw, undefined, 1, 1, "sides");
    }
  }

  // LED accent strips (district colour or the design's own) for lit designs
  const strip = accent ?? (d.lit > 0.55 ? d.accent : null);
  if (strip) {
    const p = place(0, 0);
    geo("neon").box(p.px, d.h - 0.5, p.pz, d.w * 0.9, 0.22, d.d * 0.9, yaw, undefined, 1, 1, "sides");
  }

  // roof structure
  const rp = place(0, 0);
  switch (d.roof) {
    case "mech": {
      geo("steel").box(rp.px + d.w * 0.14, d.h + 1.4, rp.pz, d.w * 0.3, 1.9, d.d * 0.3, yaw);
      geo("steel").box(rp.px - d.w * 0.2, d.h + 0.9, rp.pz + d.d * 0.1, 1.2, 1.2, 1.2, yaw);
      break;
    }
    case "helipad": {
      geo("steel").cone(rp.px, d.h + 0.6, rp.pz, d.w * 0.24, d.w * 0.24, 0.5, 12);
      geo("neon").box(rp.px, d.h + 0.95, rp.pz, d.w * 0.2, 0.08, d.w * 0.2, yaw);
      break;
    }
    case "garden": {
      geo("ground").box(rp.px, d.h + 0.5, rp.pz, d.w * 0.5, 0.4, d.d * 0.5, yaw, [0.22, 0.52, 0.24]);
      for (let k = 0; k < 3; k++) {
        const q = place((k - 1) * d.w * 0.16, d.d * 0.08);
        geo("ground").cone(q.px, d.h + 1.5, q.pz, 0.7, 0.3, 1.7, 6, [0.24, 0.55, 0.26]);
      }
      break;
    }
    case "spire": {
      const tip = d.h + d.w * 0.55;
      geo("steel").cone(rp.px, d.h + (tip - d.h) / 2, rp.pz, d.w * 0.16, 0.06, tip - d.h, 6);
      geo("neon").box(rp.px, tip + 0.3, rp.pz, 0.5, 0.5, 0.5);
      break;
    }
    case "antenna": {
      geo("steel").box(rp.px, d.h + 6, rp.pz, 0.26, 12, 0.26, yaw);
      geo("neon").box(rp.px, d.h + 12.4, rp.pz, 0.5, 0.5, 0.5);
      break;
    }
    case "dome": {
      geo("concrete").cone(rp.px, d.h + 1.4, rp.pz, d.w * 0.3, 0.02, 2.8, 10);
      break;
    }
    case "arch": {
      // barrel roof: vertical slabs of varying height across the footprint
      const steps = 5;
      for (let k = 0; k < steps; k++) {
        const t = (k / (steps - 1)) * 2 - 1;
        const arc = Math.sqrt(Math.max(0, 1 - t * t));
        const p = place(0, t * d.d * 0.42);
        geo("steel").box(p.px, d.h + arc * 2.4, p.pz, d.w, 0.7, d.d / steps + 0.3, yaw);
      }
      break;
    }
    case "tank": {
      const p = place(d.w * 0.16, -d.d * 0.12);
      geo("steel").box(p.px, d.h + 0.8, p.pz, 1.8, 1.4, 1.8, yaw);
      geo("steel").cone(p.px, d.h + 1.9, p.pz, 0.5, 0.4, 0.5, 6);
      break;
    }
    case "canopy": {
      geo("steel").box(rp.px, d.h + 0.9, rp.pz, d.w * 1.08, 0.35, d.d * 1.08, yaw);
      break;
    }
    case "flat":
      break;
  }

  return Math.max(d.w, d.d) * 0.56;
}
