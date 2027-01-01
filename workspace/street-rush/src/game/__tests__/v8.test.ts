/** Unit tests for V8 features: Pakistani traffic fleet, camera modes, monsoon weather save support. */
import test from "node:test";
import assert from "node:assert/strict";
import { NPC_SIZE } from "../carModel";
import { CAMERA_NAMES } from "../camera";
import { freshSave, loadSave, writeSave, type SaveData } from "../save";

class MemoryStore {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

function useStore(initial?: Record<string, string>) {
  const store = new MemoryStore();
  if (initial) for (const [k, v] of Object.entries(initial)) store.setItem(k, v);
  (globalThis as unknown as { window: unknown }).window = { localStorage: store };
  return store;
}

const KEY = "street-rush-save-v1";

test("traffic fleet includes Pakistani vehicle kinds", () => {
  for (const kind of ["rickshaw", "motorcycle"] as const) {
    const size = NPC_SIZE[kind];
    assert.ok(size.len > 0 && size.wid > 0 && size.mass > 0);
    assert.ok(size.speed > 0 && size.accel > 0);
  }
  // rickshaws are slow and light, bikes slower than cars but nimble
  assert.ok(NPC_SIZE.rickshaw.speed < NPC_SIZE.sedan.speed);
  assert.ok(NPC_SIZE.motorcycle.mass < NPC_SIZE.sedan.mass);
  assert.ok(NPC_SIZE.rickshaw.len < NPC_SIZE.sedan.len);
});

test("four camera modes are available", () => {
  assert.deepEqual([...CAMERA_NAMES], ["Chase", "Hood", "Cockpit", "Cinematic"]);
});

test("monsoon weather and camera 3 persist through the save schema", () => {
  useStore();
  const data: SaveData = { ...freshSave(), settings: { ...freshSave().settings, weather: "monsoon", camera: 3 } };
  writeSave(data);
  const loaded = loadSave();
  assert.equal(loaded.settings.weather, "monsoon");
  assert.equal(loaded.settings.camera, 3);
});

test("out-of-range camera values clamp to the new 0..3 range", () => {
  useStore({ [KEY]: JSON.stringify({ settings: { camera: 9 } }) });
  assert.equal(loadSave().settings.camera, 3);
  useStore({ [KEY]: JSON.stringify({ settings: { camera: -2 } }) });
  assert.equal(loadSave().settings.camera, 0);
});

test("older saves with camera 0..2 migrate unchanged", () => {
  useStore({ [KEY]: JSON.stringify({ settings: { camera: 2 }, credits: 300 }) });
  const s = loadSave();
  assert.equal(s.settings.camera, 2);
  assert.equal(s.credits, 300);
});
