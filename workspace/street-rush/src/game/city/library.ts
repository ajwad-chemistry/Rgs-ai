/**
 * STREET RUSH city engine — original parametric building library.
 *
 * 200 unique building designs across ten categories (A–J). Every design is a
 * deterministic parameter set (seeded RNG) with its own silhouette, massing,
 * facade, roof structure, entrance treatment, accent colour and night
 * lighting density. Designs are data only — geometry is emitted by
 * `builder.ts` into the world's chunk-merged Geo pipeline, so hundreds of
 * buildings still render in a handful of draw calls.
 *
 * Silhouettes: slab, tower, stepped, tapered, twisted, twin, L, U, cyl,
 * wedge, angular. Roofs: flat, mech, helipad, garden, spire, antenna, dome,
 * arch, tank, canopy. Facades map onto the world's existing PBR facade
 * texture system (glassBlue/glassGold/office/brick/cream/shop) — no
 * duplicated materials are created.
 */

export type BuildingCat =
  | "skyscraper"
  | "residential"
  | "commercial"
  | "industrial"
  | "hotel"
  | "shopping"
  | "roadside"
  | "landmark"
  | "parking"
  | "service";

export type Style =
  | "contemporary"
  | "futuristic"
  | "glass"
  | "industrial"
  | "luxury"
  | "minimalist"
  | "coastal"
  | "dense"
  | "commercial"
  | "mixed";

export type Silhouette = "slab" | "tower" | "stepped" | "tapered" | "twisted" | "twin" | "L" | "U" | "cyl" | "wedge" | "angular";
export type Roof = "flat" | "mech" | "helipad" | "garden" | "spire" | "antenna" | "dome" | "arch" | "tank" | "canopy";
export type Facade = "curtain" | "concrete" | "panel" | "brick" | "ceramic" | "metal" | "glassband" | "mixed";
export type Entrance = "canopy" | "portal" | "colonnade" | "storefront" | "none";

export interface BuildingDesign {
  id: string;
  cat: BuildingCat;
  style: Style;
  silhouette: Silhouette;
  floors: number;
  /** footprint, metres (w across the road, d along it at emit time) */
  w: number;
  d: number;
  h: number;
  /** 0..0.4 upper-mass reduction for stepped/tapered massing */
  setback: number;
  roof: Roof;
  facade: Facade;
  /** window frame prominence 0..1 (drives banding on the emit side) */
  frame: number;
  entrance: Entrance;
  /** hex accent colour for LED strips / signage (world "neon" material tint) */
  accent: string;
  /** 0..1 share of windows lit at night */
  lit: number;
  landmark?: true;
}

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACCENTS = ["#29e6ff", "#ff2e55", "#ffb020", "#8f6cff", "#3dff9e", "#ff7a2e", "#ffd75e", "#5ec6ff"];
const CATS: Array<{ cat: BuildingCat; count: number; h: [number, number]; w: [number, number]; d: [number, number]; sil: Silhouette[]; roofs: Roof[]; facades: Facade[]; ent: Entrance[]; styles: Style[]; landmark?: boolean }> = [
  { cat: "skyscraper", count: 35, h: [58, 178], w: [16, 30], d: [16, 30], sil: ["tower", "stepped", "tapered", "twisted", "twin", "cyl", "angular"], roofs: ["helipad", "spire", "antenna", "mech", "dome"], facades: ["curtain", "glassband", "panel"], ent: ["canopy", "portal", "colonnade"], styles: ["glass", "contemporary", "futuristic", "luxury"] },
  { cat: "residential", count: 35, h: [12, 48], w: [12, 24], d: [10, 20], sil: ["slab", "L", "U", "tower", "stepped"], roofs: ["tank", "mech", "flat", "arch"], facades: ["brick", "concrete", "ceramic", "mixed"], ent: ["portal", "canopy", "none"], styles: ["dense", "contemporary", "mixed", "minimalist"] },
  { cat: "commercial", count: 30, h: [8, 26], w: [12, 26], d: [10, 22], sil: ["slab", "L", "wedge", "tower", "angular"], roofs: ["flat", "mech", "canopy"], facades: ["mixed", "panel", "ceramic", "glassband"], ent: ["storefront", "canopy"], styles: ["commercial", "contemporary", "minimalist"] },
  { cat: "industrial", count: 20, h: [6, 15], w: [18, 34], d: [14, 28], sil: ["slab", "L", "wedge"], roofs: ["arch", "mech", "flat"], facades: ["metal", "concrete"], ent: ["portal", "none"], styles: ["industrial"] },
  { cat: "hotel", count: 15, h: [30, 88], w: [16, 28], d: [14, 26], sil: ["tower", "stepped", "cyl", "twin", "slab"], roofs: ["garden", "canopy", "helipad", "antenna"], facades: ["curtain", "glassband", "ceramic"], ent: ["colonnade", "canopy", "portal"], styles: ["luxury", "coastal", "contemporary"] },
  { cat: "shopping", count: 15, h: [10, 22], w: [20, 34], d: [16, 28], sil: ["slab", "U", "wedge"], roofs: ["canopy", "flat", "mech"], facades: ["glassband", "panel", "mixed"], ent: ["storefront", "colonnade"], styles: ["commercial", "contemporary"] },
  { cat: "roadside", count: 20, h: [5, 12], w: [7, 14], d: [6, 12], sil: ["slab", "wedge", "tower"], roofs: ["flat", "tank"], facades: ["brick", "mixed", "concrete"], ent: ["storefront", "none"], styles: ["dense", "mixed", "commercial"] },
  { cat: "landmark", count: 15, h: [46, 165], w: [18, 34], d: [18, 34], sil: ["twisted", "tapered", "cyl", "angular", "stepped", "twin", "wedge"], roofs: ["spire", "dome", "antenna", "helipad"], facades: ["curtain", "panel", "glassband"], ent: ["colonnade", "portal", "canopy"], styles: ["futuristic", "glass", "luxury", "contemporary"], landmark: true },
  { cat: "parking", count: 10, h: [8, 17], w: [20, 34], d: [16, 28], sil: ["slab", "U"], roofs: ["flat", "mech"], facades: ["concrete", "panel"], ent: ["portal", "none"], styles: ["minimalist", "industrial"] },
  { cat: "service", count: 5, h: [5, 10], w: [10, 18], d: [8, 14], sil: ["slab", "wedge"], roofs: ["flat", "mech"], facades: ["concrete", "metal"], ent: ["portal", "none"], styles: ["industrial", "minimalist"] },
];

