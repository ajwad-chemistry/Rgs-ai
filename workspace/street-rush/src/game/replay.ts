/**
 * Race replay recorder — pure kinematic capture of the player vehicle.
 * Records pose samples at a fixed rate during a race so the result screen can
 * play a cinematic replay. Interpolation is seam-aware for the heading angle.
 */

export interface ReplayFrame {
  s: number; // track distance
  d: number; // lateral offset
  h: number; // heading (radians)
  st: number; // steering
  sp: number; // forward speed (m/s)
  bo: number; // boosting (0/1)
  roll: number;
  pitch: number;
  heave: number;
}

export class RaceRecorder {
  private frames: ReplayFrame[] = [];
  private acc = 0;
  /** Capture rate in Hz. */
  readonly hz = 30;
  /** Ring cap: 3 minutes of driving at 30 Hz. */
  private readonly cap = 5400;

  get length() {
    return this.frames.length;
  }

  get duration() {
    return this.frames.length / this.hz;
  }

  reset() {
    this.frames = [];
    this.acc = 0;
  }

  /** Accumulates time and captures a fixed-rate sample. */
  record(dt: number, frame: ReplayFrame) {
    this.acc += dt;
    if (this.acc < 1 / this.hz) return;
    this.acc -= 1 / this.hz;
    this.frames.push({ ...frame });
    if (this.frames.length > this.cap) this.frames.shift();
  }

  /** Seam-aware linear interpolation at time t (seconds). */
  sample(t: number): ReplayFrame | null {
    const n = this.frames.length;
    if (!n) return null;
    const idx = t * this.hz;
    const i = Math.min(n - 1, Math.max(0, Math.floor(idx)));
    const j = Math.min(n - 1, i + 1);
    const a = this.frames[i];
    const b = this.frames[j];
    const k = Math.min(1, Math.max(0, idx - i));
    const lerp = (x: number, y: number) => x + (y - x) * k;
    let dh = b.h - a.h;
    if (dh > Math.PI) dh -= 2 * Math.PI;
    else if (dh < -Math.PI) dh += 2 * Math.PI;
    return {
      s: lerp(a.s, b.s),
      d: lerp(a.d, b.d),
      h: a.h + dh * k,
      st: lerp(a.st, b.st),
      sp: lerp(a.sp, b.sp),
      bo: lerp(a.bo, b.bo),
      roll: lerp(a.roll, b.roll),
      pitch: lerp(a.pitch, b.pitch),
      heave: lerp(a.heave, b.heave),
    };
  }
}
