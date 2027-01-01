/**
 * STREET RUSH city engine — static collision registry.
 *
 * Axis-aligned footprint boxes (buildings, props) in a coarse spatial hash.
 * Pure data + math: no Babylon imports, fully testable headless. The racing
 * corridor keeps cars on the road by design (that wall system IS the
 * building-collision architecture for structures beyond the shoulder); this
 * registry adds real queries for roadside props inside the corridor and
 * stands ready for any free-roam surface.
 */

export type ColliderKind = "building" | "prop";

export interface StaticHit {
  x: number;
  z: number;
  r: number;
  kind: ColliderKind;
  prop?: number;
}

const CELL = 24;

export class StaticColliders {
  private cells = new Map<string, StaticHit[]>();
  private count = 0;

  add(x: number, z: number, r: number, kind: ColliderKind, prop?: number) {
    const hit: StaticHit = { x, z, r, kind };
    if (prop !== undefined) hit.prop = prop;
    const x0 = Math.floor((x - r) / CELL);
    const x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL);
    const z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx}|${cz}`;
        let list = this.cells.get(key);
        if (!list) this.cells.set(key, (list = []));
        list.push(hit);
      }
    }
    this.count++;
  }

  /** Nearest collider overlapping the disc (x,z,r), or null. */
  query(x: number, z: number, r: number): StaticHit | null {
    const list = this.cells.get(`${Math.floor(x / CELL)}|${Math.floor(z / CELL)}`);
    if (!list) return null;
    let best: StaticHit | null = null;
    let bestD = Infinity;
    for (const h of list) {
      const d = Math.hypot(h.x - x, h.z - z);
      if (d < h.r + r && d < bestD) {
        best = h;
        bestD = d;
      }
    }
    return best;
  }

  get size() {
    return this.count;
  }

  clear() {
    this.cells.clear();
    this.count = 0;
  }
}
