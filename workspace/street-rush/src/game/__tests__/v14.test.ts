import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MUSIC_TRACKS, MusicDeck } from "../music";
import { Input } from "../input";
import { loadSave } from "../save";

const root = process.cwd(); // npm test runs from the app root

describe("music deck — user's streamed songs", () => {
  it("carries the full 23-song playlist with permanent direct-stream URLs", () => {
    assert.equal(MUSIC_TRACKS.length, 23);
    const ids = new Set<string>();
    const urls = new Set<string>();
    for (const t of MUSIC_TRACKS) {
      assert.match(t.url, /^https:\/\/www\.dropbox\.com\/scl\/fi\/[0-9a-z]+\/VID_[0-9]+_[0-9]+_[0-9]+\.mp4\?rlkey=[0-9a-z]+&dl=1$/, t.id);
      ids.add(t.id);
      urls.add(t.url);
      assert.match(t.title, /^\d{2} — \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) · \d{1,2}:\d{2} (AM|PM)$/);
    }
    assert.equal(ids.size, 23, "unique ids");
    assert.equal(urls.size, 23, "unique urls");
  });

  it("deck state machine works headlessly (no DOM) and guards autoplay", () => {
    const deck = new MusicDeck();
    deck.setVolume(5); // clamped, no crash
    deck.setScene("menu");
    deck.start(); // no window/document in test env — must be a no-op that flips intent
    assert.ok(deck.title.startsWith("01 — "), deck.title);
    assert.equal(deck.trackCount, 23);
    assert.equal(deck.availableCount, 23);
    assert.equal(deck.exhausted, false);
    deck.skip(1);
    assert.ok(deck.title.startsWith("02 — "), deck.title);
    deck.skip(-2);
    assert.ok(deck.title.startsWith("23 — "), deck.title);
    deck.stop();
    deck.dispose();
  });
});

describe("analog steering slew limiter — touch oversteer fix", () => {
  it("a full-lock flick never snaps instantly and reaches full lock smoothly", () => {
    const input = new Input();
    input.setSteer(1, 1); // slam the wheel to hard right in one event
    const first = Math.abs(input.steerValue(1 / 60));
    assert.ok(first < 0.06, `first frame must be near centre, got ${first}`);
    for (let i = 0; i < 60; i++) input.steerValue(1 / 60);
    assert.equal(input.steerValue(1 / 60), 1, "full lock still reachable within ~1 s");
    input.dispose();
  });

  it("release springs back quickly instead of snapping", () => {
    const input = new Input();
    input.setSteer(1, 1);
    for (let i = 0; i < 90; i++) input.steerValue(1 / 60);
    input.setSteer(1, 0);
    for (let i = 0; i < 20; i++) input.steerValue(1 / 60);
    const mid = Math.abs(input.steerValue(1 / 60));
    assert.ok(mid < 0.12, `must decay to centre, got ${mid}`);
    input.dispose();
  });

  it("touch wheel gain stays calm (no twitch full-lock)", () => {
    const src = readFileSync(join(root, "src/ui/Touch.tsx"), "utf8");
    assert.match(src, /dx \* 0\.72/, "rotary gain must remain 0.72 deg/px");
    assert.doesNotMatch(src, /dx \* 1\.7/, "old twitch gain must not return");
  });
});

describe("settings sanitize — music source & backdrop", () => {
  it("defaults to streamed songs + cosmos backdrop, rejects junk values", () => {
    const d = loadSave(); // no localStorage in test env → sanitized defaults
    assert.equal(d.settings.musicSrc, "dropbox");
    assert.equal(d.settings.bg, "cosmos");
    assert.equal(d.settings.music, 0.45);
  });
});

describe("ship config — caching, manifest, icons", () => {
  it("vercel.json pins no-cache HTML and immutable hashed assets", () => {
    const cfg = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const html = cfg.headers.find((h) => h.source.includes("index"));
    assert.ok(html, "index.html cache rule present");
    assert.match(html.headers[0].value, /no-cache/);
    const assets = cfg.headers.find((h) => h.source.includes("assets"));
    assert.ok(assets, "assets cache rule present");
    assert.match(assets.headers[0].value, /immutable/);
  });

  it("phone app icons + web manifest are wired", () => {
    const manifest = JSON.parse(readFileSync(join(root, "public/manifest.webmanifest"), "utf8")) as {
      icons: Array<{ src: string; sizes: string }>;
    };
    assert.ok(manifest.icons.some((i) => i.sizes === "512x512"));
    assert.ok(manifest.icons.some((i) => i.sizes === "192x192"));
    assert.ok(existsSync(join(root, "public/icons/icon-512.png")));
    assert.ok(existsSync(join(root, "public/icons/icon-192.png")));
    assert.ok(existsSync(join(root, "public/icons/icon-180.png")));
    const html = readFileSync(join(root, "index.html"), "utf8");
    assert.match(html, /apple-touch-icon/);
    assert.match(html, /manifest\.webmanifest/);
  });
});
