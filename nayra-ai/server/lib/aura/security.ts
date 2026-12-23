/**
 * AURA AI security & backend reliability layer (Phase 12).
 *
 * All authorization decisions are SERVER-SIDE. Roles are never derived from a
 * username, prompt, memory, conversation, screen text or retrieved content.
 * Nothing here changes existing endpoints; AURA routes get the extra guards.
 */
import crypto from 'node:crypto';
import { AURA_CONFIG } from './config';
import { auraAudit } from './audit';

export type AuraRole = 'user' | 'admin' | 'owner';
export type AccountAccessState =
  | 'AUTHENTICATED'
  | 'UNAUTHENTICATED'
  | 'SUSPENDED'
  | 'BANNED'
  | 'SECURITY_RESTRICTED';

export function resolveAccountAccessState(input: {
  authenticated: boolean;
  moderationStatus?: 'active' | 'suspended' | 'banned' | 'unknown' | null;
  securityRestricted?: boolean;
}): AccountAccessState {
  if (input.securityRestricted) return 'SECURITY_RESTRICTED';
  if (!input.authenticated) return 'UNAUTHENTICATED';
  if (input.moderationStatus === 'banned') return 'BANNED';
  if (input.moderationStatus === 'suspended') return 'SUSPENDED';
  if (input.moderationStatus === 'unknown') return 'SECURITY_RESTRICTED';
  return 'AUTHENTICATED';
}

export interface VerifiedIdentity {
  uid: string;
  email?: string;
  authMode?: string;
  /** Optional server-side role lookup result (e.g. Supabase `admin_roles`). */
  serverRole?: string;
}

export interface RoleDecision {
  role: AuraRole;
  source: string;
  trusted: true;
}

/**
 * Resolve a role ONLY from verified server-side inputs.
 * `serverRole` must come from a server-verified table/session, never a client
 * header. Environment allowlists are server configuration, not user input.
 */
