/** Asphalt-flow pass verification: airtime/takedown economy, slipstream config, copy consistency, accessibility setting. */
import test from "node:test";
import assert from "node:assert/strict";
import { CARS, MODES, MISSIONS } from "../config";
import { reward } from "../economy";
import { freshSave, loadSave, writeSave } from "../save";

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

test("airtime and takedown rewards exist and stay modest", () => {
  const a = reward("airtime", 0.5);
  assert.ok(a.credits >= 15 && a.credits <= 30, `airtime 0.5s → ◈${a.credits}`);
  const longer = reward("airtime", 1.1);
  assert.ok(longer.credits > a.credits, "longer airtime pays more");
  const t = reward("shunt");
  assert.equal(t.credits, 15);
  assert.equal(t.xp, 12);
});

test("session emits airtime and takedown banners with credits", async () => {
  stubStorage();
  const { Session } = await import("../session");
  const save = loadSave();
  const banners: string[] = [];
  const s = new Session("traffic", -1, 1000, save);
  s.banner = (b) => banners.push(b.text);
  s.sound = () => {};
  const before = save.credits;
  s.airtime(0.1); // below the airborne threshold — nothing happens
  assert.equal(banners.length, 0);
  assert.equal(save.credits, before);
  s.airtime(0.6);
  assert.ok(banners[0].includes("AIRTIME"), banners[0]);
  assert.ok(save.credits > before, "airtime pays credits");
  const mid = save.credits;
  s.takedown();
  assert.ok(banners[1].startsWith("TAKEDOWN"), banners[1]);
  assert.equal(save.credits, mid + 15);
  // the transaction ledger recorded both
  assert.ok(save.tx.some((t) => t.label === "Airtime"));
  assert.ok(save.tx.some((t) => t.label === "Takedown"));
});

test("career copy matches the twelve-mission grand tour", () => {
  assert.equal(MISSIONS.length, 12);
  const career = MODES.find((m) => m.id === "career")!;
  assert.ok(career.blurb.includes("Twelve missions"), career.blurb);
  assert.ok(career.blurb.includes("18 km"), "mentions the grand tour");
});

test("reduce motion ships default-off and survives a round-trip", () => {
  const map = stubStorage();
  const fresh = freshSave();
  assert.equal(fresh.settings.reduceMotion, false);
  fresh.settings.reduceMotion = true;
  writeSave(fresh);
  assert.equal(loadSave().settings.reduceMotion, true);
  // old saves without the flag load cleanly as off
  map.set("street-rush-save-v1", JSON.stringify({ ...fresh, settings: { ...fresh.settings, reduceMotion: undefined } }));
  assert.equal(loadSave().settings.reduceMotion, false);
});

test("roster still sane after the flow pass (no accidental drift)", () => {
  assert.equal(CARS.length, 7);
  assert.equal(CARS[0].accel, 7.8, "starter keeps its moderate tuning");
  assert.equal(CARS[6].accel, 16.5, "flagship keeps its punch");
});
