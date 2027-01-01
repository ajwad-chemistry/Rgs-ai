/** Player vehicle dynamics: fixed-step, velocity-based tyre model with momentum and drift.
 *  All upgradeable parameters come from the centralized EffectiveStats calculator. */
import type { Track } from "./track";
import { ROAD_HALF } from "./textures";
import type { EffectiveStats } from "./upgrades";

export interface Controls {
  throttle: number;
  brake: number;
  steer: number; // -1 left .. 1 right (analog capable)
  drift: boolean;
  nitro: boolean;
  reverse: number; // 0..1
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const HALF_WIDTH = 0.98;
const GEARS = [0, 0.17, 0.31, 0.46, 0.62, 0.8, 1.02];

export class Vehicle {
  x = 0;
  z = 0;
  y = 0;
  vy = 0;
  heading = 0;
  vx = 0;
  vz = 0;
  yawRate = 0;
  steer = 0;
  vf = 0; // forward speed
  vl = 0; // lateral speed
  s = 0;
  d = 0;
  idx = 0;
  nitro = 0; // seconds remaining
  boosting = false;
  drifting = false;
  driftAngle = 0;
  slip = 0;
  gear = 1;
  rpm = 0.2;
  shifted = false;
  braking = false;
  // suspension
  roll = 0;
  pitch = 0;
  heave = 0;
  private rollV = 0;
  private pitchV = 0;
  private heaveV = 0;
  wheelSpin = 0;
  stuckTime = 0;
  /** set when the barrier was hit this step (impact speed) */
  wallHit = 0;
  slope = 0;
  private bumpSeed = 0;
  private throttleInput = 0; // smoothed engine response
  private lastLon = 0; // longitudinal accel last step, drives weight-transfer grip