function buildLibrary(): BuildingDesign[] {
  const out: BuildingDesign[] = [];
  const seen = new Set<string>();
  const r = rng(20070114);
  for (const spec of CATS) {
    for (let k = 0; k < spec.count; k++) {
      const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length) % arr.length];
      const span = (q: [number, number]) => q[0] + r() * (q[1] - q[0]);
      const w = Math.round(span(spec.w));
      const d = Math.round(span(spec.d));
      let floors = Math.max(2, Math.round(span([spec.h[0] / 3.2, spec.h[1] / 3.2])));
      let h = Math.round(floors * 3.2 + r() * 2);
      const silhouette = pick(spec.sil);
      const roof = pick(spec.roofs);
      const facade = pick(spec.facades);
      let sig = "";
      let guard = 0;
      // deterministic uniqueness: mutate height/floors until the tuple is new
      do {
        sig = `${spec.cat}|${silhouette}|${w}|${d}|${h}|${roof}|${facade}`;
        if (seen.has(sig)) {
          h += 3;
          floors += 1;
        }
      } while (seen.has(sig) && ++guard < 64);
      seen.add(sig);
      const design: BuildingDesign = {
        id: `${spec.cat}-${String(k + 1).padStart(2, "0")}`,
        cat: spec.cat,
        style: pick(spec.styles),
        silhouette,
        floors,
        w,
        d,
        h,
        setback: silhouette === "stepped" || silhouette === "tapered" ? 0.14 + r() * 0.26 : r() * 0.06,
        roof,
        facade,
        frame: 0.25 + r() * 0.75,
        entrance: pick(spec.ent),
        accent: ACCENTS[Math.floor(r() * ACCENTS.length) % ACCENTS.length],
        lit: 0.25 + r() * 0.6,
      };
      if (spec.landmark) design.landmark = true;
      out.push(design);
    }
  }
  return out;
}

export const LIBRARY: BuildingDesign[] = buildLibrary();

export function designsByCat(cat: BuildingCat): BuildingDesign[] {
  return LIBRARY.filter((x) => x.cat === cat);
}

export const CATEGORY_COUNTS: Record<BuildingCat, number> = CATS.reduce(
  (m, s) => ({ ...m, [s.cat]: s.count }),
  {} as Record<BuildingCat, number>,
);
