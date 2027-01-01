/** Unit tests for credit/XP reward rules and driver levelling. */
import test from "node:test";
import assert from "node:assert/strict";
import { XP_BASE, XP_EXP, driverLevel, reward, xpForLevel } from "../economy";

test("reward values per event kind", () => {
  assert.deepEqual(reward("nearMiss", 1), { credits: 15, xp: 15 });
  assert.deepEqual(reward("nearMiss", 8), { credits: 120, xp: 120 });
  assert.deepEqual(reward("nearMiss", 0), { credits: 15, xp: 15 }); // combo floored at 1
  assert.deepEqual(reward("overtake"), { credits: 10, xp: 10 });
  assert.deepEqual(reward("drift", 1000), { credits: 50, xp: 50 });
  assert.deepEqual(reward("drift", 0), { credits: 0, xp: 0 });
  assert.deepEqual(reward("checkpoint"), { credits: 25, xp: 25 });
  assert.deepEqual(reward("race", 1234.6), { credits: 1235, xp: 1235 });
  assert.deepEqual(reward("race", -5), { credits: 0, xp: 0 }); // never negative
  assert.deepEqual(reward("race", NaN), { credits: 0, xp: 0 });
});

test("xp curve", () => {
  assert.equal(XP_BASE, 500);
  assert.equal(XP_EXP, 1.35);
  assert.equal(xpForLevel(1), 500);
  assert.equal(xpForLevel(2), Math.round(500 * Math.pow(2, XP_EXP))); // 1275
  assert.equal(xpForLevel(3), Math.round(500 * Math.pow(3, XP_EXP)));
});

test("driverLevel thresholds", () => {
  const need2 = xpForLevel(2);
  assert.equal(driverLevel(0).level, 1);
  assert.equal(driverLevel(499).level, 1);
  const lv2 = driverLevel(500);
  assert.equal(lv2.level, 2);
  assert.equal(lv2.into, 0);
  assert.equal(lv2.need, need2);
  assert.equal(driverLevel(500 + need2 - 1).level, 2);
  assert.equal(driverLevel(500 + need2).level, 3);
});

test("driverLevel caps at level 50 and sanitizes input", () => {
  const cap = driverLevel(1e12);
  assert.equal(cap.level, 50);
  assert.ok(cap.progress >= 0 && cap.progress <= 1);
  assert.equal(driverLevel(-100).level, 1);
  assert.equal(driverLevel(NaN).level, 1);
  assert.equal(driverLevel(12.7).level, 1);
});

test("driverLevel progress is fractional", () => {
  const d = driverLevel(250);
  assert.equal(d.level, 1);
  assert.ok(Math.abs(d.progress - 0.5) < 0.01);
});
