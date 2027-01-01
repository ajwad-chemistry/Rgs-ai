/** Wave-2B verification: steering feel, heavy physics, speed rebalance — run on the real vehicle model. */
import test from "node:test";
import assert from "node:assert/strict";
import { Input } from "../input";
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

function follow(v: Vehicle, seconds: number, make: (t: number) => Partial<Controls> = () => ({})) {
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
    v.step(STEP, { ...idle, steer, ...make(t) }, 0, 1);
    assert.ok(Number.isFinite(v.vf + v.x + v.z), `non-finite at t=${t.toFixed(2)}`);
    assert.ok(Math.abs(v.d) < 11.5, `left corridor: d=${v.d.toFixed(1)}`);
  }
}

test("digital steering ramps in progressively and springs back to centre", () => {
  const input = new Input();
  input.press(1, "right");
  const a = input.steerValue();
  const b = input.steerValue();
  const c = input.steerValue();
  assert.ok(a > 0.004 && a < 0.22, `first frames are gentle: ${a.toFixed(3)}`);
  assert.ok(b > a && c > b, "progressive ramp, no jump");
  assert.ok(c < 0.45, `turn-in stays smooth: ${c.toFixed(3)}`);
  for (let i = 0; i < 80; i++) input.steerValue();
  assert.equal(input.steerValue(), 1); // still reaches full lock
  input.release(1);
  for (let i = 0; i < 40; i++) input.steerValue();
  assert.ok(Math.abs(input.steerValue()) < 1e-9, "springs back to centre without sticking");
  // dt independence: same physical time reaches the same lock
  const fast = new Input();
  fast.press(1, "right");
  for (let i = 0; i < 40; i++) fast.steerValue(STEP);
  const slow = new Input();
  slow.press(1, "right");
  for (let i = 0; i < 20; i++) slow.steerValue(STEP * 2);
  assert.ok(Math.abs(fast.steerValue(0) - slow.steerValue(0)) < 0.12, "ramp is dt-consistent");
  // opposite input sweeps through centre quickly, never sticks at zero
  input.press(1, "left");
  const mid = input.steerValue();
  assert.ok(mid < 0, "responds in the new direction immediately after release");
  input.dispose();
});

test("0-100 km/h: starter slowest, flagship fastest, starter stays moderate", () => {
  const t100 = (id: string) => {
    const v = car(id);
    let t = 0;
    while (t < 30 && v.vf < 27.78) {
      follow(v, STEP, () => ({ throttle: 1 }));
      t += STEP;
    }
    return t;
  };
  const starter = t100("vanta");
  const flagship = t100("kestrel");
  assert.ok(starter > 4 && starter < 9.5, `starter 0-100: ${starter.toFixed(1)} s (moderate)`);
  assert.ok(flagship < starter * 0.62, `flagship 0-100: ${flagship.toFixed(1)} s (much faster)`);
  const mid = t100("falcon");
  assert.ok(mid > flagship && mid < starter, "progression between the extremes");
});

test("braking distances are strong and speed-appropriate", () => {
  const stopDist = (id: string, from: number) => {
    const v = car(id);
    follow(v, 20, () => ({ throttle: 1 }));
    assert.ok(v.vf >= from * 0.92, `reached ${v.vf.toFixed(1)}`);
    let dist = 0;
    let lastS = v.s;
    while (v.vf > 0.4) {
      follow(v, STEP, () => ({ brake: 1 }));
      dist += Math.max(0, track.delta(lastS, v.s));
      lastS = v.s;
    }
    return dist;
  };
  const dStarter = stopDist("vanta", 45);
  const dFlagship = stopDist("kestrel", 74);
  assert.ok(dStarter < 170, `vanta 45 m/s stop: ${dStarter.toFixed(0)} m`);
  assert.ok(dFlagship < 260, `kestrel 74 m/s stop: ${dFlagship.toFixed(0)} m`);
  // physics check: distance scales roughly with v²/braking
  assert.ok(dFlagship / dStarter > 1.4, "faster car needs proportionally more road");
});

test("downforce: flat-out the car stays planted and never floats into a drift", () => {
  const v = car("kestrel");
  let worstAngle = 0;
  follow(v, 24, (t) => {
    void t;
    worstAngle = Math.max(worstAngle, v.driftAngle);
    return { throttle: 1 };
  });
  assert.ok(v.vf > 60, `reached high speed ${v.vf.toFixed(1)}`);
  assert.ok(worstAngle < 0.35, `never floats sideways (max drift angle ${worstAngle.toFixed(2)})`);
  assert.ok(!v.drifting, "no unintended drift at speed");
});

test("throttle response is inertial, not a catapult launch", () => {
  const v = car("vanta");
  follow(v, 0.25, () => ({ throttle: 1 }));
  assert.ok(v.vf < 2.6, `after 0.25 s only ${v.vf.toFixed(2)} m/s — gradual`);
  follow(v, 4, () => ({ throttle: 1 }));
  assert.ok(v.vf > 14, `still pulls hard through the gears: ${v.vf.toFixed(1)}`);
});

test("nitro: smooth thrust, no physics jumps, recharge intact", () => {
  const v = car("brawler");
  follow(v, 15, () => ({ throttle: 1 }));
  const normal = v.vf;
  // activation must be smooth: per-step speed gain never exceeds what thrust allows
  let maxGain = 0;
  for (let k = 0; k < 60; k++) {
    const before = v.vf;
    follow(v, STEP, () => ({ throttle: 1, nitro: true }));
    maxGain = Math.max(maxGain, (v.vf - before) / STEP);
  }
  assert.ok(maxGain < 26, `boost accel peak ${maxGain.toFixed(1)} m/s² is bounded`);
  assert.ok(v.vf > normal + 4);
  follow(v, 25, () => ({}));
  assert.ok(v.nitro > 1.2, `recharged to ${v.nitro.toFixed(2)}`);
});

test("rebalanced speeds keep every car in its class", () => {
  const tops = CARS.map((c) => computeStats(c).topSpeed);
  for (let i = 1; i < tops.length; i++) assert.ok(tops[i] > tops[i - 1], `class order ${i}`);
  assert.ok(tops[0] >= 52 && tops[0] <= 58, `starter top ${tops[0]} — controlled, not sluggish`);
  assert.ok(tops[6] <= 90, `flagship top ${tops[6]} — fast but not silly`);
});
