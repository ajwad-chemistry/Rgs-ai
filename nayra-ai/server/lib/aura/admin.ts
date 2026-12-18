/**
 * AURA AI admin overview (Phase 13).
 *
 * Additive, read-only aggregation for server-side verified admins/owners.
 * No user record, subscription record, UID, API key, token or message body is
 * exposed. No payment gate is introduced: the current policy is FREE.
 */
import { AURA_CONFIG, AURA_LIMITS } from './config';
import { auraAudit, anonymizeActor } from './audit';
import { redactSecrets } from './security';
import { auraToolRegistry } from './tools';
import { auraBrain } from './brain';
import { getPersonalityTag, type PersonalityType } from '../personalities';

export interface AdminOverviewOptions {
  actorUid: string;
  role: 'admin' | 'owner';
  store: Record<string, any>;
  now?: number;
  toolStats?: ReturnType<typeof auraToolRegistry.stats>;
  brainStats?: ReturnType<typeof auraBrain.stats>;
  rateLimiterStats?: { trackedKeys: number; limit: number; windowMs: number };
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function countBy(entries: Array<{ action?: string }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    const key = String(entry.action || 'unknown').slice(0, 60);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 20));
}

function numericSummary(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === 'number' && Number.isFinite(raw)) out[key.slice(0, 40)] = raw;
  }
  return out;
}

/** Read-only, bounded, privacy-preserving overview. */
export function buildAdminOverview(opts: AdminOverviewOptions): Record<string, unknown> {
  const now = opts.now ?? Date.now();
  const store = opts.store || {};
  const devices = store.devicesByUid && typeof store.devicesByUid === 'object' ? store.devicesByUid as Record<string, unknown> : {};
  const uidHashes = Object.keys(devices).slice(0, 100).map((uid) => anonymizeActor(uid));
  const tasks = asArray(store.auraTasks) as Array<{ status?: string }>;
  const legacyJobs = asArray(store.agentJobs) as Array<{ status?: string }>;
  const allAudit = auraAudit.list({ limit: AURA_LIMITS.maxAuditEntries });
  const toolAudit = allAudit.filter((e) => e.source === 'tool');
  const securityAudit = allAudit.filter((e) => e.source === 'security');
  const errors = allAudit.filter((e) => e.outcome === 'error' || e.outcome === 'denied');
  const aiUsage = numericSummary(store.usage);
  const profile = store.profile && typeof store.profile === 'object' ? store.profile as Record<string, any> : {};
  const rawPersonality = String(profile.personality || 'girlfriend');
  const activePersonality: PersonalityType = rawPersonality === 'jarvis_pro' || rawPersonality === 'boyfriend' ? rawPersonality : 'girlfriend';
  const personalityTag = getPersonalityTag(activePersonality, profile.personalityNames, profile.personalityStudio);
  const history = allAudit.slice(-50).map((e) => ({
    id: e.id,
    at: e.at,
    actor: e.actor,
    action: e.action,
    source: e.source,
    outcome: e.outcome,
    detail: redactSecrets(e.detail ?? '').slice(0, 160),
  }));

  return {
    verified: true,
    generatedAt: now,
    adminRole: opts.role,
    actor: anonymizeActor(opts.actorUid),
    app: AURA_CONFIG.brand.name,
    assistant: AURA_CONFIG.brand.assistant,
    personalityTag,
    users: {
      count: Object.keys(devices).length,
      uidHashes,
      status: 'aggregate-only; raw UIDs and records are never returned',
      oneUidPerAccount: AURA_CONFIG.subscription.oneUidPerAccount,
      personalityTagNote: 'Per-user personality tags are returned by the authenticated /admin/users endpoint.',
    },
    subscriptions: {
      policy: AURA_CONFIG.subscription.policy,
      enforcePayment: AURA_CONFIG.subscription.enforcePayment,
      activation: AURA_CONFIG.subscription.activation,
      archivedPlanRulesPreserved: AURA_CONFIG.subscription.archivedPlanRulesPreserved,
      preserveSafepay: AURA_CONFIG.subscription.preserveSafepay,
      note: AURA_CONFIG.subscription.ownerNote,
      recordsModified: 0,
      paymentGateAdded: false,
    },
    systemHealth: {
      ok: true,
      node: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      production: process.env.NODE_ENV === 'production',
      apiVersions: ['1'],
      limits: AURA_LIMITS,
      rateLimiter: opts.rateLimiterStats ?? null,
    },
    toolUsage: {
      registry: opts.toolStats ?? auraToolRegistry.stats(),
      executions: toolAudit.length,
      byAction: countBy(toolAudit),
      note: 'Only verified AURA tool executions are counted; native archived tools are not executed.',
    },
    aiUsage: {
      ...aiUsage,
      brain: opts.brainStats ?? auraBrain.stats(),
      note: 'Numeric usage counters only; prompts, keys and responses are not exposed.',
    },
    tasks: {
      auraTasks: tasks.length,
      byStatus: tasks.reduce<Record<string, number>>((acc, t) => { const k = String(t.status || 'unknown'); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {}),
      legacyAgentJobs: legacyJobs.length,
      legacyJobsByStatus: legacyJobs.reduce<Record<string, number>>((acc, t) => { const k = String(t.status || 'unknown'); acc[k] = (acc[k] ?? 0) + 1; return acc; }, {}),
    },
    errors: {
      total: errors.length,
      recent: errors.slice(-20).map((e) => ({ at: e.at, action: e.action, outcome: e.outcome, detail: redactSecrets(e.detail ?? '').slice(0, 120) })),
      auditStats: auraAudit.stats(),
    },
    securityLogs: {
      total: securityAudit.length,
      recent: securityAudit.slice(-20).map((e) => ({ at: e.at, action: e.action, outcome: e.outcome, detail: redactSecrets(e.detail ?? '').slice(0, 120) })),
    },
    auditHistory: history,
    preserved: {
      legacyAdminEndpoint: '/api/admin/overview (unchanged)',
      databaseFiles: 'data/maya-store.json and per-UID user files (unchanged)',
      subscriptionRecords: 'archived Safepay / plan data (unchanged)',
    },
  };
}

export const ADMIN_POLICY = Object.freeze({
  serverSideVerifiedOnly: true,
  readOnly: true,
  rawUidsExposed: false,
  rawUserRecordsExposed: false,
  subscriptionRecordsModified: 0,
  paymentGateAdded: false,
  auditHistoryMax: 50,
});

/** Canonical task status set for API docs. */
export const AURA_TASK_STATES = ['scheduled', 'running', 'completed', 'failed', 'cancelled'] as const;
