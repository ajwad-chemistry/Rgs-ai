/** Lane-based traffic AI (IDM car following + lane changes) and racing rivals, with pooling. */
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";
import { buildNpcTemplate, npcMaterials, NPC_SIZE, type NpcKind, type CarModel } from "./carModel";
import type { Effects } from "./effects";
import type { World } from "./world";

export const LANES = [2, 6, -2, -6]; // +1 direction on the right, oncoming on the left
const laneDir = (d: number) => (d > 0 ? 1 : -1);

export interface Npc {
  active: boolean;
  kind: NpcKind;
  node: TransformNode;
  blob: Mesh;
  s: number;
  d: number;
  lane: number; // target lane centre
  dir: number;
  v: number;
  desired: number;
  len: number;
  wid: number;
  mass: number;
  accel: number;
  cooldown: number;
  stuck: number;
  stun: number;
  yaw: number; // extra yaw after impacts
  passed: boolean;
  near: number; // closest lateral gap recorded while passing
}

export interface Obstacle {
  s: number;
  d: number;
  v: number; // signed along-road speed
  len: number;
}

export interface Rival {
  model: CarModel;
  blob: Mesh;
  s: number;
  d: number;
  lane: number;
  v: number;
  dist: number; // total distance raced
  pace: number;
  name: string;
  finished: number; // finish time, 0 while racing
  spin: number;
  stun: number;
}

export class Traffic {
  npcs: Npc[] = [];
  private templates: { kind: NpcKind; meshes: Mesh[] }[] = [];
  count = 0;

  constructor(private scene: Scene, private world: World, private effects: Effects) {}

  build(pool: number) {
    const mats = npcMaterials(this.scene);
    const defs: [NpcKind, string][] = [
      ["sedan", "#d9dde2"], ["sedan", "#27405f"], ["sedan", "#7b1f27"], ["sedan", "#20262c"], ["taxi", "#f2b90f"],
      ["sports", "#0fa3b1"], ["sports", "#f25c05"], ["van", "#e7e7e3"], ["van", "#3d6b4f"], ["bus", "#0e7a3e"], ["bus", "#c23b22"], ["truck", "#2e5d46"], ["truck", "#8c2f1e"],
      ["rickshaw", "#1a7a3c"], ["rickshaw", "#f2b90f"], ["motorcycle", "#37404d"], ["motorcycle", "#8c2f1e"],
    ];
    for (const [kind, color] of defs) this.templates.push({ kind, meshes: buildNpcTemplate(this.scene, kind, color, mats.body, mats.light) });
    // weighted mix, cycled through the pool — rickshaws and bikes are common on Pakistani roads
    const mix = [0, 4, 1, 5, 9, 2, 7, 11, 3, 4, 13, 0, 6, 8, 10, 1, 12, 2, 5, 14, 13, 3, 14, 1, 9, 13];
    for (let i = 0; i < pool; i++) {
      const t = this.templates[mix[i % mix.length]];
      const node = new TransformNode("npc" + i, this.scene);
      for (const m of t.meshes) {
        const inst = m.createInstance(`npc${i}_${m.name}`);
        inst.parent = node;
        inst.isPickable = false;
      }
      const size = NPC_SIZE[t.kind];
      const blob = this.effects.makeBlob("nblob" + i, size.wid + 0.8, size.len + 0.9);
      node.setEnabled(false);
      blob.setEnabled(false);
      this.npcs.push({
        active: false, kind: t.kind, node, blob, s: 0, d: 2, lane: 2, dir: 1, v: 0, desired: size.speed, len: size.len, wid: size.wid, mass: size.mass, accel: size.accel,
        cooldown: 0, stuck: 0, stun: 0, yaw: 0, passed: false, near: 99,
      });
    }
  }

  clear() {
    this.count = 0;
    for (const n of this.npcs) this.deactivate(n);
  }

  private deactivate(n: Npc) {
    n.active = false;
    n.node.setEnabled(false);
    n.blob.setEnabled(false);
  }

  private clearAt(s: number, lane: number, gap: number, self: Npc) {
    const t = this.world.track;
    return this.npcs.every((o) => o === self || !o.active || Math.abs(o.lane - lane) > 1 || Math.abs(t.delta(s, o.s)) > gap + (o.len + self.len) / 2);
  }

