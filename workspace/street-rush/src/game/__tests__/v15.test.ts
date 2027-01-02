import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { QUALITY } from "../config";
import { loadSave } from "../save";
import { GLB_CARS } from "../glbCatalog";
import { RaceRecorder } from "../replay";

const root = process.cwd();

describe("graphics — single maximum tier", () => {
  it("runs Ultra only: maxed pipeline features", () => {
    assert.deepEqual(Object.keys(QUALITY), ["ultra"]);
    const q = QUALITY.ultra;
    assert.equal(q.id, "ultra");
    assert.ok(q.ssao && q.ssr && q.grade && q.bloom && q.blur && q.clearCoat);
    assert.ok(q.msaa >= 4 && q.shadows === 4096 && q.viewDistance === 1300 && q.maxDpr >= 2.5);
  });

  it("pipeline wiring references SSAO2 + SSR + MSAA", () => {
    const src = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.match(src, /SSAO2RenderingPipeline/);
    assert.match(src, /SSRRenderingPipeline/);
    assert.match(src, /p\.samples = q\.msaa/);
    assert.match(src, /img\.contrast = q\.grade/);
  });
});

describe("race replay recorder", () => {
  it("captures at fixed 30 Hz and caps the buffer", () => {
    const r = new RaceRecorder();
    for (let k = 0; k < 600; k++) r.record(1 / 60, { s: k * 0.1, d: 0, h: 0, st: 0, sp: 10, bo: 0, roll: 0, pitch: 0, heave: 0 });
    assert.equal(r.length, 300); // 30 Hz × 10 s
    assert.equal(Math.abs(r.duration - 10) < 0.01, true);
    r.reset();
    assert.equal(r.length, 0);
  });

  it("interpolates smoothly, including the heading seam", () => {
    const r = new RaceRecorder();
    r.record(1 / 30, { s: 0, d: 0, h: 1.0, st: 0, sp: 0, bo: 0, roll: 0, pitch: 0, heave: 0 });
    r.record(1 / 30, { s: 10, d: 2, h: -1.0, st: 1, sp: 20, bo: 1, roll: 0.1, pitch: -0.1, heave: 0.02 });
    const mid = r.sample(0.5 / 30)!;
    assert.ok(Math.abs(mid.s - 5) < 1e-6);
    assert.ok(Math.abs(mid.d - 1) < 1e-6);
    assert.ok(Math.abs(mid.h) < 1e-6, `mid heading should be ~0, got ${mid.h}`);
    assert.ok(Math.abs(mid.sp - 10) < 1e-6);
    assert.ok(mid.bo > 0 && mid.bo < 1);
    // seam: 3.0 → -3.0 wraps through ±π, not through 0
    const w = new RaceRecorder();
    w.record(1 / 30, { s: 0, d: 0, h: 3.0, st: 0, sp: 0, bo: 0, roll: 0, pitch: 0, heave: 0 });
    w.record(1 / 30, { s: 1, d: 0, h: -3.0, st: 0, sp: 0, bo: 0, roll: 0, pitch: 0, heave: 0 });
    const midW = w.sample(0.5 / 30)!;
    assert.ok(Math.abs(Math.abs(midW.h) - Math.PI) < 0.01, `seam midpoint must sit at ±π, got ${midW.h}`);
    // out-of-range times clamp to the nearest frame
    assert.equal(r.sample(-1)?.s, 0);
    assert.equal(r.sample(1)?.s, 10);
  });

  it("empty recorder samples null", () => {
    assert.equal(new RaceRecorder().sample(1), null);
  });
});

describe("car catalogue — 18 licensed models", () => {
  it("expanded to 18 entries, every one license-tagged", () => {
    assert.equal(GLB_CARS.length, 18);
    for (const c of GLB_CARS) {
      assert.ok(c.license.length >= 3, c.id);
      assert.ok(c.credit.length > 4, c.id);
      assert.ok(c.url || c.base, c.id);
    }
  });

  it("vendored zuujis CC0 cars exist on disk with wheel nodes", () => {
    const vendored = ["bluehour", "broadside", "longnote", "quickstep", "skipjack", "windshift"];
    for (const id of vendored) {
      const entry = GLB_CARS.find((c) => c.id === id)!;
      assert.ok(entry.url?.startsWith("models/cars/"), id);
      const p = join(root, "public", entry.url!);
      assert.ok(existsSync(p), `${p} missing`);
      const buf = readFileSync(p);
      assert.equal(buf.subarray(0, 4).toString("ascii"), "glTF", `${id} must be a real GLB`);
      assert.ok(buf.byteLength > 500_000 && buf.byteLength < 1_000_000, `${id} size sane`);
    }
    const bluehour = GLB_CARS.find((c) => c.id === "bluehour")!;
    const wheels = bluehour.wheels as { spin: string[]; steer: string[] };
    assert.deepEqual(wheels.spin, ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"]);
    assert.deepEqual(wheels.steer, ["wheel_fl", "wheel_fr"]);
  });
});

describe("replay & fullscreen wiring", () => {
  it("game routes a replay screen with cinematic camera", () => {
    const src = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.match(src, /startReplay\(\): boolean/);
    assert.match(src, /stepReplay\(dt: number\)/);
    assert.match(src, /this\.recorder\.record\(dt, rec\)/);
    assert.match(src, /this\.recorder\.reset\(\)/);
  });

  it("result screen offers cinematic replay + menu offers fullscreen", () => {
    const app = readFileSync(join(root, "src/App.tsx"), "utf8");
    assert.match(app, /Cinematic replay/);
    assert.match(app, /requestFullscreen/);
    assert.match(app, /view === "replay"/);
  });

  it("brake lamp glow is wired to braking input", () => {
    const src = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.match(src, /tail\.emissiveColor\.set\(0\.95, 0\.14, 0\.18\)/);
  });
});
