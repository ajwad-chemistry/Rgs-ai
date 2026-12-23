import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IDLE_MOODS,
  advanceTapCombo,
  computeGoldenBreath,
  sampleIdleMood,
} from './hypnosisMath';

test('computeGoldenBreath models asymmetric 11s inhale-hold-exhale cadence smoothly', () => {
  const start = computeGoldenBreath(0);
  assert.equal(start.phase, 'inhale');
  assert.equal(start.level, 0);

  const midInhale = computeGoldenBreath(2.0);
  assert.equal(midInhale.phase, 'inhale');
  assert.ok(midInhale.level > 0.45 && midInhale.level < 0.55);

  const hold = computeGoldenBreath(5.0);
  assert.equal(hold.phase, 'hold');
  assert.equal(hold.level, 1);

  const midExhale = computeGoldenBreath(8.75);
  assert.equal(midExhale.phase, 'exhale');
  assert.ok(midExhale.level > 0.45 && midExhale.level < 0.55);

  const wrap = computeGoldenBreath(11.0);
  assert.equal(wrap.phase, 'inhale');
  assert.equal(wrap.level, 0);
});

test('sampleIdleMood smoothly blends across all 4 curated dark-gold idle moods', () => {
  const first = sampleIdleMood(2, 16);
  assert.equal(first.index, 0);
  assert.equal(first.mix, 0);
  assert.deepEqual(first.floorGlow, IDLE_MOODS[0].floorGlow);

  const blending = sampleIdleMood(14.5, 16);
  assert.equal(blending.index, 0);
  assert.equal(blending.nextIndex, 1);
  assert.ok(blending.mix > 0.2 && blending.mix < 0.99);

  const second = sampleIdleMood(18, 16);
  assert.equal(second.index, 1);
  assert.equal(second.name, IDLE_MOODS[1].name);

  const wrapped = sampleIdleMood(66, 16);
  assert.equal(wrapped.index, 0);
});

test('advanceTapCombo escalates 1..5 within 1.4s window and resets after pause', () => {
  const tap1 = advanceTapCombo(0, -1, 10.0);
  assert.equal(tap1.combo, 1);
  assert.equal(tap1.isBloom, false);
  assert.equal(tap1.ringCount, 1);

  const tap2 = advanceTapCombo(tap1.combo, 10.0, 10.6);
  assert.equal(tap2.combo, 2);

  const tap3 = advanceTapCombo(tap2.combo, 10.6, 11.1);
  assert.equal(tap3.combo, 3);
  assert.equal(tap3.ringCount, 2);

  const tap4 = advanceTapCombo(tap3.combo, 11.1, 11.5);
  assert.equal(tap4.combo, 4);
  assert.equal(tap4.isBloom, true);

  const tap5 = advanceTapCombo(tap4.combo, 11.5, 11.9);
  assert.equal(tap5.combo, 5);
  assert.equal(tap5.ringCount, 3);
  assert.equal(tap5.sparkBurst, 32);

  const tap6Capped = advanceTapCombo(tap5.combo, 11.9, 12.2);
  assert.equal(tap6Capped.combo, 5);

  const resetAfterPause = advanceTapCombo(tap5.combo, 12.2, 15.0);
  assert.equal(resetAfterPause.combo, 1);
  assert.equal(resetAfterPause.isBloom, false);
});
