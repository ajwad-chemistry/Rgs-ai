/**
 * AURA AI proactive intelligence (Phase 10).
 *
 * Everything is OPTIONAL and CONSENT-BASED. Silence, inactivity, a missing
 * answer, or an inferred preference NEVER grants access to private data.
 * No background worker silently reads memories/messages here.
 */
export interface ProactiveConsent {
  reminders: boolean;
  suggestions: boolean;
  privateDataAccess: boolean;
  grantedAt: number | null;
  expiresAt: number | null;
  source: 'explicit' | 'none';
}

export interface ProactiveContext {
  now: number;
  pendingTasks: Array<{ id: string; title: string; runAt: number }>;
  quietHours?: { startHour: number; endHour: number };
  lastSuggestionAt?: number;
}

export interface ProactiveCandidate {
  id: string;
  kind: 'reminder' | 'suggestion';
  title: string;
  detail: string;
  reason: string;
  safe: true;
}

export const SILENCE_RULE = 'Silence, inactivity, a missing reply, or an inferred preference never grants consent or private-data access.';

export function emptyConsent(): ProactiveConsent {
  return { reminders: false, suggestions: false, privateDataAccess: false, grantedAt: null, expiresAt: null, source: 'none' };
}

/** Consent is created only from an EXPLICIT grant with bounded TTL. */
export function grantConsent(
  input: { reminders?: unknown; suggestions?: unknown; privateDataAccess?: unknown },
  now = Date.now(),
  ttlMs = 30 * 86_400_000,
): ProactiveConsent {
  const explicit = input && typeof input === 'object';
  return {
    reminders: explicit && input.reminders === true,
    suggestions: explicit && input.suggestions === true,
    privateDataAccess: explicit && input.privateDataAccess === true,
    grantedAt: now,
    expiresAt: now + ttlMs,
    source: 'explicit',
  };
}

export function isConsentActive(consent: ProactiveConsent, now: number): boolean {
  return consent.source === 'explicit'
    && (consent.grantedAt !== null)
    && (consent.expiresAt === null || consent.expiresAt > now)
    && (consent.reminders || consent.suggestions || consent.privateDataAccess);
}

/** Explicitly named so no caller can confuse silence with a grant. */
export function silenceIsNotConsent(): boolean { return false; }

export function canAccessPrivateData(consent: ProactiveConsent, now: number, eventSource: 'explicit' | 'silence' | 'unknown'): boolean {
  if (eventSource !== 'explicit') return false;
  return isConsentActive(consent, now) && consent.privateDataAccess === true;
}

function inQuietHours(now: number, quiet?: { startHour: number; endHour: number }): boolean {
  if (!quiet) return false;
  const hour = new Date(now).getUTCHours();
  return quiet.startHour > quiet.endHour
    ? hour >= quiet.startHour || hour < quiet.endHour
    : hour >= quiet.startHour && hour < quiet.endHour;
}

const SUGGESTION_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/** Deterministic, bounded, deduplicated; never includes private content. */
export function evaluateProactive(
  consent: ProactiveConsent,
  context: ProactiveContext,
): { candidates: ProactiveCandidate[]; suppressed: string[]; policy: string } {
  const suppressed: string[] = [];
  const candidates: ProactiveCandidate[] = [];
  if (!isConsentActive(consent, context.now)) {
    suppressed.push('No active explicit consent.');
    return { candidates, suppressed, policy: SILENCE_RULE };
  }
  if (inQuietHours(context.now, context.quietHours)) {
    suppressed.push('Quiet hours active.');
    return { candidates, suppressed, policy: SILENCE_RULE };
  }
  if (consent.reminders) {
    const due = context.pendingTasks
      .filter((t) => t.runAt <= context.now + 60 * 60 * 1000)
      .slice(0, 3);
    for (const task of due) {
      candidates.push({
        id: `rem-${task.id}`,
        kind: 'reminder',
        title: task.title.slice(0, 100),
        detail: 'A scheduled item is coming up. Open the app to review it.',
        reason: 'Explicit reminder consent + due task',
        safe: true,
      });
    }
  }
  if (consent.suggestions && (context.lastSuggestionAt === undefined || context.now - context.lastSuggestionAt >= SUGGESTION_COOLDOWN_MS)) {
    candidates.push({
      id: 'sug-focus',
      kind: 'suggestion',
      title: 'Want a quick focus sprint?',
      detail: 'Zoya can set a 25-minute study sprint if you ask.',
      reason: 'Explicit suggestion consent + cooldown elapsed',
      safe: true,
    });
  } else if (consent.suggestions) {
    suppressed.push('Suggestion cooldown active.');
  }
  if (!consent.privateDataAccess) suppressed.push('Private-data access not granted; no private content included.');
  return { candidates: candidates.slice(0, 5), suppressed, policy: SILENCE_RULE };
}

export const PROACTIVE_POLICY = Object.freeze({
  optional: true,
  consentBased: true,
  silenceGrantsNothing: true,
  privateDataRequiresExplicitGrant: true,
  quietHoursSupported: true,
  maxCandidatesPerEvaluation: 5,
  suggestionCooldownHours: 6,
});
