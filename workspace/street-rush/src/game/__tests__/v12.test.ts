/** GLB car system verification: registry integrity, licence hygiene, wheel matching, prune math, save fields. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { GLB_CARS, glbById, matchWheels, pruneIndices } from "../glbCatalog";
import { freshSave, loadSave, writeSave } from "../save";

// node --test runs from the project root (package.json script)
const rootPath = (p: string) => join(process.cwd(), "public", p);

function stubStorage() {
  const map = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, String(v)),
    },
  };
  return map;
}

test("registry: unique ids, the requested showcase cars are all present", () => {
  const ids = new Set(GLB_CARS.map((c) => c.id));
  assert.equal(ids.size, GLB_CARS.length);
  for (const want of ["aventador", "x5", "m4-comp", "gt3rs", "f458", "r35", "cc0-supercar"]) assert.ok(ids.has(want), want);
  assert.ok(glbById("m4-comp"));
  assert.ok(!glbById("nope"));
});

test("licence hygiene: vendored file exists; every entry carries a credit line", () => {
  const vendored = GLB_CARS.filter((c) => c.url?.startsWith("models/"));
  assert.ok(vendored.length >= 1, "the MIT aventador is vendored");
  for (const c of vendored) assert.ok(existsSync(rootPath(c.url ?? "")), `${c.url} shipped`);
  for (const c of GLB_CARS) {
    assert.ok(c.credit.length > 10, `${c.id} credited`);
    assert.ok(c.license.length >= 3, `${c.id} licence tagged`);
  }
  // runtime-only models point at their source repos (never redistributed)
  for (const c of GLB_CARS.filter((x) => !vendored.includes(x))) {
    const src = c.url ?? (c.parts?.length ? c.base : "");
    assert.match(src ?? "", /^https:\/\/(raw\.githubusercontent\.com|mint\.gg)\//, `${c.id} loads from source`);
  }
  // the credits file documents every entry
  const credits = readFileSync(rootPath("models/CREDITS.md"), "utf8");
  for (const c of GLB_CARS) assert.ok(credits.includes(c.credit.split("(")[0].trim()) || credits.toLowerCase().includes(c.id), `CREDITS covers ${c.id}`);
});

test("wheel matching: named tokens steer and spin, auto matches nothing by name", () => {
  const avent = glbById("aventador")!;
  const m = matchWheels(["Obj_Tyre_FL", "Obj_Body", "Obj_Rim_T0A_FL", "Obj_Tyre_RL", "Obj_Tyre_RR"], avent);
  assert.deepEqual(m.spin, [0, 2, 3, 4]);
  assert.deepEqual(m.steer, [0, 2]); // front tyre + front rim steer; RL/RR never steer
  const lite = glbById("aventador-lite")!;
  assert.deepEqual(matchWheels(["Obj_Tyre_FL"], lite), { spin: [], steer: [] }); // wheels: "auto"
  assert.deepEqual(matchWheels([], glbById("m4-comp")!), { spin: [], steer: [] }); // sync disabled
});

test("outlier prune keeps the car body and never empties the set", () => {
  const centers = [[0, 0, 0], [1, 0, 2], [0, 1, -2], [30, 0, 0]]; // last one = detached junk
  const keep = pruneIndices(centers, 9);
  assert.deepEqual(keep, [0, 1, 2]);
  assert.deepEqual(pruneIndices([[100, 0, 0]], 9), [0]); // degenerate: keep everything
  assert.deepEqual(pruneIndices([], 9), []);
});

test("save: glb selection and per-model paints persist and sanitize", () => {
  const map = stubStorage();
  const s = freshSave();
  s.glb = "aventador";
  s.glbPaints = { aventador: "#ff2e55", bad: "javascript:alert(1)" as unknown as string };
  writeSave(s);
  const loaded = loadSave();
  assert.equal(loaded.glb, "aventador");
  assert.equal(loaded.glbPaints?.aventador, "#ff2e55");
  assert.equal(loaded.glbPaints?.bad, undefined, "non-hex junk dropped");
  map.set("street-rush-save-v1", JSON.stringify({ ...s, glb: 42, glbPaints: "x" }));
  const dirty = loadSave();
  assert.equal(dirty.glb, undefined);
  assert.equal(dirty.glbPaints, undefined);
});
