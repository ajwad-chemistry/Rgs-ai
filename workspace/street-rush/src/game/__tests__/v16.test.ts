import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LIBRARY, CATEGORY_COUNTS, rng, type BuildingCat, type BuildingDesign } from "../city/library";
import { DISTRICTS, districtAt, pickDesign } from "../city/districts";
import { StaticColliders } from "../city/colliders";
import { planProps, type PropTrackQuery } from "../city/props";
import { emitBuilding, facadeMat } from "../city/builder";
import { Geo } from "../geo";

const root = process.cwd();

describe("city library — 200 original designs", () => {
  const CATS: BuildingCat[] = ["skyscraper", "residential", "commercial", "industrial", "hotel", "shopping", "roadside", "landmark", "parking", "service"];

  it("exactly 200 designs with the specified category counts", () => {
    assert.equal(LIBRARY.length, 200);
    const sum = CATS.reduce((n, c) => n + CATEGORY_COUNTS[c], 0);
    assert.equal(sum, 200);
    for (const c of CATS) assert.equal(LIBRARY.filter((x) => x.cat === c).length, CATEGORY_COUNTS[c], c);
    assert.equal(CATEGORY_COUNTS.skyscraper, 35);
    assert.equal(CATEGORY_COUNTS.residential, 35);
    assert.equal(CATEGORY_COUNTS.commercial, 30);
    assert.equal(CATEGORY_COUNTS.industrial, 20);
    assert.equal(CATEGORY_COUNTS.hotel, 15);
    assert.equal(CATEGORY_COUNTS.shopping, 15);
    assert.equal(CATEGORY_COUNTS.roadside, 20);
    assert.equal(CATEGORY_COUNTS.landmark, 15);
    assert.equal(CATEGORY_COUNTS.parking, 10);
    assert.equal(CATEGORY_COUNTS.service, 5);
  });

  it("every design is unique (no duplicate massing tuples)", () => {
    const sig = new Set(LIBRARY.map((d) => `${d.cat}|${d.silhouette}|${d.w}|${d.d}|${d.h}|${d.roof}|${d.facade}`));
    assert.equal(sig.size, 200);
    const ids = new Set(LIBRARY.map((d) => d.id));
    assert.equal(ids.size, 200);
  });

  it("designs carry complete architecture data", () => {
    for (const d of LIBRARY as BuildingDesign[]) {
      assert.ok(d.w >= 6 && d.w <= 34 && d.d >= 5 && d.d <= 34, d.id);
      assert.ok(d.h >= 5 && d.h <= 180, d.id);
      assert.ok(d.floors >= 2, d.id);
      assert.ok(d.lit >= 0 && d.lit <= 1, d.id);
      assert.ok(d.frame >= 0 && d.frame <= 1, d.id);
      assert.match(d.accent, /^#[0-9a-f]{6}$/i, d.id);
      assert.ok(d.entrance, d.id);
      assert.ok(d.style && d.silhouette && d.roof && d.facade, d.id);
    }
    assert.equal(LIBRARY.filter((d) => d.landmark).length, 15);
    // height ranges per category family
    assert.ok(LIBRARY.filter((d) => d.cat === "skyscraper").every((d) => d.h >= 55));
    assert.ok(LIBRARY.filter((d) => d.cat === "service").every((d) => d.h <= 12));
    assert.ok(LIBRARY.filter((d) => d.cat === "roadside").every((d) => d.h <= 15));
  });

  it("deterministic generation (stable rng sequence)", () => {
    const a = rng(20070114);
    const b = rng(20070114);
    for (let k = 0; k < 100; k++) assert.equal(a(), b());
  });
});

describe("city districts — ten original identities", () => {
  it("ships exactly ten districts", () => {
    assert.equal(DISTRICTS.length, 10);
    const names = DISTRICTS.map((d) => d.name);
    for (const n of ["Metropolis Central", "Financial District", "Coastal District", "Future City District", "Old City District", "Airport District", "Entertainment District"]) assert.ok(names.includes(n), n);
  });

  it("tiles the buildable windows and leaves dedicated spans alone", () => {
    for (const d of DISTRICTS) {
      assert.ok(d.to > d.from, d.id);
      assert.ok(d.maxH > 0 && d.cats.length >= 2, d.id);
    }
    // no overlaps
    const sorted = [...DISTRICTS].sort((a, b) => a.from - b.from);
    for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k].from >= sorted[k - 1].to, "overlap at " + sorted[k].id);
    // coverage
    assert.ok(districtAt(0.02)); // metropolis
    assert.ok(districtAt(0.08)); // entertainment
    assert.ok(districtAt(0.27)); // financial
    assert.ok(districtAt(0.35)); // shopping
    assert.ok(districtAt(0.39)); // coastal
    assert.ok(districtAt(0.43)); // hotels
    assert.ok(districtAt(0.81)); // residential
    assert.ok(districtAt(0.86)); // future
    assert.ok(districtAt(0.91)); // airport
    assert.ok(districtAt(0.96)); // old city
    // dedicated builders: industrial edge, grand bridge, mountain pass
    assert.equal(districtAt(0.15), undefined);
    assert.equal(districtAt(0.5), undefined);
    assert.equal(districtAt(0.65), undefined);
  });

  it("pickDesign is deterministic and returns valid library indices", () => {
    const pool = new Map<BuildingCat, number[]>();
    LIBRARY.forEach((x, i) => {
      let l = pool.get(x.cat);
      if (!l) pool.set(x.cat, (l = []));
      l.push(i);
    });
    const d = DISTRICTS[0];
    for (let n = 0; n < 40; n++) {
      const r1 = pickDesign(d, n, pool);
      const r2 = pickDesign(d, n, pool);
      assert.equal(r1.di, r2.di);
      assert.ok(r1.di >= 0 && r1.di < 200);
      assert.equal(LIBRARY[r1.di].cat, d.cats[n % d.cats.length]);
    }
  });
});

