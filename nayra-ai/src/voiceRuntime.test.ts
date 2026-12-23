import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeVoiceRuntimeState,
  VoiceOperationEpoch,
  VOICE_RUNTIME_STATES,
} from './voiceRuntime';

test('voice runtime exposes exactly seven canonical, user-facing states', () => {
  assert.deepEqual(VOICE_RUNTIME_STATES, [
    'idle', 'listening', 'thinking', 'speaking', 'success', 'error', 'paused',
  ]);
  assert.equal(new Set(VOICE_RUNTIME_STATES).size, 7);
});

test('legacy error label normalizes without allowing arbitrary runtime states', () => {
  assert.equal(normalizeVoiceRuntimeState('anger'), 'error');
  assert.equal(normalizeVoiceRuntimeState(' SPEAKING '), 'speaking');
  assert.equal(normalizeVoiceRuntimeState('connected'), null);
  assert.equal(normalizeVoiceRuntimeState(null), null);
});

test('a newer voice operation supersedes stale results and cancellation invalidates the active epoch', () => {
  const operations = new VoiceOperationEpoch();
  const first = operations.begin();
  assert.equal(operations.isCurrent(first), true);

  const second = operations.begin();
  assert.notEqual(second, first);
  assert.equal(operations.isCurrent(first), false);
  assert.equal(operations.isCurrent(second), true);

  operations.invalidate();
  assert.equal(operations.isCurrent(second), false);
});