export function resolveAuraRole(identity: VerifiedIdentity): RoleDecision {
  // Only a dedicated server-side owner allowlist grants the owner role.
  // An admin UID must never inherit owner privileges via a fallback.
  const owners = new Set((process.env.AURA_OWNER_UIDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const admins = new Set((process.env.NAYRA_ADMIN_UIDS || '').split(',').map((s) => s.trim()).filter(Boolean));
  const adminEmails = new Set((process.env.NAYRA_ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (owners.has(identity.uid)) return { role: 'owner', source: 'server-side owner UID allowlist', trusted: true };
  const normalizedRole = String(identity.serverRole || '').toLowerCase();
  if (['owner', 'super_admin'].includes(normalizedRole)) return { role: 'owner', source: 'server-verified role table', trusted: true };
  if (['admin', 'staff'].includes(normalizedRole) || admins.has(identity.uid) || (identity.email && adminEmails.has(identity.email.toLowerCase()))) {
    return { role: 'admin', source: 'server-verified role / allowlist', trusted: true };
  }
  return { role: 'user', source: 'authenticated session (default)', trusted: true };
}

export function requireAdmin(identity: VerifiedIdentity): { allowed: boolean; role: AuraRole; reason: string } {
  const decision = resolveAuraRole(identity);
  const allowed = decision.role === 'admin' || decision.role === 'owner';
  return { allowed, role: decision.role, reason: allowed ? `Allowed: ${decision.source}` : 'Admin or owner role required (server-side verified).' };
}

const CONSEQUENTIAL = [
  /financial|payment|pay\b|refund|transfer|invoice/i,
  /permanent(ly)?\s+delet|purge|wipe/i,
  /send.*(message|email|whatsapp|sms)|call|post/i,
  /account|credential|password|role|admin|subscription/i,
];

export function isConsequentialAction(action: string): boolean {
  return CONSEQUENTIAL.some((pattern) => pattern.test(String(action || '')));
}

export function requireConfirmation(action: string, confirmed: boolean, actor = 'unknown'): { allowed: boolean; reason: string } {
  if (!isConsequentialAction(action)) return { allowed: true, reason: 'Non-consequential action; no confirmation required.' };
  if (confirmed !== true) {
    auraAudit.record({ actor, action: 'security.confirmation', source: 'security', outcome: 'denied', detail: `Missing explicit confirmation for: ${action}` });
    return { allowed: false, reason: 'Explicit confirmation is required for this consequential action.' };
  }
  return { allowed: true, reason: 'Explicit confirmation provided.' };
}

/** Masks credentials in logs and error messages. */
export function redactSecrets(text: string): string {
  return String(text || '')
    .replace(/\b(?:sk|pk|api)[-_][A-Za-z0-9]{12,}\b/gi, '[REDACTED_KEY]')
    .replace(/\bBearer\s+[A-Za-z0-9._-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:password|otp|pin|cvv|secret)\s*[:=]\s*\S+/gi, '$1: [REDACTED]')
    .replace(/\b\d{13,19}\b/g, '[REDACTED_NUMBER]');
}

/** HTTPS-only, no localhost/private hosts: SSRF guard for external calls. */
export function validateExternalUrl(raw: string): { allowed: boolean; reason: string; url?: string } {
  let parsed: URL;
  try { parsed = new URL(String(raw || '')); } catch { return { allowed: false, reason: 'Invalid URL.' }; }
  if (parsed.protocol !== 'https:') return { allowed: false, reason: 'Only HTTPS URLs are allowed.' };
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1'
  ) {
    return { allowed: false, reason: 'Loopback hosts are not allowed for external calls.' };
  }
  if (/^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\.|^fc[0-9a-f]{2}:|^fd[0-9a-f]{2}:|^fe[89ab][0-9a-f]:|^::ffff:/i.test(host)) {
    return { allowed: false, reason: 'Private network hosts are not allowed for external calls.' };
  }
  return { allowed: true, reason: 'HTTPS external URL accepted.', url: parsed.toString() };
}

export interface RateLimitDecision { allowed: boolean; remaining: number; retryAfterMs: number }

/** Simple, bounded, in-memory sliding-window limiter. */
export class AuraRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxKeys = 5000;
  constructor(private readonly limit = AURA_CONFIG.security.rateLimitPerMinute, private readonly windowMs = 60_000) {}

  check(key: string, now = Date.now()): RateLimitDecision {
    const clean = key.trim().slice(0, 120) || 'anonymous';
    if (!this.hits.has(clean) && this.hits.size >= this.maxKeys) {
      for (const [k, stamps] of this.hits.entries()) {
        if (!stamps.some((t) => now - t < this.windowMs)) this.hits.delete(k);
        if (this.hits.size < this.maxKeys) break;
      }
      if (this.hits.size >= this.maxKeys) {
        const oldestKey = this.hits.keys().next().value;
        if (oldestKey !== undefined) this.hits.delete(oldestKey);
      }
    }
    const recent = (this.hits.get(clean) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(clean, recent);
      return { allowed: false, remaining: 0, retryAfterMs: Math.max(1, this.windowMs - (now - recent[0])) };
    }
    recent.push(now);
    this.hits.set(clean, recent);
    return { allowed: true, remaining: this.limit - recent.length, retryAfterMs: 0 };
  }

  stats(): { trackedKeys: number; limit: number; windowMs: number } {
    return { trackedKeys: this.hits.size, limit: this.limit, windowMs: this.windowMs };
  }

  reset(): void { this.hits.clear(); }
}

export const auraRateLimiter = new AuraRateLimiter();

export const SUPPORTED_API_VERSIONS = ['1'] as const;

export function checkApiVersion(header: unknown): { compatible: boolean; version: string; reason: string } {
  const requested = String(header || '1').trim();
  const compatible = (SUPPORTED_API_VERSIONS as readonly string[]).includes(requested);
  return {
    compatible,
    version: requested,
    reason: compatible ? 'Compatible AURA API version.' : `Unsupported AURA API version ${requested}; supported: ${SUPPORTED_API_VERSIONS.join(', ')}.`,
  };
}

/** Privacy-preserving request id for logs. */
export function requestId(): string {
  return crypto.randomBytes(8).toString('hex');
}

export const SECURITY_POLICY = Object.freeze({
  rbac: 'server-side verified only',
  neverTrust: AURA_CONFIG.owner.neverTrust,
  apiKeyStorage: AURA_CONFIG.security.apiKeyStorage,
  network: AURA_CONFIG.security.network,
  rateLimitPerMinute: AURA_CONFIG.security.rateLimitPerMinute,
  confirmationRequired: AURA_CONFIG.owner.confirmationRequired,
  audit: AURA_CONFIG.security.auditLog,
  apiVersions: SUPPORTED_API_VERSIONS,
  appCheck: 'not configured (no credentials supplied)',
  releaseSigning: 'not configured (debug builds only)',
});
