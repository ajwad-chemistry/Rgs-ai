/** Headless driving simulation: runs the real vehicle model through actual manoeuvres.
 *  The autonomous driver uses pure-pursuit lane keeping (lookahead scales with speed) so speed
 *  tests measure the engine, not barrier scrapes — barrier handling is tested separately. */
import test from "node:test";
import assert from "node:assert/strict";
import { Track } from "../track";
import { Vehicle, type Controls } from "../vehicle";
import { CARS } from "../config";
import { computeStats } from "../upgrades";

const STEP = 1 / 60;
const track = new Track();

function car(id: string) {
  const spec = CARS.find((c) => c.id === id)!;
  const v = new Vehicle(computeStats(spec), track);
  v.place(200, 2);
  return v;
}

const idle: Controls = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false, reverse: 0 };

function guard(v: Vehicle, t: number) {
  const m = v.speed + v.vf + v.x + v.z + v.nitro + v.rpm;
  assert.ok(Number.isFinite(m), `physics went non-finite at t=${t.toFixed(2)}s`);
  assert.ok(Math.abs(v.d) < 11.5, `car left the road corridor: d=${v.d.toFixed(1)}`);
}

/** Pure-pursuit lane follower; per-step overrides win over the autopilot. */
function follow(v: Vehicle, seconds: number, make: (t: number) => Partial<Controls> = () => ({}), wet = 0) {
  const steps = Math.round(seconds / STEP);
  for (let k = 0; k < steps; k++) {
    const t = k * STEP;
    const look = Math.max(8, v.vf * 0.55);
    const p = track.at(v.s + look);
    const dx = p.x - v.x;
    const dz = p.z - v.z;
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const alpha = Math.atan2(dx * ch - dz * sh, Math.max(1, dx * sh + dz * ch));
    const desiredYaw = (2 * Math.max(4, v.vf) * Math.sin(alpha)) / look;
    const lock = 0.56 / (1 + Math.max(0, v.vf) / 19);
    const steer = Math.max(-1, Math.min(1, Math.atan((desiredYaw * 2.8) / Math.max(4, v.vf)) / lock));
    const c = make(t);
    v.step(STEP, { ...idle, steer, ...c }, wet, 1);
    guard(v, t);
  }
}

test("full throttle: gradual acceleration to a controlled top speed", () => {
  const v = car("vanta");
  follow(v, 4, () => ({ throttle: 1 }));
  const early = v.vf;
  follow(v, 28, () => ({ throttle: 1 }));
  assert.ok(early > 12 && early < 34, `4 s speed ${early.toFixed(1)} should be moderate`);
  assert.ok(v.vf > 45 && v.vf <= 55, `drag-limited equilibrium ${v.vf.toFixed(1)}`);
  assert.ok(v.gear >= 5, `gearbox climbed, at ${v.gear}`);
});

test("braking: realistic, strong and straight", () => {
  const v = car("kestrel");
  follow(v, 14, () => ({ throttle: 1 }));
  const before = v.vf;
  assert.ok(before > 50, `reached ${before.toFixed(1)}`);
  follow(v, 5, () => ({ brake: 1 }));
  assert.ok(v.vf < 8, `braked from ${before.toFixed(1)} to ${v.vf.toFixed(1)} in 5 s`);
});

test("reverse gear works and is capped", () => {
  const v = car("vanta");
  follow(v, 3, () => ({ reverse: 1 }));
  assert.ok(v.vf < -4 && v.vf > -11, `reverse speed ${v.vf.toFixed(1)}`);
  follow(v, 3, () => ({ throttle: 1 }));
  assert.ok(v.vf > 8);
});

test("handbrake drifting engages and recovers", () => {
  const v = car("nimbus");
  follow(v, 10, () => ({ throttle: 1 }));
  assert.ok(v.vf > 35, `approach speed ${v.vf.toFixed(1)}`);
  follow(v, 1.6, () => ({ throttle: 1, steer: 0.85, drift: true }));
  assert.ok(v.drifting, "car entered a drift");
  assert.ok(v.driftAngle > 0.12, `drift angle ${v.driftAngle.toFixed(2)}`);
  // release: the car straightens out on its own
  follow(v, 2.6, () => ({ throttle: 1 }));
  assert.ok(!v.drifting, "drift released");
  assert.ok(v.driftAngle < 0.15);
});

