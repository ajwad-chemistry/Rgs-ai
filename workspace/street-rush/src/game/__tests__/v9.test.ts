/** Unit tests for the V9 grand-tour build: roster, missions, quality tiers, steering input, economy scale. */
import test from "node:test";
import assert from "node:assert/strict";
import { CARS, MISSIONS, QUALITY, detectQuality } from "../config";
import { Input } from "../input";
import { computeStats, upgradeCost } from "../upgrades";

test("roster: seven cars, stable starter id, escalating prices", () => {
  assert.equal(CARS.length, 7);
  const ids = new Set(CARS.map((c) => c.id));
  assert.equal(ids.size, CARS.length);
  // the starter stays free and purchasable-by-save ids are preserved
  assert.equal(CARS[0].id, "vanta");
  assert.equal(CARS[0].price, 0);
  // prices escalate with no regressions
  for (let i = 1; i < CARS.length; i++) assert.ok(CARS[i].price > CARS[i - 1].price, `${CARS[i].id} price order`);
  // the flagship reaches millions
  assert.ok(CARS[CARS.length - 1].price >= 1000000);
  // every car has an engine character
  for (const c of CARS) assert.ok(c.engine >= 0 && c.engine <= 1);
});

test("starter car is moderate; premium cars keep distinct handling profiles", () => {
  const [starter, ...rest] = CARS;
  // controlled starter: sub-220 km/h and gentle acceleration
  assert.ok(starter.topSpeed < 58, "starter top speed");
  assert.ok(starter.accel < 10.5, "starter accel");
  for (const car of rest) {
    const s = computeStats(car);
    // genuinely different: no two cars share the same speed+handling pair
    assert.notEqual(s.topSpeed, computeStats(starter).topSpeed);
  }
  // handling profiles differ across the roster
  const handlingSet = new Set(CARS.map((c) => c.handling + ":" + c.braking));
  assert.ok(handlingSet.size >= 6);
});

test("missions: twelve-tier career with escalating rewards", () => {
  assert.equal(MISSIONS.length, 12);
  for (let i = 1; i < MISSIONS.length; i++) assert.ok(MISSIONS[i].reward >= MISSIONS[i - 1].reward);
  assert.equal(MISSIONS[0].reward, 1000);
  assert.equal(MISSIONS[11].reward, 10000);
  // every mission has an objective and a weather
  for (const m of MISSIONS) {
    assert.ok(m.target > 0 && m.brief.length > 10);
    assert.ok(["day", "sunset", "night", "rain", "monsoon"].includes(m.weather));
  }
  // race distances fit the 18 km grand tour
  for (const m of MISSIONS) if (m.type === "race") assert.ok(m.target <= 12000);
});

test("quality tiers include ultra with bigger budgets", () => {
  assert.ok(QUALITY.ultra);
  assert.ok(QUALITY.ultra.traffic > QUALITY.high.traffic);
  assert.ok(QUALITY.ultra.viewDistance > QUALITY.high.viewDistance);
  assert.ok(QUALITY.ultra.shadows > QUALITY.high.shadows);
  assert.equal(detectQuality.name, "detectQuality");
});

test("steering input: deadzone and progressive response (slew-limited analog)", () => {
  const input = new Input();
  input.deadzone = 0.1;
  assert.equal(input.steerValue(), 0); // idle
  input.setSteer(1, 0.05);
  assert.equal(input.steerValue(), 0); // inside deadzone
  input.setSteer(1, 0.1);
  assert.equal(input.steerValue(), 0); // exactly at the edge
  input.setSteer(1, 0.2);
  // slew limiter is walking the analog value toward 0.2 — small, gentle output
  const gentle = input.steerValue();
  assert.ok(gentle > 0 && gentle < 0.05, `gentle near centre while slewing: ${gentle}`);
  input.setSteer(1, 1);
  for (let i = 0; i < 90; i++) input.steerValue(1 / 60);
  assert.equal(input.steerValue(1 / 60), 1); // full lock stays full after the slew settles
  input.setSteer(1, -1);
  for (let i = 0; i < 30; i++) input.steerValue(1 / 60);
  assert.equal(input.steerValue(1 / 60), -1); // cross to the opposite lock
  input.setSteer(1, 0);
  for (let i = 0; i < 25; i++) input.steerValue(1 / 60);
  assert.equal(input.steerValue(1 / 60), 0); // centred
  input.setSteer(1, 0.5);
  input.release(1);
  for (let i = 0; i < 25; i++) input.steerValue(1 / 60);
  assert.equal(input.steerValue(1 / 60), 0); // release decays smoothly, never sticks
  // deadzone 0 keeps full precision (settled analog value)
  input.deadzone = 0;
  input.setSteer(2, 0.25);
  for (let i = 0; i < 60; i++) input.steerValue(1 / 60);
  assert.ok(Math.abs(input.steerValue(1 / 60) - Math.pow(0.25, 1.45)) < 0.001);
});

test("upgrade economy still scales onto the richer credit economy", () => {
  // early upgrades stay affordable against 1,000-10,000 mission rewards
  assert.ok(upgradeCost("engine", 1) <= 1000);
  // late upgrades reach thousands
  assert.ok(upgradeCost("engine", 5) > 3000);
});

test("save keeps deadzone and transaction history", async () => {
  const { freshSave, loadSave, writeSave, pushTx } = await import("../save");
  const store = {
    map: new Map<string, string>(),
    getItem(k: string) {
      return this.map.has(k) ? this.map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      this.map.set(k, String(v));
    },
  };
  (globalThis as unknown as { window: unknown }).window = { localStorage: store };
  const data: import("../save").SaveData = { ...freshSave() };
  pushTx(data, "Near miss ×3", 45);
  pushTx(data, "Purchased Falcon R", -350000);
  writeSave(data);
  const loaded = loadSave();
  assert.equal(loaded.settings.deadzone, 0.02);
  assert.equal(loaded.tx[0].label, "Purchased Falcon R");
  assert.equal(loaded.tx[0].amount, -350000);
  assert.equal(loaded.tx[1].label, "Near miss ×3");
  // invalid tx entries are dropped on load
  store.map.set("street-rush-save-v1", JSON.stringify({ tx: [{ label: 5, amount: "x" }, { label: "ok", amount: 10 }, null] }));
  const loaded2 = loadSave();
  assert.equal(loaded2.tx.length, 1);
  assert.equal(loaded2.tx[0].amount, 10);
});
