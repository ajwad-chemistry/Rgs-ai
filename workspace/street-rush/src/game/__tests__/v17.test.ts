import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MusicDeck, trackTitle } from "../music";
import { loadSave } from "../save";
import { QUALITY } from "../config";

const root = process.cwd();

describe("song list — real names, user selection, trash", () => {
  it("titles parse from the owner's recording timestamps", () => {
    assert.equal(trackTitle("VID_20261004_080524_146.mp4"), "4 Oct · 8:05 AM");
    assert.equal(trackTitle("VID_20270101_133100_206.mp4"), "1 Jan · 1:31 PM");
    assert.equal(trackTitle("VID_20261117_221820_770.mp4"), "17 Nov · 10:18 PM");
    // odd files fall back to a cleaned name, never crash
    assert.equal(trackTitle("whatever.mp4"), "whatever");
    assert.equal(trackTitle("VID_x.mp4"), "VID x");
  });

  it("deck lists tracks with trash state and skips trashed ids", () => {
    const deck = new MusicDeck();
    deck.setScene("menu");
    const list = deck.listTracks();
    assert.equal(list.length, 23);
    assert.ok(list.every((t) => !t.excluded));
    assert.ok(list[0].title.includes("Oct"), list[0].title);
    // select by id
    assert.equal(deck.selectTrack("vid_20270101_133100_206"), true);
    assert.equal(deck.currentId, "vid_20270101_133100_206");
    assert.equal(deck.selectTrack("nope"), false);
    // trash: removed from the visible list, rotation skips it
    const firstId = list[0].id;
    deck.excludeTrack(firstId);
    assert.equal(deck.availableCount, 22);
    assert.ok(deck.listTracks().find((t) => t.id === firstId)!.excluded);
    assert.equal(deck.selectTrack(firstId), false);
    // skipping from a trashed current lands on a non-trashed track
    assert.ok(!deck.listTracks().find((t) => t.id === deck.currentId)!.excluded);
    // trash everything except one — rotation must never stall
    for (const t of deck.listTracks()) if (t.id !== "vid_20270101_133100_206") deck.excludeTrack(t.id);
    assert.equal(deck.availableCount, 1);
    deck.skip(1);
    assert.equal(deck.currentId, "vid_20270101_133100_206");
    deck.stop();
    deck.dispose();
  });

  it("game gates the deck on remaining tracks and panels render the picker", () => {
    const game = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.match(game, /availableCount > 0/);
    const panels = readFileSync(join(root, "src/ui/Panels.tsx"), "utf8");
    assert.match(panels, /className=\{"songrow/);
    assert.match(panels, /songtrash/);
    assert.match(panels, /game\.music\.selectTrack/);
    assert.match(panels, /game\.music\.excludeTrack/);
  });
});

describe("ultra-only quality", () => {
  it("save forces the single max tier", () => {
    const d = loadSave();
    assert.equal(d.settings.quality, "ultra");
    assert.deepEqual(Object.keys(QUALITY), ["ultra"]);
  });

  it("settings UI is locked (no quality segment) and monitor never downgrades tiers", () => {
    const panels = readFileSync(join(root, "src/ui/Panels.tsx"), "utf8");
    assert.doesNotMatch(panels, /Seg\(\{ value: s\.quality/);
    assert.match(panels, /ULTRA · MAX/);
    const game = readFileSync(join(root, "src/game/game.ts"), "utf8");
    assert.doesNotMatch(game, /detectQuality/);
    assert.doesNotMatch(game, /applyQuality\(this\.quality\.id === "high" \? "medium" : "low"\)/);
    assert.match(game, /graphics tier itself never changes/);
  });
});