test("nitro boosts beyond the normal top speed and slowly recharges", () => {
  const v = car("brawler");
  follow(v, 15, () => ({ throttle: 1 }));
  const normal = v.vf;
  const tank = v.nitro;
  follow(v, 4, () => ({ throttle: 1, nitro: true }));
  assert.ok(v.boosting || v.vf > normal + 5, `boost speed ${v.vf.toFixed(1)} vs ${normal.toFixed(1)}`);
  assert.ok(v.nitro < tank, "nitro consumed");
  // coast: passive recharge refills part of the tank (skill events refill the rest)
  follow(v, 25, () => ({}));
  assert.ok(v.nitro > tank * 0.45, `recharged to ${v.nitro.toFixed(2)}`);
});

test("speed-dependent steering: full lock at speed stays controllable", () => {
  const v = car("vanta");
  follow(v, 12, () => ({ throttle: 1 }));
  follow(v, 1.5, () => ({ throttle: 1, steer: 1 }));
  assert.ok(Math.abs(v.d) < 10.6, `d=${v.d.toFixed(1)}`);
  assert.ok(v.vf > 20, `still moving forward ${v.vf.toFixed(1)}`);
  // counter-steer out of the corner
  follow(v, 2.5, () => ({ throttle: 1 }));
  assert.ok(Math.abs(v.d) < 10.6);
});

test("wet grip: monsoon rain is controllable but docile", () => {
  const dry = car("vanta");
  follow(dry, 25, () => ({ throttle: 1 }));
  const wet = car("vanta");
  follow(wet, 25, () => ({ throttle: 1 }), 1);
  assert.ok(Math.abs(wet.d) < 10.6, "wet cornering stays on the road");
  assert.ok(wet.vf < dry.vf, `wet equilibrium ${wet.vf.toFixed(1)} < dry ${dry.vf.toFixed(1)}`);
});

test("barrier impacts are survivable and the car recovers", () => {
  const v = car("vanta");
  follow(v, 8, () => ({ throttle: 1 }));
  // deliberately drive hard into the barrier with no corrections
  let hit = 0;
  const steps = Math.round(4 / STEP);
  for (let k = 0; k < steps; k++) {
    v.step(STEP, { ...idle, throttle: 1, steer: 1 }, 0, 1);
    hit = Math.max(hit, v.wallHit);
  }
  assert.ok(hit > 0, "the barrier registered an impact");
  assert.ok(Number.isFinite(v.x + v.z + v.vf));
  follow(v, 3, () => ({ throttle: 1 }));
  assert.ok(v.vf > 12, `recovered to ${v.vf.toFixed(1)}`);
});

test("different cars feel genuinely different", () => {
  const a = car("vanta");
  const b = car("kestrel");
  follow(a, 5, () => ({ throttle: 1 }));
  follow(b, 5, () => ({ throttle: 1 }));
  assert.ok(b.vf > a.vf + 6, `flagship accelerates harder: ${b.vf.toFixed(1)} vs ${a.vf.toFixed(1)}`);
});

test("grand tour: 60 s flat-out lap drive stays sane and covers ground", () => {
  const v = car("falcon");
  let distance = 0;
  let lastS = v.s;
  for (let k = 0; k < 60 / STEP; k++) {
    const look = Math.max(8, v.vf * 0.55);
    const p = track.at(v.s + look);
    const dx = p.x - v.x;
    const dz = p.z - v.z;
    const ch = Math.cos(v.heading);
    const sh = Math.sin(v.heading);
    const alpha = Math.atan2(dx * ch - dz * sh, Math.max(1, dx * sh + dz * ch));
    const desiredYaw = (2 * Math.max(4, v.vf) * Math.sin(alpha)) / look;
    const lock = 0.56 / (1 + Math.max(0, v.vf) / 19);
    const steer = Math.max(-1, Math.min(1, Math.atan((desiredYaw * 2.8) / Math.max(4, v.vf)) / lock));
    v.step(STEP, { ...idle, throttle: k > 1 ? 1 : 0, steer }, 0, 1);
    const adv = track.delta(lastS, v.s);
    lastS = v.s;
    distance += Math.max(0, adv);
    guard(v, k * STEP);
  }
  assert.ok(distance > 2800, `autopilot covered ${distance.toFixed(0)} m flat-out in 60 s`);
});
