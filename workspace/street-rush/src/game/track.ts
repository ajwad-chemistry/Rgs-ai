/** Closed city highway loop, sampled every ~2 m. All lane logic works in (s, d) road space. */

const CONTROL: [number, number, number][] = [
  // x, z, elevation
  [0, 0, 0], [0, 350, 0], [0, 650, 0], [120, 860, 0], [380, 930, 0], [620, 880, 4], [820, 760, 10],
  [950, 560, 10], [960, 330, 10], [900, 140, 3], [1020, -80, 0], [1050, -330, 0], [900, -540, 0],
  [640, -600, 0], [400, -520, 0], [200, -500, 0], [40, -360, 0], [0, -180, 0],
];

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
  slope: number;
}

export class Track {
  x: number[] = [];
  y: number[] = [];
  z: number[] = [];
  tx: number[] = [];
  tz: number[] = [];
  curv: number[] = [];
  length = 0;
  step = 2;
  n = 0;
  private controlS: number[] = [];

  constructor() {
    const dense: [number, number, number][] = [];
    const m = CONTROL.length;
    const controlIdx: number[] = [];
    for (let i = 0; i < m; i++) {
      const p = [CONTROL[(i - 1 + m) % m], CONTROL[i], CONTROL[(i + 1) % m], CONTROL[(i + 2) % m]];
      controlIdx.push(dense.length);
      for (let k = 0; k < 120; k++) {
        const t = k / 120;
        const cr = (a: number) =>
          0.5 *
          (2 * p[1][a] + (-p[0][a] + p[2][a]) * t + (2 * p[0][a] - 5 * p[1][a] + 4 * p[2][a] - p[3][a]) * t * t + (-p[0][a] + 3 * p[1][a] - 3 * p[2][a] + p[3][a]) * t * t * t);
        dense.push([cr(0), cr(1), Math.max(0, cr(2))]);
      }
    }
    const cum = [0];
    for (let i = 1; i <= dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i % dense.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.length = cum[dense.length];
    this.n = Math.round(this.length / 2);
    this.step = this.length / this.n;
    let j = 0;
    for (let i = 0; i < this.n; i++) {
      const s = i * this.step;
      while (cum[j + 1] < s) j++;
      const a = dense[j];
      const b = dense[(j + 1) % dense.length];
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      this.x.push(a[0] + (b[0] - a[0]) * t);
      this.z.push(a[1] + (b[1] - a[1]) * t);
      this.y.push(a[2] + (b[2] - a[2]) * t);
    }
    // smooth elevation so ramps have no kinks
    for (let pass = 0; pass < 40; pass++) {
      const y = this.y.slice();
      for (let i = 0; i < this.n; i++) this.y[i] = (y[(i + this.n - 3) % this.n] + y[i] * 2 + y[(i + 3) % this.n]) / 4;
    }
    for (let i = 0; i < this.n; i++) {
      const a = (i + this.n - 1) % this.n;
      const b = (i + 1) % this.n;
      const dx = this.x[b] - this.x[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz);
      this.tx.push(dx / l);
      this.tz.push(dz / l);
    }
    for (let i = 0; i < this.n; i++) {
      const a = (i + this.n - 4) % this.n;
      const b = (i + 4) % this.n;
      let dh = Math.atan2(this.tx[b], this.tz[b]) - Math.atan2(this.tx[a], this.tz[a]);
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.curv.push(dh / (8 * this.step));
    }
    this.controlS = controlIdx.map((k) => cum[k]);
  }

  /** Arc length at a (possibly fractional) control point index. */
  sAt(control: number) {
    const i = Math.floor(control);
    const a = this.controlS[i % CONTROL.length];
    let b = this.controlS[(i + 1) % CONTROL.length];
    if (b < a) b += this.length;
    return this.wrap(a + (b - a) * (control - i));
  }

  wrap(s: number) {
    return ((s % this.length) + this.length) % this.length;
  }
  /** Signed shortest distance from a to b along the loop. */
  delta(a: number, b: number) {
    let d = this.wrap(b - a);
    if (d > this.length / 2) d -= this.length;
    return d;
  }
  index(s: number) {
    return Math.floor(this.wrap(s) / this.step) % this.n;
  }

  at(s: number, d = 0, out: TrackPoint = { x: 0, y: 0, z: 0, heading: 0, slope: 0 }): TrackPoint {
    const f = this.wrap(s) / this.step;
    const i = Math.floor(f) % this.n;
    const j = (i + 1) % this.n;
    const t = f - Math.floor(f);
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t;
    const tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * t + tz * d;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * t - tx * d;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * t;
    out.heading = Math.atan2(tx, tz);
    out.slope = (this.y[j] - this.y[i]) / this.step;
    return out;
  }

  /** Closest road coordinates for a world position, searching near the previous index. */
  project(x: number, z: number, hint: number) {
    let best = hint;
    let bd = Infinity;
    for (let k = -15; k <= 15; k++) {
      const i = (hint + k + this.n) % this.n;
      const dd = (x - this.x[i]) ** 2 + (z - this.z[i]) ** 2;
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    const dx = x - this.x[best];
    const dz = z - this.z[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const d = dx * this.tz[best] - dz * this.tx[best];
    return { i: best, s: this.wrap(best * this.step + along), d };
  }
}
