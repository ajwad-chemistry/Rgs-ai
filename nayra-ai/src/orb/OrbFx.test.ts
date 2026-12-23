import assert from 'node:assert/strict';
import test from 'node:test';
import { OrbFxEngine } from './OrbFx';
import { getOrbTheme } from './OrbPalettes';

test('OrbFxEngine spawns bounded shockwaves & sparks and decays cleanly', () => {
  const fx = new OrbFxEngine();
  for (let i = 0; i < 6; i++) {
    fx.spawnTapShockwave(1.4);
  }
  const initial = fx.getSnapshot();
  assert.ok(initial.shockwaveCount <= 8, 'shockwave buffer is bounded');
  assert.ok(initial.sparkCount <= 36, 'spark buffer is bounded');
  assert.ok(initial.shockwaveCount >= 2 && initial.sparkCount >= 6);

  for (let t = 0; t < 80; t++) {
    fx.step(0.03, 0);
  }
  const after = fx.getSnapshot();
  assert.equal(after.shockwaveCount, 0, 'shockwaves decay out');
  assert.equal(after.sparkCount, 0, 'sparks decay out');
});

test('OrbFxEngine spring-smooths acoustic energy without overshooting bounds', () => {
  const fx = new OrbFxEngine();
  for (let t = 0; t < 40; t++) {
    fx.step(0.016, 1.0);
  }
  const snap = fx.getSnapshot();
  assert.ok(snap.acousticEnergy > 0.7 && snap.acousticEnergy <= 1.2);
});

test('getOrbTheme always returns a valid Light-Red + White theme', () => {
  for (const state of ['idle', 'listening', 'thinking', 'speaking', 'success', 'error', 'paused', 'anger', 'unknown']) {
    const theme = getOrbTheme(state);
    assert.equal(theme.coreHighlight.startsWith('#'), true);
    assert.ok(theme.ringCount >= 1);
  }
});
