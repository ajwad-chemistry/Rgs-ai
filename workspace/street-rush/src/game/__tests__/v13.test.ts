/** Redemption flow, soundtrack settings, heavier steering — verification for the creator-code pass. */
import test from "node:test";
import assert from "node:assert/strict";
import { REDEEM_URL, CODE_RE, parseRedeem } from "../redeem";
import { freshSave, loadSave, writeSave } from "../save";
import { CARS } from "../config";
import { computeStats } from "../upgrades";

function stubStorage() {
  const map = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, String(v)),
    },
  };
  return map;
}

test("redeem backend contract: URL, code format, response parsing", () => {
  assert.match(REDEEM_URL, /^https:\/\/[a-z0-9]+\.supabase\.co\/functions\/v1\/redeem$/);
  assert.ok(CODE_RE.test("112233"), "the creator code 112233 is valid");
  assert.ok(CODE_RE.test("WELCOME-2_U"));
  assert.ok(!CODE_RE.test("12"), "too short");
  assert.ok(!CODE_RE.test("<script>alert(1)</script>"), "no injection shapes");
  // success path
  const ok = parseRedeem(200, { ok: true, credits: 10000000000 });
  assert.ok(ok.ok);
  assert.equal(ok.credits, 10000000000);
  assert.ok(ok.text.includes("10,000,000,000"));
  // every honest failure reason maps to a message
  for (const [status, reason] of [[404, "invalid"], [404, "expired"], [404, "exhausted"], [409, "already_used"], [429, "rate_limited"], [500, "db"]] as const) {
    const out = parseRedeem(status, { ok: false, reason });
    assert.ok(!out.ok);
    assert.ok(out.text.length > 12, reason);
    assert.equal(out.credits, 0);
  }
  // malformed / hostile bodies never produce credits
  assert.ok(!parseRedeem(200, { ok: true, credits: -5 }).ok);
  assert.ok(!parseRedeem(200, { ok: true, credits: Number.NaN }).ok);
  assert.ok(!parseRedeem(200, null).ok);
  assert.ok(!parseRedeem(200, undefined).ok);
  assert.ok(!parseRedeem(403, { ok: true, credits: 5 }).ok, "wrong status can never succeed");
});

test("music setting ships default-on-quiet and sanitizes", () => {
  stubStorage();
  const s = freshSave();
  assert.ok(s.settings.music > 0 && s.settings.music <= 1, "music defaults on at a modest volume");
  s.settings.music = 7;
  writeSave(s);
  assert.equal(loadSave().settings.music, 1);
  s.settings.music = -3;
  writeSave(s);
  assert.equal(loadSave().settings.music, 0);
});

test("steering is heavier than the previous build", async () => {
  const { Vehicle } = await import("../vehicle");
  const { Track } = await import("../track");
  const track = new Track();
  const spec = CARS.find((c) => c.id === "vanta")!;
  const v = new Vehicle(computeStats(spec), track);
  v.place(200, 2);
  const idle = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false, reverse: 0 };
  for (let k = 0; k < 190; k++) v.step(1 / 60, { ...idle, throttle: 1 }, 0, 1);
  assert.ok(v.vf > 15, "measured at speed, where the heavy rate applies: " + v.vf.toFixed(1));
  // 0.25 s of full input: old build hit ~0.95 — the new rate lands around 0.6
  for (let k = 0; k < 15; k++) v.step(1 / 60, { ...idle, throttle: 1, steer: 1 }, 0, 1);
  assert.ok(v.steer > 0.35 && v.steer < 0.85, "0.25 s turn-in is deliberately slower: " + v.steer.toFixed(2));
  // still reaches full lock — heavy, not sluggish
  for (let k = 0; k < 75; k++) v.step(1 / 60, { ...idle, throttle: 1, steer: 1 }, 0, 1);
  assert.ok(v.steer >= 0.99, "reaches full lock eventually: " + v.steer.toFixed(3));
  // release springs back
  for (let k = 0; k < 30; k++) v.step(1 / 60, { ...idle, throttle: 1 }, 0, 1);
  assert.ok(v.steer < 0.2, "springs back promptly: " + v.steer.toFixed(3));
});
