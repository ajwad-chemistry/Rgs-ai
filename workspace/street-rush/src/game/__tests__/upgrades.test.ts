/** Unit tests for the centralized upgrade definitions and stats calculator. */
import test from "node:test";
import assert from "node:assert/strict";
import { CARS } from "../config";
import {
  MAX_LEVEL,
  REFUND_RATE,
  UPGRADE_IDS,
  clampLevel,
  computeStats,
  emptyLevels,
  resetRefund,
  sanitizeLevels,
  statBars,
  totalInvested,
  upgradeCost,
  upgradeDelta,
} from "../upgrades";

const vanta = CARS[0];

test("upgrade constants", () => {
  assert.equal(MAX_LEVEL, 5);
  assert.equal(REFUND_RATE, 0.7);
  assert.deepEqual([...UPGRADE_IDS], ["engine", "tires", "nitro", "suspension", "armor"]);
});

test("clampLevel bounds everything into 0..5", () => {
  assert.equal(clampLevel(0), 0);
  assert.equal(clampLevel(5), 5);
  assert.equal(clampLevel(-2), 0);
  assert.equal(clampLevel(5.7), 5);
  assert.equal(clampLevel(9), 5);
  assert.equal(clampLevel(NaN), 0);
  assert.equal(clampLevel("3" as unknown as number), 0);
  assert.equal(clampLevel(null as unknown as number), 0);
  assert.equal(clampLevel(Infinity), 0); // non-finite treated as garbage -> 0
});

test("sanitizeLevels clamps every category and ignores garbage", () => {
  assert.deepEqual(sanitizeLevels({ engine: 2, tires: 99, nitro: -1, suspension: 3.9 }), {
    engine: 2,
    tires: 5,
    nitro: 0,
    suspension: 3,
    armor: 0,
  });
  assert.deepEqual(sanitizeLevels(null), emptyLevels());
  assert.deepEqual(sanitizeLevels("nope"), emptyLevels());
  assert.deepEqual(sanitizeLevels({ junk: 4 }), emptyLevels());
});

test("upgradeCost follows the 1.75^level curve, rounded to 10", () => {
  assert.equal(upgradeCost("engine", 1), 450);
  assert.equal(upgradeCost("engine", 2), 790);
  assert.equal(upgradeCost("engine", 3), 1380);
  assert.equal(upgradeCost("engine", 5), 4220);
  assert.equal(upgradeCost("tires", 1), 380);
  assert.equal(upgradeCost("nitro", 3), 1290);
  assert.equal(upgradeCost("suspension", 1), 350);
  assert.equal(upgradeCost("armor", 4), 2140);
  for (const id of UPGRADE_IDS) {
    assert.equal(upgradeCost(id, 0), Infinity);
    assert.equal(upgradeCost(id, 6), Infinity);
    for (let lv = 1; lv < MAX_LEVEL; lv++) assert.ok(upgradeCost(id, lv + 1) > upgradeCost(id, lv), `${id} lv${lv}`);
  }
});

test("totalInvested and resetRefund (70%)", () => {
  const lv = { engine: 3, tires: 0, nitro: 0, suspension: 0, armor: 0 };
  assert.equal(totalInvested(lv), 450 + 790 + 1380);
  assert.equal(totalInvested(emptyLevels()), 0);
  assert.equal(resetRefund(lv), Math.round((450 + 790 + 1380) * 0.7));
  assert.equal(resetRefund(emptyLevels()), 0);
});

test("computeStats at level 0 preserves the base spec", () => {
  const s = computeStats(vanta);
  assert.equal(s.topSpeed, vanta.topSpeed);
  assert.equal(s.accel, vanta.accel);
  assert.equal(s.handling, vanta.handling);
  assert.equal(s.nitro, vanta.nitro);
  assert.equal(s.drift, vanta.drift);
  assert.equal(s.armor, 0);
  assert.equal(s.crashThreshold, 0);
});

test("computeStats engine lv5 multiplies speed and accel", () => {
  const s = computeStats(vanta, { engine: 5 });
  assert.ok(Math.abs(s.topSpeed - vanta.topSpeed * 1.2) < 1e-9);
  assert.ok(Math.abs(s.accel - vanta.accel * 1.35) < 1e-9);
});

test("computeStats tires/nitro/suspension/armor effects", () => {
  const t = computeStats(vanta, { tires: 5 });
  assert.ok(Math.abs(t.handling - vanta.handling * 1.3) < 1e-9);
  assert.equal(t.driftControl, 1.3);

  const n = computeStats(vanta, { nitro: 5 });
  assert.ok(Math.abs(n.nitro - vanta.nitro * 1.6) < 1e-9);
  assert.ok(Math.abs(n.nitroThrust - 14 * 1.4) < 1e-9);
  assert.ok(Math.abs(n.nitroPassive - 0.06 * 2.75) < 1e-9);
  assert.ok(Math.abs(n.nitroDrift - 0.35 * 2.25) < 1e-9);
  assert.ok(Math.abs(n.nitroNearMiss - 0.8 * 2.25) < 1e-9);
  assert.ok(Math.abs(n.nitroOvertake - 0.45 * 2.25) < 1e-9);

  const su = computeStats(vanta, { suspension: 5 });
  assert.equal(su.stability, 1.5);
  assert.equal(su.landingDamping, 1.6);

  const a = computeStats(vanta, { armor: 5 });
  assert.ok(Math.abs(a.armor - 0.4) < 1e-9);
  assert.equal(a.crashThreshold, 7.5);
});

test("computeStats is monotonic in every category", () => {
  for (const id of UPGRADE_IDS) {
    for (let lv = 1; lv <= MAX_LEVEL; lv++) {
      const lo = computeStats(vanta, { [id]: lv - 1 });
      const hi = computeStats(vanta, { [id]: lv });
      assert.ok(Object.keys(lo).every((k) => (lo as unknown as Record<string, number>)[k] <= (hi as unknown as Record<string, number>)[k]), `${id} lv${lv}`);
    }
  }
});

test("computeStats sanitizes partial and invalid input", () => {
  const s = computeStats(vanta, { engine: 2, junk: 9 } as never);
  assert.ok(Math.abs(s.topSpeed - vanta.topSpeed * 1.08) < 1e-9);
  assert.equal(s.armor, 0);
  const g = computeStats(vanta, { engine: "x", tires: -3 } as never);
  assert.equal(g.topSpeed, vanta.topSpeed);
});

test("statBars stay within their max for a stock car", () => {
  const bars = statBars(computeStats(vanta));
  assert.equal(bars.length, 6);
  for (const b of bars) {
    assert.ok(b.value >= 0 && b.value <= b.max, b.key);
    assert.ok(b.text.length > 0);
  }
});

test("upgradeDelta reports positive changes per category", () => {
  for (const id of UPGRADE_IDS) {
    const deltas = upgradeDelta(vanta, emptyLevels(), id);
    assert.ok(deltas.length >= 1, id);
    for (const d of deltas) assert.match(d.amount, /^\+/);
  }
  const engine = upgradeDelta(vanta, emptyLevels(), "engine");
  assert.ok(engine.some((d) => d.label === "Top speed"));
  const susp = upgradeDelta(vanta, emptyLevels(), "suspension");
  assert.ok(susp.some((d) => d.label === "Stability" && d.amount === "+10.0%"));
  const armor = upgradeDelta(vanta, emptyLevels(), "armor");
  assert.ok(armor.some((d) => d.label === "Damage cut" && d.amount === "+8.0%"));
});
