/** Unit tests for the persistent save schema: migration, sanitization, corruption safety. */
import test from "node:test";
import assert from "node:assert/strict";
import { SAVE_VERSION, freshSave, isPersistent, loadSave, writeSave, type SaveData } from "../save";

class MemoryStore {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

function useStore(initial?: Record<string, string>) {
  const store = new MemoryStore();
  if (initial) for (const [k, v] of Object.entries(initial)) store.setItem(k, v);
  (globalThis as unknown as { window: unknown }).window = { localStorage: store };
  return store;
}

const KEY = "street-rush-save-v1";

test("fresh save uses schema v2 with safe defaults", () => {
  useStore();
  const s = loadSave();
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(SAVE_VERSION, 2);
  assert.equal(s.car, "vanta");
  assert.deepEqual(s.unlocked, ["vanta"]);
  assert.equal(s.credits, 0);
  assert.equal(s.xp, 0);
  assert.deepEqual(s.upgrades, {});
  assert.equal(s.career, 0);
});

test("write then load round-trips credits, xp, upgrades and selection", () => {
  useStore();
  const data: SaveData = {
    ...freshSave(),
    credits: 12340,
    xp: 5678,
    car: "nimbus",
    unlocked: ["vanta", "nimbus"],
    upgrades: { nimbus: { engine: 2, tires: 1, nitro: 4, suspension: 0, armor: 5 } },
  };
  writeSave(data);
  assert.ok(isPersistent());
  const loaded = loadSave();
  assert.equal(loaded.credits, 12340);
  assert.equal(loaded.xp, 5678);
  assert.equal(loaded.car, "nimbus");
  assert.deepEqual(loaded.upgrades.nimbus, { engine: 2, tires: 1, nitro: 4, suspension: 0, armor: 5 });
});

test("v1 payload (no version, no xp/upgrades) migrates non-destructively", () => {
  useStore({
    [KEY]: JSON.stringify({
      car: "vanta",
      unlocked: ["vanta", "brawler"],
      paints: { vanta: "#111111", junk: "#zzzzzz", brawler: "#12345g" },
      credits: 900,
      career: 2,
      best: { endless: 5000 },
      settings: { volume: 2, quality: "maxed", camera: 1 },
      splits: [10, -3, "x", 22.5],
    }),
  });
  const s = loadSave();
  assert.equal(s.version, 2);
  assert.equal(s.credits, 900);
  assert.equal(s.xp, 0);
  assert.deepEqual(s.upgrades, {});
  assert.deepEqual(s.unlocked, ["vanta", "brawler"]);
  assert.deepEqual(s.paints, { vanta: "#111111" }); // invalid hex and unknown keys dropped
  assert.equal(s.career, 2);
  assert.equal(s.best.endless, 5000);
  assert.equal(s.settings.volume, 1); // clamped into 0..1
  assert.equal(s.settings.quality, "ultra"); // legacy/unknown values collapse to the single max tier
  assert.equal(s.settings.camera, 1);
  assert.deepEqual(s.splits, [10, 22.5]); // negatives and junk dropped
});

test("corrupted JSON falls back to defaults without throwing", () => {
  useStore({ [KEY]: "not-json{{{" });
  const s = loadSave();
  assert.equal(s.version, 2);
  assert.equal(s.credits, 0);
  assert.deepEqual(s.unlocked, ["vanta"]);
});

test("negative and non-finite currency are clamped", () => {
  useStore({ [KEY]: JSON.stringify({ credits: -500, xp: -20 }) });
  const s = loadSave();
  assert.equal(s.credits, 0);
  assert.equal(s.xp, 0);
  useStore({ [KEY]: JSON.stringify({ credits: 12.7, xp: Number.NaN }) });
  const s2 = loadSave();
  assert.equal(s2.credits, 12);
  assert.equal(s2.xp, 0);
});

test("upgrade levels are clamped per category and unknown cars dropped", () => {
  useStore({
    [KEY]: JSON.stringify({
      upgrades: {
        vanta: { engine: 9, tires: -2, nitro: 2.9, suspension: "3", armor: Number.NaN },
        ghostcar: { engine: 5 },
      },
    }),
  });
  const s = loadSave();
  assert.deepEqual(s.upgrades.vanta, { engine: 5, tires: 0, nitro: 2, suspension: 0, armor: 0 });
  assert.equal(s.upgrades.ghostcar, undefined);
});

test("unlocked list keeps only known cars and always contains the default", () => {
  useStore({ [KEY]: JSON.stringify({ unlocked: ["ghost", "nimbus"], car: "ghost" }) });
  const s = loadSave();
  assert.deepEqual(s.unlocked, ["vanta", "nimbus"]);
  assert.equal(s.car, "vanta");
});

test("non-object payloads are ignored", () => {
  useStore({ [KEY]: JSON.stringify([1, 2, 3]) });
  const s = loadSave();
  assert.equal(s.credits, 0);
  useStore({ [KEY]: JSON.stringify("hello") });
  assert.equal(loadSave().version, 2);
});

test("writeSave survives a throwing localStorage without crashing", () => {
  const store = useStore();
  store.setItem = () => {
    throw new Error("quota exceeded");
  };
  writeSave({ ...freshSave(), credits: 5 });
  assert.equal(isPersistent(), false);
  assert.doesNotThrow(() => writeSave({ ...freshSave(), credits: 5 }));
});
