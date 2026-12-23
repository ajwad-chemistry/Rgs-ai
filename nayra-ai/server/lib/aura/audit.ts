/**
 * AURA AI append-only audit log (shared infrastructure).
 * Bounded in-memory ring with privacy-preserving actor ids. Phase 12 extends
 * this with rate limiting and server-side RBAC.
 */
import crypto from 'node:crypto';
import { AURA_LIMITS } from './config';

export type AuditSource = 'http' | 'tool' | 'brain' | 'memory' | 'task' | 'admin' | 'security' | 'voice';
export type AuditOutcome = 'ok' | 'denied' | 'error';

export interface AuditEntry {
  id: string;
  at: number;
  actor: string;
  action: string;
  target?: string;
  outcome: AuditOutcome;
  source: AuditSource;
  detail?: string;
}

export function anonymizeActor(uid: string): string {
  return crypto.createHash('sha256').update(String(uid || 'anonymous')).digest('hex').slice(0, 12);
}

let sequence = 0;

class AuraAuditLog {
  private entries: AuditEntry[] = [];

  record(input: {
    actor: string;
    action: string;
    source: AuditSource;
    outcome?: AuditOutcome;
    target?: string;
    detail?: string;
    at?: number;
  }): AuditEntry {
    const entry: AuditEntry = {
      id: `aud-${Date.now().toString(36)}-${(sequence++).toString(36)}`,
      at: input.at ?? Date.now(),
      actor: anonymizeActor(input.actor),
      action: String(input.action).slice(0, 80),
      source: input.source,
      outcome: input.outcome ?? 'ok',
      ...(input.target ? { target: String(input.target).slice(0, 120) } : {}),
      ...(input.detail ? { detail: String(input.detail).slice(0, 300) } : {}),
    };
    this.entries.push(entry);
    if (this.entries.length > AURA_LIMITS.maxAuditEntries) {
      this.entries.splice(0, this.entries.length - AURA_LIMITS.maxAuditEntries);
    }
    return entry;
  }

  list(filter: { source?: AuditSource; outcome?: AuditOutcome; since?: number; limit?: number } = {}): AuditEntry[] {
    return this.entries
      .filter((e) => !filter.source || e.source === filter.source)
      .filter((e) => !filter.outcome || e.outcome === filter.outcome)
      .filter((e) => !filter.since || e.at >= filter.since)
      .slice(-Math.max(1, Math.min(AURA_LIMITS.maxAuditEntries, filter.limit ?? 100)));
  }

  stats(): { total: number; ok: number; denied: number; error: number; bySource: Record<string, number> } {
    const bySource: Record<string, number> = {};
    for (const e of this.entries) bySource[e.source] = (bySource[e.source] ?? 0) + 1;
    return {
      total: this.entries.length,
      ok: this.entries.filter((e) => e.outcome === 'ok').length,
      denied: this.entries.filter((e) => e.outcome === 'denied').length,
      error: this.entries.filter((e) => e.outcome === 'error').length,
      bySource,
    };
  }

  /** Test-only helper. */
  reset(): void { this.entries = []; sequence = 0; }
}

export const auraAudit = new AuraAuditLog();
