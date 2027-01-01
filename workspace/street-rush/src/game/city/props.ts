/**
 * STREET RUSH city engine — roadside breakable props.
 *
 * Deterministic placement of cones, barriers and street signs along the
 * drivable shoulder (|lat| 8.7–9.35 m — genuinely reachable when the car
 * runs wide), skipping tunnels, intersections and the bridge/mountain
 * spans. Props render as thin instances (one draw call per kind) and smash
 * on impact: the instance matrix collapses, debris particles fire, the car
 * keeps its momentum — arcade behaviour, real state.
 */

export type PropKind = "cone" | "barrier" | "sign";

export interface PropSpec {
  x: number;
  z: number;
  kind: PropKind;
  yaw: number;
  /** ring distance, kept for debug/minimap */
  s: number;
}

export interface PropTrackQuery {
  /** ring position → world position + heading */
  at(s: number, lat: number): { x: number; z: number; heading: number };
  inTunnel(s: number): boolean;
  /** true when s is inside a dedicated span (bridge/mountain/industrial) or near an intersection */
  blocked(s: number): boolean;
}

const KINDS: PropKind[] = ["cone", "barrier", "sign"];
const STEP = 74;
const SIDES = [1, -1];

/** Deterministic roadside plan for a ring of length L. */
export function planProps(L: number, q: PropTrackQuery, seed = 20270102): PropSpec[] {
  const out: PropSpec[] = [];
  let a = seed >>> 0;
  const rand = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let s = 120; s < L - 40; s += STEP) {
    if (q.inTunnel(s) || q.blocked(s)) continue;
    const side = SIDES[Math.floor(rand() * 2) % 2];
    const lat = side * (8.72 + rand() * 0.58);
    const p = q.at(s + rand() * 8, lat);
    const kind = KINDS[Math.floor(rand() * 3) % 3];
    out.push({ x: p.x, z: p.z, kind, yaw: p.heading, s });
  }
  return out;
}