  private spawn(n: Npc, playerS: number, minAhead: number, range: number, avoidStart: boolean) {
    const t = this.world.track;
    for (let attempt = 0; attempt < 6; attempt++) {
      const lane = LANES[Math.floor(Math.random() * 4)];
      // big and slow vehicles keep to the outer lanes (buses, trucks, rickshaws)
      const slow = n.kind === "rickshaw" || n.kind === "bus" || n.kind === "truck";
      const l = n.len > 8 || slow ? 6 * laneDir(lane) : lane;
      let ahead = minAhead + Math.random() * range;
      if (avoidStart && ahead < 70 && l > 0) ahead += 70;
      const s = t.wrap(playerS + ahead);
      if (!this.clearAt(s, l, 16, n)) continue;
      n.active = true;
      n.s = s;
      n.lane = n.d = l;
      n.dir = laneDir(l);
      n.desired = NPC_SIZE[n.kind].speed * (0.85 + Math.random() * 0.3);
      n.v = n.desired * 0.9;
      n.cooldown = 2 + Math.random() * 4;
      n.stuck = n.stun = n.yaw = 0;
      n.passed = ahead < 0;
      n.near = 99;
      n.node.setEnabled(true);
      n.blob.setEnabled(true);
      return true;
    }
    return false;
  }

  /** Fill the road around the player at the start of a session. */
  populate(count: number, playerS: number) {
    this.count = Math.min(count, this.npcs.length);
    for (let i = 0; i < this.count; i++) this.spawn(this.npcs[i], playerS, 35, 400, true);
  }

  update(dt: number, playerS: number, obstacles: Obstacle[], playerDir: number) {
    const t = this.world.track;
    const signals = this.world.signals;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (i >= this.count) {
        if (n.active && Math.abs(t.delta(playerS, n.s)) > 140) this.deactivate(n);
        if (!n.active) continue;
      }
      if (!n.active) {
        this.spawn(n, playerS, playerDir > 0 ? 260 : -360, 200, false);
        continue;
      }
      const rel = t.delta(playerS, n.s);
      if (rel < -130 || rel > 520) {
        this.spawn(n, playerS, playerDir > 0 ? 250 : -380, 220, false);
        continue;
      }

      // leader in this lane: other traffic, player, rivals
      let gap = 200;
      let leadV = n.desired;
      const consider = (os: number, od: number, ov: number, olen: number) => {
        if (Math.abs(od - n.d) > 2.6 && Math.abs(od - n.lane) > 2.2) return;
        const ahead = t.delta(n.s, os) * n.dir;
        if (ahead <= 0 || ahead > 120) return;
        const g = ahead - (n.len + olen) / 2;
        if (g < gap) {
          gap = g;
          leadV = ov * n.dir;
        }
      };
      for (const o of this.npcs) if (o !== n && o.active) consider(o.s, o.d, o.v * o.dir, o.len);
      for (const o of obstacles) consider(o.s, o.d, o.v, o.len);

      // red and amber lights act as a stationary leader at the stop line
      let atSignal = false;
      for (const sig of signals) {
        if (sig.state === "green") continue;
        const dist = t.delta(n.s, sig.s - n.dir * 12) * n.dir - n.len / 2;
        const canStop = sig.state === "red" || dist > (n.v * n.v) / 9;
        if (dist > -1.5 && dist < 90 && canStop && dist + 2 < gap) {
          gap = dist + 2;
          leadV = 0;
          atSignal = true;
        }
      }

      // Intelligent Driver Model
      const b = 4;
      const sStar = 2 + Math.max(0, n.v * 1.2 + (n.v * (n.v - leadV)) / (2 * Math.sqrt(n.accel * b)));
      let a = n.accel * (1 - Math.pow(n.v / n.desired, 4) - Math.pow(sStar / Math.max(0.5, gap), 2));
      a = Math.max(-14, a);
      if (n.stun > 0) {
        n.stun -= dt;
        a = -8;
      }
      n.v = Math.max(0, n.v + a * dt);
      n.s = t.wrap(n.s + n.v * n.dir * dt);

      // lane changes: only when held up and the neighbouring lane is genuinely clear
      n.cooldown -= dt;
      const heldUp = gap < 30 && leadV < n.desired * 0.75 && !atSignal;
      if (heldUp && n.cooldown <= 0 && n.len < 8 && Math.abs(n.d - n.lane) < 0.3) {
        const other = n.lane * n.dir === 2 ? 6 * n.dir : 2 * n.dir;
        const playerClear = obstacles.every((o) => {
          if (Math.abs(o.d - other) > 2.5) return true;
          const r = t.delta(n.s, o.s) * n.dir;
          return r > 22 || r < -26;
        });
        if (playerClear && this.clearAt(n.s, other, 14, n)) {
          n.lane = other;
          n.cooldown = 6;
        } else n.cooldown = 1.2;
      }
      // blocked for a long time away from signals: recycle
      n.stuck = n.v < 0.6 && !atSignal ? n.stuck + dt : 0;
      if (n.stuck > 7) {
        if (Math.abs(rel) > 60) {
          this.deactivate(n);
          continue;
        }
        n.lane = n.lane * n.dir === 2 ? 6 * n.dir : 2 * n.dir;
        n.v = 1.5;
        n.stuck = 3;
      }
      const lateral = (n.lane - n.d) * Math.min(1, dt * 1.6) * Math.min(1, n.v / 6);
      n.d += lateral;
      n.yaw *= Math.exp(-dt * 1.4);

      this.pose(n, lateral / Math.max(dt, 1e-3));
    }
  }

  private pose(n: Npc, lateralSpeed: number) {
    const p = this.world.track.at(n.s, n.d);
    n.node.position.set(p.x, p.y, p.z);
    const heading = p.heading + (n.dir < 0 ? Math.PI : 0);
    n.node.rotation.set(-Math.atan(p.slope) * n.dir, heading + n.yaw + Math.atan2(lateralSpeed * n.dir, Math.max(8, n.v)), 0);
    n.blob.position.set(p.x, p.y + 0.06, p.z);
    n.blob.rotation.set(-Math.atan(p.slope) * n.dir, heading, 0);
  }

  dispose() {
    this.clear();
  }
}