  constructor(public stats: EffectiveStats, private track: Track) {
    this.nitro = stats.nitro;
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  place(s: number, d: number) {
    const p = this.track.at(s, d);
    this.x = p.x;
    this.z = p.z;
    this.y = p.y;
    this.heading = p.heading;
    this.s = this.track.wrap(s);
    this.d = d;
    this.idx = this.track.index(s);
    this.vx = this.vz = this.vy = this.yawRate = this.steer = this.vf = this.vl = 0;
    this.roll = this.pitch = this.heave = this.rollV = this.pitchV = this.heaveV = 0;
    this.throttleInput = this.lastLon = 0;
    this.drifting = this.boosting = false;
    this.driftAngle = this.slip = 0;
    this.stuckTime = 0;
    this.gear = 1;
    this.nitro = this.stats.nitro;
  }

  refill(amount: number) {
    this.nitro = Math.min(this.stats.nitro, this.nitro + amount);
  }

  step(dt: number, c: Controls, wet: number, sensitivity: number) {
    const s = this.stats;
    let fx = Math.sin(this.heading);
    let fz = Math.cos(this.heading);
    let vf = this.vx * fx + this.vz * fz;
    let vl = this.vx * fz - this.vz * fx;
    const speed = Math.hypot(this.vx, this.vz);
    // weight transfer: braking dives the nose (more front grip, less rear), acceleration lifts it
    // speed-squared downforce: the faster the car goes, the more the tyres are pressed
    // onto the road, so high-speed cornering feels planted instead of floaty
    const grip =
      s.handling * (1 - wet * 0.24) * (1 - Math.min(0.16, Math.abs(this.lastLon) / 60)) * (1 + Math.min(0.2, (vf * vf) / 30000));

    // steering input is interpolated: faster re-centering than turn-in, speed-scaled for parking
    // nimbleness, and the usable lock shrinks with speed so high-speed steering stays controllable
    const centering = c.steer === 0 || Math.sign(c.steer) !== Math.sign(this.steer);
    const slowBoost = 1 + 0.55 * (1 - Math.min(1, Math.abs(vf) / 15));
    const rate = (centering ? 7.2 : 2.4) * sensitivity * slowBoost; // heavy, deliberate feel
    this.steer += clamp(c.steer - this.steer, -rate * dt, rate * dt);
    const lock = 0.56 / (1 + Math.abs(vf) / 19);

    // drift state
    if (!this.drifting && c.drift && Math.abs(this.steer) > 0.25 && vf > 12) this.drifting = true;
    const slipAngle = speed > 3 ? Math.atan2(vl, Math.abs(vf)) : 0;
    this.driftAngle = Math.abs(slipAngle);
    if (this.drifting && (vf < 8 || (!c.drift && this.driftAngle < 0.12))) this.drifting = false;

    // longitudinal forces — throttle is smoothed so the engine responds with a little inertia
    // engine inertia: heavier, lazier cars spool up slower than responsive premium ones
    this.throttleInput += (c.throttle - this.throttleInput) * Math.min(1, dt * (7.2 + s.accel * 0.2));
    const throttle = this.throttleInput < 0.005 ? c.throttle : this.throttleInput;
    this.boosting = c.nitro && this.nitro > 0 && vf > 3;
    if (this.boosting) this.nitro = Math.max(0, this.nitro - dt);
    else this.refill(dt * s.nitroPassive);
    const top = s.topSpeed * (this.boosting ? s.nitroTopMult : 1);
    let a = 0;
    this.braking = false;
    if (throttle > 0 && vf > -1) a += s.accel * throttle * Math.max(0, 1 - Math.pow(Math.max(0, vf) / top, 2.2)) * (1 - wet * 0.1);
    if (this.boosting) a += s.nitroThrust * Math.max(0, 1 - vf / top);
    if (c.brake > 0) {
      if (vf > 0.6) {
        // tyres lose a little braking authority at very high speed (aero + load saturation)
        a -= s.braking * c.brake * (1 - wet * 0.22) * (1 - Math.min(0.12, Math.max(0, vf) / 420));
        this.braking = true;
      } else if (c.throttle === 0 && c.reverse === 0) a -= 7 * c.brake * Math.max(0, 1 + vf / 13);
    }
    if (throttle > 0 && vf < -0.6) {
      a += s.braking * 0.8;
      this.braking = true;
    }
    // dedicated reverse: brakes to a stop, then pulls back with a limited reverse speed
    if (c.reverse > 0) {
      if (vf > 0.6) {
        a -= s.braking * 0.9 * c.reverse;
        this.braking = true;
      } else if (throttle === 0) a -= s.accel * 0.42 * c.reverse * Math.max(0.15, 1 + vf / 10);
      if (vf < -9) a += (vf + 9) * 6;
    }
    a -= Math.sign(vf) * (0.42 + vf * vf * 0.00072);
    if (this.drifting && !this.boosting) {
      // sliding tyres can't put down full power: the car settles to a controllable drift pace
      if (a > 0) a *= 0.45;
      const pace = 27 + s.drift * 5 + (s.driftControl - 1) * 15;
      if (vf > pace) a -= Math.min(14, (vf - pace) * 0.9);
    }
    if (vf > top) a -= (vf - top) * 1.2;
    a -= this.slope * 9 * (Math.abs(vf) > 0.5 || c.throttle > 0 ? 1 : 0);
    const before = vf;
    vf += a * dt;
    if (c.throttle === 0 && c.brake === 0 && c.reverse === 0 && Math.abs(vf) < 0.5) vf = 0;
    if (before > 0 && vf < 0 && c.brake > 0) vf = 0;
    this.lastLon = (vf - before) / dt;

    // yaw: bicycle model, limited by what the tyres can actually hold
    let targetYaw = (vf * Math.tan(this.steer * lock)) / 2.8;
    const limit = grip / Math.max(9, Math.abs(vf));
    targetYaw = clamp(targetYaw, -limit, limit);
    if (this.drifting) {
      const control = s.driftControl;
      targetYaw = (this.steer * (0.75 + s.drift * 0.75)) / control + (c.drift ? Math.sign(this.steer) * 0.12 / control : 0);
      // self-aligning so counter-steer always recovers
      if (this.driftAngle > 0.75) targetYaw -= -Math.sign(vl) * (this.driftAngle - 0.75) * 4 * control;
    }
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, dt * (this.drifting ? 5 * s.driftControl : 9));
    if (Math.abs(vf) < 0.3) this.yawRate = 0;

    // world velocity is preserved while the body rotates, which creates lateral slip
    this.vx = fx * vf + fz * vl;
    this.vz = fz * vf - fx * vl;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    fx = Math.sin(this.heading);
    fz = Math.cos(this.heading);
    vf = this.vx * fx + this.vz * fz;
    vl = this.vx * fz - this.vz * fx;

    const tyre = this.drifting ? grip * (0.52 - s.drift * 0.22) * s.driftControl : grip * 1.35;
    const cut = Math.min(Math.abs(vl), tyre * dt + Math.abs(vl) * (this.drifting ? 0.25 : 2.5) * dt);
    vl -= Math.sign(vl) * cut;
    // part of the scrubbed momentum carries forward, so drifts keep their pace
    if (this.drifting && c.throttle > 0 && vf > 0) vf = Math.min(top, vf + cut * 0.4);

    this.vf = vf;
    this.vl = vl;
    this.vx = fx * vf + fz * vl;
    this.vz = fz * vf - fx * vl;
    if (this.drifting) {
      // barrier assist: while sliding, outward speed is capped to what can still be stopped before the rail
      const side = Math.sign(this.d) || 1;
      const rx = this.track.tz[this.idx] * side;
      const rz = -this.track.tx[this.idx] * side;
      const out = this.vx * rx + this.vz * rz;
      const room = Math.max(0, 7.6 - Math.abs(this.d));
      const allowed = Math.sqrt(2 * 16 * room) + 0.8;
      if (out > allowed) {
        const push = Math.min(out - allowed, 60 * dt);
        this.vx -= rx * push;
        this.vz -= rz * push;
      }
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    this.slip = this.drifting ? clamp(this.driftAngle * 2, 0, 1) : clamp((Math.abs(vl) - 2.5) / 7, 0, 1);
    if (this.braking && speed > 16) this.slip = Math.max(this.slip, 0.35);
    if (s.accel > 15 && c.throttle > 0 && vf < 7 && vf > 0.5) this.slip = Math.max(this.slip, 0.4);

    this.confine();

    // ground follow
    const p = this.track.at(this.s);
    this.slope = p.slope * Math.cos(this.heading - p.heading);
    this.y += (p.y - this.y) * Math.min(1, dt * 30);

    // gearbox
    const ratio = Math.abs(vf) / s.topSpeed;
    let g = this.gear;
    if (ratio > GEARS[g] && g < 6) g++;
    else if (g > 1 && ratio < GEARS[g - 1] - 0.03) g--;
    this.shifted = g !== this.gear;
    this.gear = g;
    const lo = GEARS[g - 1];
    const hi = GEARS[g];
    const target = vf < 1 ? 0.18 + c.throttle * 0.25 : clamp(0.35 + ((ratio - lo) / (hi - lo)) * 0.6, 0.2, 1.05);
    this.rpm += (target - this.rpm) * Math.min(1, dt * (this.shifted ? 30 : 9));
    this.wheelSpin += (vf / s.topSpeed > 2 ? 0 : vf) * dt / 0.36;

    // suspension: damped springs driven by the accelerations acting on the body
    const latAcc = vf * this.yawRate;
    const lonAcc = (vf - before) / dt;
    this.bumpSeed += speed * dt;
    const bump = (Math.sin(this.bumpSeed * 1.7) + Math.sin(this.bumpSeed * 0.63)) * Math.min(1, speed / 40) * 0.35;
    const rollSpring = 90 * s.stability;
    const heaveSpring = 160 * s.stability;
    const rollDamp = 11 * s.landingDamping;
    const heaveDamp = 9 * s.landingDamping;
    this.rollV += (clamp((latAcc * 0.0022) / s.stability, -0.07, 0.07) - this.roll) * rollSpring * dt - this.rollV * rollDamp * dt;
    this.roll += this.rollV * dt;
    this.pitchV += (clamp((-lonAcc * 0.0022) / s.stability, -0.045, 0.06) - this.pitch) * rollSpring * dt - this.pitchV * rollDamp * dt;
    this.pitch += this.pitchV * dt;
    this.heaveV += ((bump * 0.02) / s.stability - this.heave) * heaveSpring * dt - this.heaveV * heaveDamp * dt;
    this.heave += this.heaveV * dt;

    const trying = c.throttle > 0 || c.brake > 0 || c.reverse > 0;
    const wrongWay = Math.cos(this.heading - p.heading) < -0.3;
    if ((trying && speed < 1.5) || (wrongWay && speed > 2)) this.stuckTime += dt;
    else this.stuckTime = 0;
  }

  /** Keeps the car inside the barriers with a proper impulse response. */
  private confine() {
    this.wallHit = 0;
    const q = this.track.project(this.x, this.z, this.idx);
    this.idx = q.i;
    this.s = q.s;
    this.d = q.d;
    const p = this.track.at(q.s);
    const rel = this.heading - p.heading;
    // effective half width grows when the car is sideways
    const half = Math.abs(Math.cos(rel)) * HALF_WIDTH + Math.abs(Math.sin(rel)) * 2.2;
    const lim = ROAD_HALF + 0.15 - half;
    if (Math.abs(q.d) <= lim) return;
    const side = Math.sign(q.d);
    const rx = Math.cos(p.heading) * side;
    const rz = -Math.sin(p.heading) * side;
    const over = Math.abs(q.d) - lim;
    this.x -= rx * over;
    this.z -= rz * over;
    this.d = side * lim;
    const vn = this.vx * rx + this.vz * rz;
    if (vn > 0) {
      this.vx -= rx * vn * 1.35;
      this.vz -= rz * vn * 1.35;
      const loss = Math.max(0.7, 1 - vn * 0.012);
      this.vx *= loss;
      this.vz *= loss;
      this.wallHit = vn;
      // nudge the nose back along the road
      const along = Math.cos(rel) >= 0 ? p.heading : p.heading + Math.PI;
      const err = wrapAngle(along - this.heading);
      this.heading += err * Math.min(0.5, 0.08 + vn * 0.02);
      this.yawRate *= 0.3;
      if (vn > 6) this.drifting = false;
    }
  }
}