describe("static collision registry", () => {
  it("queries hits and misses across cell boundaries", () => {
    const c = new StaticColliders();
    c.add(100, 100, 3, "building");
    c.add(26, 26, 0.5, "prop", 7);
    assert.equal(c.size, 2);
    assert.ok(c.query(101, 101, 1.2));
    assert.ok(c.query(99, 102, 1.2));
    assert.equal(c.query(140, 140, 1), null);
    const prop = c.query(26.4, 26.2, 1.15)!;
    assert.ok(prop);
    assert.equal(prop.kind, "prop");
    assert.equal(prop.prop, 7);
    c.clear();
    assert.equal(c.size, 0);
    assert.equal(c.query(100, 100, 2), null);
  });
});

describe("breakable props — reachable shoulder placement", () => {
  const tunnel = (s: number) => s > 600 && s < 700;
  const blocked = (s: number) => s % 1000 < 60;
  const q: PropTrackQuery = {
    at: (s, lat) => ({ x: s, z: lat, heading: 0.3 }),
    inTunnel: tunnel,
    blocked,
  };
  const plan = planProps(18220, q);

  it("deterministic plan with sane spacing", () => {
    const plan2 = planProps(18220, q);
    assert.deepEqual(plan, plan2);
    assert.ok(plan.length > 180, `expected a full ring of props, got ${plan.length}`);
    for (let k = 1; k < plan.length; k++) assert.ok(plan[k].s - plan[k - 1].s >= 60, "spacing");
  });

  it("props sit on the shoulder inside the drivable corridor and skip dedicated spans", () => {
    for (const p of plan) {
      assert.ok(Math.abs(p.z) >= 8.7 && Math.abs(p.z) <= 9.4, `lat ${p.z}`);
      assert.ok(!tunnel(p.s), "no props in tunnel");
      assert.ok(!blocked(p.s), "no props in blocked spans");
      assert.ok(["cone", "barrier", "sign"].includes(p.kind), p.kind);
    }
  });
});

describe("building emitter — real geometry through the chunk pipeline", () => {
  const design = (over: Partial<BuildingDesign>): BuildingDesign => ({
    id: "test", cat: "skyscraper", style: "glass", silhouette: "stepped", floors: 20, w: 18, d: 16, h: 64,
    setback: 0.2, roof: "helipad", facade: "curtain", frame: 0.6, entrance: "canopy", accent: "#29e6ff", lit: 0.6,
    ...over,
  });

  it("emits geometry for every silhouette at all LOD levels", () => {
    const sils = ["slab", "tower", "stepped", "tapered", "twisted", "twin", "L", "U", "cyl", "wedge", "angular"] as const;
    for (const sil of sils) {
      for (const lod of [0, 1, 2] as const) {
        const g = new Geo();
        emitBuilding(() => g, design({ silhouette: sil, roof: "mech" }), 50, 60, 0.4, lod);
        assert.ok(!g.empty, `${sil} lod${lod} must emit geometry`);
        assert.ok(g.p.length > 60, `${sil} lod${lod} needs real vertex data`);
      }
    }
  });

  it("LOD0 is richer than LOD2 (build-time level of detail)", () => {
    const g0 = new Geo();
    emitBuilding(() => g0, design({}), 0, 0, 0, 0);
    const g2 = new Geo();
    emitBuilding(() => g2, design({}), 0, 0, 0, 2);
    assert.ok(g0.p.length > g2.p.length, `lod0 ${g0.p.length} > lod2 ${g2.p.length}`);
  });

  it("roof structures and entrances emit distinct material buckets", () => {
    const buckets = new Map<string, Geo>();
    const sink = (m: string) => {
      let g = buckets.get(m);
      if (!g) buckets.set(m, (g = new Geo()));
      return g;
    };
    emitBuilding(sink, design({ roof: "garden", entrance: "colonnade", silhouette: "cyl" }), 10, 10, 1.2, 0);
    assert.ok(buckets.has("glassBlue"));
    assert.ok(buckets.has("roof"));
    assert.ok(buckets.has("neon"), "LED strip");
    assert.ok(buckets.has("ground"), "roof garden planting");
  });

  it("facades map onto existing PBR materials without duplication", () => {
    assert.equal(facadeMat(design({ facade: "curtain", style: "glass" })), "glassBlue");
    assert.equal(facadeMat(design({ facade: "curtain", style: "luxury" })), "glassGold");
    assert.equal(facadeMat(design({ facade: "brick" })), "brick");
    assert.equal(facadeMat(design({ facade: "concrete" })), "concrete");
    assert.equal(facadeMat(design({ facade: "metal" })), "steel");
    assert.equal(facadeMat(design({ facade: "mixed" })), "cream");
  });
});

describe("city engine integration", () => {
  it("world wires districts, breakables and collision; game consumes hits", () => {
    const world = readFileSync(join(root, "src/game/world.ts"), "utf8");
    assert.match(world, /districtAt\(f\)/);
    assert.match(world, /emitBuilding\(/);
    assert.match(world, /buildBreakables\(part: number, parts: number\)/);
    assert.match(world, /colliders\.add\(p\.x, p\.z, radius, "building"\)/);
    assert.match(world, /cityHit\(x: number, z: number\)/);
    assert.match(world, /setCityDetail/);
    const game = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.match(game, /buildBreakables\(i, 12\)/);
    assert.match(game, /world\.cityHit\(v\.x, v\.z\)/);
    assert.match(game, /world\.setCityDetail\(q\.id !== "low" && q\.id !== "medium"\)/);
  });
});
