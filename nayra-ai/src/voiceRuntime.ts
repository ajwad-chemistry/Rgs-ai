export const VOICE_RUNTIME_STATES = Object.freeze([
  'idle',
  'listening',
  'thinking',
  'speaking',
  'success',
  'error',
  'paused',
] as const);

export type VoiceRuntimeState = (typeof VOICE_RUNTIME_STATES)[number];

const LEGACY_STATE_ALIASES: Readonly<Record<string, VoiceRuntimeState>> = Object.freeze({
  anger: 'error',
});

export function normalizeVoiceRuntimeState(value: unknown): VoiceRuntimeState | null {
  if (typeof value !== 'string') return null;
  const candidate = value.trim().toLowerCase();
  const normalized = LEGACY_STATE_ALIASES[candidate] || candidate;
  return (VOICE_RUNTIME_STATES as readonly string[]).includes(normalized)
    ? normalized as VoiceRuntimeState
    : null;
}

/**
 * Monotonic request epochs prevent an aborted/late response from an older
 * voice or chat operation from changing the current operation's UI state.
 */
export class VoiceOperationEpoch {
  private value = 0;

  begin(): number {
    this.value = this.value >= Number.MAX_SAFE_INTEGER ? 1 : this.value + 1;
    return this.value;
  }

  invalidate(): number {
    this.value = this.value >= Number.MAX_SAFE_INTEGER ? 1 : this.value + 1;
    return this.value;
  }

  isCurrent(epoch: number): boolean {
    return Number.isSafeInteger(epoch) && epoch === this.value;
  }

  get current(): number {
    return this.value;
  }
}
