export type ModerationState = 'active' | 'blocked' | 'unknown';
export type ModerationStatus = 'active' | 'suspended' | 'banned' | 'unknown';

export interface ServerModerationDecision {
  /** `blocked` remains for existing callers; `state` makes uncertainty explicit. */
  blocked: boolean;
  state: ModerationState;
  status: ModerationStatus;
  reason: string | null;
  expiresAt: string | null;
  autoRestored?: boolean;
}

export const MODERATION_OUTAGE_POLICY =
  'If moderation cannot be verified, continue ordinary authenticated user-scoped activity, but return 503 for privileged, external-side-effect, device-bridge, tool-run, or credential-changing operations. Explicit bans and suspensions always deny access.';

export function activeModerationDecision(extra: Partial<ServerModerationDecision> = {}): ServerModerationDecision {
  return { blocked: false, state: 'active', status: 'active', reason: null, expiresAt: null, ...extra };
}

export function unknownModerationDecision(): ServerModerationDecision {
  return {
    blocked: false,
    state: 'unknown',
    status: 'unknown',
    reason: 'Account moderation status could not be verified.',
    expiresAt: null,
  };
}

export function combineModerationDecisions(
  firestore: ServerModerationDecision,
  supabase: ServerModerationDecision,
): ServerModerationDecision {
  const decisions = [firestore, supabase];
  const banned = decisions.find((decision) => decision.status === 'banned');
  if (banned) return banned;
  const otherBlocked = decisions.find((decision) => decision.state === 'blocked');
  if (otherBlocked) return otherBlocked;
  if (decisions.every((decision) => decision.state === 'active')) return activeModerationDecision();
  return unknownModerationDecision();
}

/**
 * Degraded-mode policy: normal user-scoped chat and data access can continue,
 * but sensitive or side-effecting routes require a positively verified status.
 * Keep this allowlist of denied route families intentionally conservative.
 */
export function isModerationSensitiveRequest(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  const route = path.split('?', 1)[0].replace(/\/+$/, '') || '/';
  if (['GET', 'HEAD', 'OPTIONS'].includes(verb)) return false;

  return (
    /^\/bridge(?:\/|$)/i.test(route) ||
    /^\/aura\/admin(?:\/|$)/i.test(route) ||
    /^\/aura\/tools\/[^/]+\/execute$/i.test(route) ||
    /^\/aura\/brain\/[^/]+\/(?:run|cancel)$/i.test(route) ||
    /^\/aura\/tasks\/[^/]+\/(?:execute|do-silently)$/i.test(route) ||
    /^\/aura\/droidpod\/(?:outcome|execute|run)(?:\/|$)/i.test(route) ||
    /^\/aura\/screen\/(?:execute|action|validate-action)(?:\/|$)/i.test(route) ||
    /^\/providers\/(?:[^/]+\/key|gemini\/keys)(?:\/|$)/i.test(route)
  );
}
