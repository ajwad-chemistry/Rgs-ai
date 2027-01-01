import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";
import type { Vehicle } from "./vehicle";
import type { CarModel } from "./carModel";
import type { Track } from "./track";

export const CAMERA_NAMES = ["Chase", "Hood", "Cockpit", "Cinematic"];

export class CameraRig {
  camera: FreeCamera;
  mode = 0;
  shake = 0;
  private yaw = 0;
  private blend = 1;
  private from = new Vector3();
  private dist = 6.4;
  private roll = 0;
  private shot = 0;
  private shotTime = 0;

  constructor(scene: Scene) {
    this.camera = new FreeCamera("cam", new Vector3(0, 5, -10), scene);
    this.camera.minZ = 0.15;
    this.camera.maxZ = 2800;
    this.camera.fov = 0.9;
    this.camera.inputs.clear();
  }

  setMode(mode: number) {
    this.from.copyFrom(this.camera.position);
    this.blend = 0;
    this.mode = mode;
    this.shotTime = 0;
    this.shot = 0;
  }

  snap(heading: number) {
    this.yaw = heading;
    this.blend = 1;
    this.shake = 0;
    this.roll = 0;
  }

  update(dt: number, v: Vehicle, car: CarModel, track: Track) {
    const cam = this.camera;
    const speed = v.speed;
    const k = Math.min(1, speed / v.stats.topSpeed);
    this.shake = Math.max(0, this.shake - dt * 2.2);
    const rumble = this.shake * 0.22 + (v.boosting ? 0.018 : 0) + k * k * 0.008;
    const jx = (Math.random() - 0.5) * rumble;
    const jy = (Math.random() - 0.5) * rumble;
    let target: Vector3;
    let pos: Vector3;
    let fov: number;
    let rollGoal: number;

    if (this.mode === 0) {
      let goal = v.heading;
      if (speed > 6 && v.vf > 0) {
        // look part-way into the slide
        const vel = Math.atan2(v.vx, v.vz);
        goal += Math.atan2(Math.sin(vel - v.heading), Math.cos(vel - v.heading)) * 0.55;
      }
      const diff = Math.atan2(Math.sin(goal - this.yaw), Math.cos(goal - this.yaw));
      this.yaw += diff * Math.min(1, dt * 5.2);
      const dg = 6.8 + k * 0.75 + (v.boosting ? 1.1 : 0) - v.pitch * 14;
      this.dist += (dg - this.dist) * Math.min(1, dt * 3.6);
      const sx = Math.sin(this.yaw);
      const sz = Math.cos(this.yaw);
      pos = new Vector3(v.x - sx * this.dist, v.y + 2.5, v.z - sz * this.dist);
      // never let the camera leave the road corridor
      const q = track.project(pos.x, pos.z, v.idx);
      const lim = 9.1;
      if (Math.abs(q.d) > lim) {
        const over = q.d - Math.sign(q.d) * lim;
        pos.x -= track.tz[q.i] * over;
        pos.z += track.tx[q.i] * over;
      }
      pos.y = Math.max(pos.y, track.y[q.i] + 1.5);
      target = new Vector3(v.x + sx * 4.5 + jx, v.y + 1.05 + v.slope * 4 + jy, v.z + sz * 4.5);
      fov = 0.88 + k * 0.2 + (v.boosting ? 0.17 : 0);
      rollGoal = v.drifting ? -Math.sign(v.vl) * Math.min(0.09, v.driftAngle * 0.14) : v.roll * 0.3;
    } else if (this.mode === 3) {
      // cinematic: low, off-axis shots that cut every few seconds
      this.shotTime -= dt;
      let cut = false;
      if (this.shotTime <= 0) {
        this.shotTime = 6.5;
        this.shot = (this.shot + 1) % 3;
        cut = true;
      }
      const fx = Math.sin(v.heading);
      const fz = Math.cos(v.heading);
      const rx = Math.cos(v.heading);
      const rz = -Math.sin(v.heading);
      if (this.shot === 0) {
        // low front three-quarter
        pos = new Vector3(v.x + fx * 7.5 + rx * 3.4, v.y + 0.65, v.z + fz * 7.5 + rz * 3.4);
      } else if (this.shot === 1) {
        // rear wheel low angle, slightly behind
        pos = new Vector3(v.x - fx * 6.5 + rx * 2.6, v.y + 0.5, v.z - fz * 6.5 + rz * 2.6);
      } else {
        // wide side track shot
        pos = new Vector3(v.x + rx * 8.5 - fx * 3, v.y + 1.7, v.z + rz * 8.5 - fz * 3);
      }
      target = new Vector3(v.x + fx * 2, v.y + 0.75, v.z + fz * 2);
      fov = 0.78 + k * 0.1;
      rollGoal = 0;
      const q = track.project(pos.x, pos.z, v.idx);
      pos.y = Math.max(pos.y, track.y[q.i] + 0.5);
      // each cut is a hard jump, like a film edit
      if (cut) {
        this.from.copyFrom(pos);
        this.blend = 1;
      }
    } else {
      const cockpit = this.mode === 2;
      car.chassis.computeWorldMatrix(true);
      const m = car.chassis.getWorldMatrix();
      const c = car.shape.cabin[car.shape.cabin.length - 1];
      // driver's eye: above the dashboard, behind the windscreen header
      const local = cockpit
        ? new Vector3(-0.38, Math.max(c[3], car.shape.body[3][4]) + 0.36, car.shape.roof[1] - 0.55)
        : new Vector3(0, car.shape.cabin[2][4] - 0.02, c[0] - 0.45);
      pos = Vector3.TransformCoordinates(local, m);
      target = Vector3.TransformCoordinates(local.add(new Vector3(jx * 8, (cockpit ? -1.3 : -0.75) + jy * 8, 12)), m);
      fov = (cockpit ? 1.05 : 0.95) + k * 0.15 + (v.boosting ? 0.14 : 0);
      rollGoal = car.chassis.rotation.z * 0.8;
    }

    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt * 2.6);
      const e = this.blend * this.blend * (3 - 2 * this.blend);
      pos = Vector3.Lerp(this.from, pos, e);
    }
    cam.position.copyFrom(pos);
    cam.position.x += jx;
    cam.position.y += jy;
    cam.setTarget(target);
    this.roll += (rollGoal - this.roll) * Math.min(1, dt * 5);
    cam.rotation.z = this.roll;
    cam.fov += (fov - cam.fov) * Math.min(1, dt * 5);
  }
}