export function updateRivals(rivals: Rival[], traffic: Traffic, world: World, dt: number, playerS: number, playerD: number, playerDist: number, raceTime: number, finish: number, topSpeed: number, racing: boolean) {
  const t = world.track;
  for (const r of rivals) {
    // corner speed from upcoming curvature
    let curve = 0;
    for (let k = 0; k < 12; k++) curve = Math.max(curve, Math.abs(t.curv[t.index(r.s + k * 8)]));
    const corner = curve > 0.002 ? Math.sqrt(20 / curve) : 99;
    // gentle rubber band keeps the field competitive without teleporting
    const band = Math.max(-0.1, Math.min(0.08, (playerDist - r.dist) / 800));
    let target = Math.min(corner, topSpeed * r.pace * (1 + band));
    if (!racing) target = 0;
    if (r.finished) target = 20;

    const blocked = (lane: number) => {
      let gap = 999;
      let v = 99;
      const check = (s: number, d: number, sv: number) => {
        if (Math.abs(d - lane) > 2.3) return;
        const a = t.delta(r.s, s);
        if (a > 0.5 && a < 75 && a < gap) {
          gap = a;
          v = sv;
        } else if (a <= 0.5 && a > -7) gap = Math.min(gap, 6);
      };
      for (const n of traffic.npcs) if (n.active) check(n.s, n.d, n.v * n.dir);
      check(playerS, playerD, target);
      for (const o of rivals) if (o !== r) check(o.s, o.d, o.v);
      return { gap, v };
    };
    const here = blocked(r.lane);
    if (here.gap < 10 + r.v * 0.8 && here.v < target) {
      const options = [2, 6, -2, -6].filter((l) => l !== r.lane && Math.abs(l - r.lane) <= 8);
      let best = r.lane;
      let bestGap = here.gap * 1.3 + 4;
      for (const l of options) {
        const g = blocked(l).gap * (l < 0 ? 0.55 : 1);
        if (g > bestGap) {
          bestGap = g;
          best = l;
        }
      }
      if (best === r.lane && here.gap < 8 + r.v * 0.4) target = Math.max(0, here.v - 1);
      r.lane = best;
    } else if (r.lane < 0 && blocked(2).gap > 40) r.lane = 2;

    if (r.stun > 0) {
      r.stun -= dt;
      target *= 0.5;
    }
    r.v += Math.max(-26 * dt, Math.min((r.stun > 0 ? 4 : 11) * Math.max(0.15, 1 - r.v / (topSpeed * 1.1)) * dt, target - r.v));
    const step = r.v * dt;
    r.s = t.wrap(r.s + step);
    r.dist += step;
    const lateral = Math.max(-9 * dt, Math.min(9 * dt, (r.lane - r.d) * 2.2 * dt)) * Math.min(1, r.v / 10);
    r.d += lateral;
    if (!r.finished && finish && r.dist >= finish) r.finished = raceTime;

    const p = t.at(r.s, r.d);
    const yaw = p.heading + Math.atan2(lateral / Math.max(dt, 1e-3), Math.max(10, r.v));
    r.model.root.position.set(p.x, p.y, p.z);
    r.model.root.rotation.set(-Math.atan(p.slope), yaw, 0);
    r.spin += step / 0.36;
    r.model.wheels.forEach((w, i) => {
      w.spin.rotation.x = r.spin;
      if (i < 2) w.steer.rotation.y = Math.max(-0.35, Math.min(0.35, (r.lane - r.d) * 0.06 + t.curv[t.index(r.s + 8)] * 3));
    });
    r.model.chassis.rotation.z = Math.max(-0.05, Math.min(0.05, t.curv[t.index(r.s)] * r.v * r.v * 0.003));
    r.blob.position.set(p.x, p.y + 0.06, p.z);
    r.blob.rotation.y = yaw;
  }
}
