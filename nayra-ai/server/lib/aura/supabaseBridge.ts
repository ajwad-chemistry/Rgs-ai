/**
 * Server-side Firebase UID <-> Supabase Bridge, Moderation Enforcement & Audit Logger.
 *
 * Strictly server-side: uses SUPABASE_SERVICE_ROLE_KEY only from process.env,
 * never exposed to browser or Android APK assets. Preserves existing Supabase
 * UUID primary keys (`public.profiles.id` -> `auth.users.id`) and maps
 * Firebase Auth UID via `public.profiles.firebase_uid`.
 */

import crypto from 'node:crypto';
import type { VerifiedActor } from '../authAndBridge';
import { getPersonalityTag, type PersonalityStudioConfig, type PersonalityType } from '../personalities';
import { resolveAccountAccessState, type AccountAccessState } from './security';
import {
  activeModerationDecision,
  unknownModerationDecision,
  type ServerModerationDecision,
} from './moderationPolicy';

export interface SupabaseBridgeConfig {
  url: string;
  serviceRoleKey: string;
}

const AURA_UID_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateTrustedAuraUid(): string {
  const bytes = crypto.randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += AURA_UID_ALPHABET[bytes[i] % AURA_UID_ALPHABET.length];
  }
  return `AURA-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

export interface SyncedProfileRecord {
  supabaseUid: string | null;
  firebaseUid: string;
  auraUid?: string | null;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  status: 'active' | 'suspended' | 'banned' | 'unknown';
  banReason: string | null;
  suspendReason: string | null;
  suspendExpiresAt: string | null;
  aiUsageCount: number;
  toolExecutionCount: number;
  age?: number | null;
  aboutMe?: string | null;
  userRole?: string | null;
  shareProfileWithAi?: boolean;
  privacyPolicyVersion?: string | null;
  privacyConsentAt?: string | null;
  locationMode?: 'none' | 'approximate' | 'precise';
  enabledPersonalities?: Record<string, boolean> | null;
  personalityConfigs?: Record<string, unknown> | null;
  createdAt: string | null;
  lastLoginAt: string | null;
  lastActivityAt: string | null;
  source: 'supabase' | 'local';
}

export type { ServerModerationDecision } from './moderationPolicy';

export function getSupabaseBridgeConfig(): SupabaseBridgeConfig | null {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceRoleKey) return null;
  return { url, serviceRoleKey };
}

export function evaluateEffectiveModerationRow(
  row: {
    status?: string | null;
    ban_reason?: string | null;
    suspend_reason?: string | null;
    suspend_expires_at?: string | null;
  } | null | undefined,
  nowMs: number = Date.now(),
): ServerModerationDecision {
  if (!row) return activeModerationDecision();
  const rawStatus = String(row.status ?? '').trim().toLowerCase();
  if (!rawStatus || rawStatus === 'active') return activeModerationDecision();
  if (rawStatus === 'banned') {
    return {
      blocked: true,
      state: 'blocked',
      status: 'banned',
      reason: String(row.ban_reason || 'Account permanently banned by Super Admin.'),
      expiresAt: null,
    };
  }
  if (rawStatus === 'suspended') {
    const expStr = row.suspend_expires_at ? String(row.suspend_expires_at) : null;
    const expMs = expStr ? Date.parse(expStr) : NaN;
    if (expStr && Number.isFinite(expMs) && expMs <= nowMs) {
      return activeModerationDecision({ autoRestored: true });
    }
    return {
      blocked: true,
      state: 'blocked',
      status: 'suspended',
      reason: String(row.suspend_reason || 'Account temporarily suspended by Super Admin.'),
      expiresAt: expStr,
    };
  }
  return unknownModerationDecision();
}

async function supabaseRestFetch(
  cfg: SupabaseBridgeConfig,
  path: string,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('apikey', cfg.serviceRoleKey);
  headers.set('Authorization', `Bearer ${cfg.serviceRoleKey}`);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  return fetchImpl(`${cfg.url}${path}`, {
    ...init,
    headers,
    signal: init.signal || AbortSignal.timeout(8_000),
  });
}

async function findProfileByFirebaseUid(
  cfg: SupabaseBridgeConfig,
  firebaseUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const q = encodeURIComponent(firebaseUid);
  const resp = await supabaseRestFetch(
    cfg,
    `/rest/v1/profiles?firebase_uid=eq.${q}&limit=1`,
    { method: 'GET' },
    fetchImpl,
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<Record<string, any>>;
  return rows[0] || null;
}

async function findProfileByEmail(
  cfg: SupabaseBridgeConfig,
  email: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const q = encodeURIComponent(email.toLowerCase());
  const resp = await supabaseRestFetch(
    cfg,
    `/rest/v1/profiles?email=eq.${q}&limit=1`,
    { method: 'GET' },
    fetchImpl,
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<Record<string, any>>;
  return rows[0] || null;
}

async function createSupabaseAuthUserForFirebase(
  cfg: SupabaseBridgeConfig,
  firebaseUid: string,
  email: string,
  displayName?: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const resp = await supabaseRestFetch(
    cfg,
    '/auth/v1/admin/users',
    {
      method: 'POST',
      body: JSON.stringify({
        email,
        email_confirm: true,
        user_metadata: {
          firebase_uid: firebaseUid,
          full_name: displayName || undefined,
          provider: 'firebase_google',
        },
      }),
    },
    fetchImpl,
  );
  if (!resp.ok) return null;
  const data = (await resp.json().catch(() => ({}))) as { id?: string; user?: { id?: string } };
  return data.id || data.user?.id || null;
}

const inFlightUidSyncs = new Map<string, Promise<SyncedProfileRecord>>();

async function findProfileByAuraUid(
  cfg: SupabaseBridgeConfig,
  auraUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const q = encodeURIComponent(auraUid.trim().toUpperCase());
  const resp = await supabaseRestFetch(
    cfg,
    `/rest/v1/profiles?aura_uid=eq.${q}&limit=1`,
    { method: 'GET' },
    fetchImpl,
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<Record<string, any>>;
  return rows[0] || null;
}

async function findProfileBySupabaseId(
  cfg: SupabaseBridgeConfig,
  supabaseId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(supabaseId.trim())) {
    return null;
  }
  const q = encodeURIComponent(supabaseId.trim());
  const resp = await supabaseRestFetch(
    cfg,
    `/rest/v1/profiles?id=eq.${q}&limit=1`,
    { method: 'GET' },
    fetchImpl,
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Array<Record<string, any>>;
  return rows[0] || null;
}

export async function resolveProfileByAnyUid(
  cfg: SupabaseBridgeConfig,
  anyUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const clean = anyUid.trim();
  if (!clean) return null;
  if (/^AURA-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(clean)) {
    const byAura = await findProfileByAuraUid(cfg, clean, fetchImpl);
    if (byAura) return byAura;
  }
  const byFb = await findProfileByFirebaseUid(cfg, clean, fetchImpl);
  if (byFb) return byFb;
  return findProfileBySupabaseId(cfg, clean, fetchImpl);
}

export async function syncFirebaseActorToSupabase(
  actor: VerifiedActor,
  extra?: { displayName?: string | null; photoURL?: string | null; touchLogin?: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<SyncedProfileRecord> {
  const key = actor.uid ? `${actor.uid}:${fetchImpl === fetch ? 'live' : 'custom'}` : '';
  if (key && inFlightUidSyncs.has(key)) {
    return inFlightUidSyncs.get(key)!;
  }
  const task = syncFirebaseActorToSupabaseInner(actor, extra, fetchImpl).finally(() => {
    if (key) inFlightUidSyncs.delete(key);
  });
  if (key) inFlightUidSyncs.set(key, task);
  return task;
}

async function syncFirebaseActorToSupabaseInner(
  actor: VerifiedActor,
  extra?: { displayName?: string | null; photoURL?: string | null; touchLogin?: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<SyncedProfileRecord> {
  const nowIso = new Date().toISOString();
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !actor.uid || actor.authMode === 'local_preview') {
    return {
      supabaseUid: null,
      firebaseUid: actor.uid,
      email: actor.email || null,
      displayName: extra?.displayName || null,
      photoURL: extra?.photoURL || null,
      status: 'active',
      banReason: null,
      suspendReason: null,
      suspendExpiresAt: null,
      aiUsageCount: 0,
      toolExecutionCount: 0,
      createdAt: null,
      lastLoginAt: nowIso,
      lastActivityAt: nowIso,
      source: 'local',
    };
  }

  let profile = await findProfileByFirebaseUid(cfg, actor.uid, fetchImpl);
  if (!profile && actor.email) {
    const byEmail = await findProfileByEmail(cfg, actor.email, fetchImpl);
    if (byEmail && (!byEmail.firebase_uid || String(byEmail.firebase_uid) === actor.uid)) {
      profile = byEmail;
    }
  }
  if (!profile && actor.email) {
    const newSupabaseUid = await createSupabaseAuthUserForFirebase(
      cfg,
      actor.uid,
      actor.email,
      extra?.displayName,
      fetchImpl,
    );
    if (newSupabaseUid) {
      const issuedAuraUid = generateTrustedAuraUid();
      await supabaseRestFetch(
        cfg,
        '/rest/v1/profiles',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
          body: JSON.stringify({
            id: newSupabaseUid,
            firebase_uid: actor.uid,
            aura_uid: issuedAuraUid,
            email: actor.email.toLowerCase(),
            display_name: extra?.displayName || actor.email.split('@')[0],
            photo_url: extra?.photoURL || null,
            last_login_at: nowIso,
            last_activity_at: nowIso,
            updated_at: nowIso,
          }),
        },
        fetchImpl,
      );
      profile = await findProfileByFirebaseUid(cfg, actor.uid, fetchImpl);
    } else {
      // Handle concurrent first-login race where another worker created the record first.
      profile = await findProfileByFirebaseUid(cfg, actor.uid, fetchImpl);
      if (!profile) {
        const byEmail = await findProfileByEmail(cfg, actor.email, fetchImpl);
        if (byEmail && (!byEmail.firebase_uid || String(byEmail.firebase_uid) === actor.uid)) {
          profile = byEmail;
        }
      }
    }
  }

  if (!profile) {
    return {
      supabaseUid: null,
      firebaseUid: actor.uid,
      email: actor.email || null,
      displayName: extra?.displayName || null,
      photoURL: extra?.photoURL || null,
      status: 'active',
      banReason: null,
      suspendReason: null,
      suspendExpiresAt: null,
      aiUsageCount: 0,
      toolExecutionCount: 0,
      createdAt: null,
      lastLoginAt: nowIso,
      lastActivityAt: nowIso,
      source: 'local',
    };
  }

  const evalMod = evaluateEffectiveModerationRow(profile);
  const patch: Record<string, unknown> = {
    firebase_uid: actor.uid,
    last_activity_at: nowIso,
    updated_at: nowIso,
  };
  if (!profile.aura_uid) {
    patch.aura_uid = generateTrustedAuraUid();
  }
  if (extra?.touchLogin) patch.last_login_at = nowIso;
  if (extra?.displayName) patch.display_name = extra.displayName;
  if (extra?.photoURL) patch.photo_url = extra.photoURL;
  if (evalMod.autoRestored) {
    patch.status = 'active';
    patch.suspend_reason = null;
    patch.suspend_expires_at = null;
  }

  const patchResp = await supabaseRestFetch(
    cfg,
    `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
    {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify(patch),
    },
    fetchImpl,
  );
  if (patchResp.ok) {
    const updatedRows = (await patchResp.json().catch(() => [])) as Array<Record<string, any>>;
    if (updatedRows[0]) profile = updatedRows[0];
  }

  const finalMod = evaluateEffectiveModerationRow(profile);
  return {
    supabaseUid: String(profile.id),
    firebaseUid: String(profile.firebase_uid || actor.uid),
    auraUid: profile.aura_uid ? String(profile.aura_uid) : (patch.aura_uid ? String(patch.aura_uid) : null),
    email: profile.email ? String(profile.email) : actor.email || null,
    displayName: profile.display_name ? String(profile.display_name) : extra?.displayName || null,
    photoURL: profile.photo_url ? String(profile.photo_url) : extra?.photoURL || null,
    status: finalMod.status,
    banReason: finalMod.status === 'banned' ? finalMod.reason : null,
    suspendReason: finalMod.status === 'suspended' ? finalMod.reason : null,
    suspendExpiresAt: finalMod.expiresAt,
    aiUsageCount: Number(profile.ai_usage_count || 0),
    toolExecutionCount: Number(profile.tool_execution_count || 0),
    age: typeof profile.age === 'number' ? profile.age : null,
    aboutMe: profile.about_me ? String(profile.about_me) : null,
    userRole: profile.user_role ? String(profile.user_role) : null,
    shareProfileWithAi: profile.share_profile_with_ai !== false,
    privacyPolicyVersion: profile.privacy_policy_version ? String(profile.privacy_policy_version) : null,
    privacyConsentAt: profile.privacy_consent_at ? String(profile.privacy_consent_at) : null,
    locationMode: (profile.location_mode as 'none' | 'approximate' | 'precise') || 'none',
    enabledPersonalities: (profile.enabled_personalities as Record<string, boolean>) || null,
    personalityConfigs: (profile.personality_configs as Record<string, unknown>) || null,
    createdAt: profile.created_at ? String(profile.created_at) : null,
    lastLoginAt: profile.last_login_at ? String(profile.last_login_at) : nowIso,
    lastActivityAt: profile.last_activity_at ? String(profile.last_activity_at) : nowIso,
    source: 'supabase',
  };
}

export interface ModerationPersistenceWriteResult {
  configured: boolean;
  persisted: boolean;
  auditLogged: boolean;
  reason?: string;
}

export async function checkSupabaseModeration(
  firebaseUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ServerModerationDecision> {
  if (firebaseUid === 'local-preview') return activeModerationDecision();
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !firebaseUid) return unknownModerationDecision();
  try {
    const q = encodeURIComponent(firebaseUid);
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?firebase_uid=eq.${q}&limit=1`,
      { method: 'GET' },
      fetchImpl,
    );
    if (!resp.ok) return unknownModerationDecision();
    const rows = await resp.json() as Array<Record<string, any>>;
    if (!Array.isArray(rows)) return unknownModerationDecision();
    if (rows.length === 0) return activeModerationDecision();
    const profile = rows[0];
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return unknownModerationDecision();

    const decision = evaluateEffectiveModerationRow(profile);
    if (decision.autoRestored) {
      // Expiry is enforced from the timestamp even when the best-effort cleanup
      // patch fails; a cleanup failure must not silently change the decision.
      await supabaseRestFetch(
        cfg,
        `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'active',
            suspend_reason: null,
            suspend_expires_at: null,
            updated_at: new Date().toISOString(),
          }),
        },
        fetchImpl,
      ).catch(() => undefined);
    }
    return decision;
  } catch {
    return unknownModerationDecision();
  }
}

export async function writeSupabaseModeration(
  targetUid: string,
  input: {
    status: 'active' | 'banned' | 'suspended';
    reason?: string | null;
    expiresAt?: string | null;
    actorUid?: string | null;
    actorRole?: string | null;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<ModerationPersistenceWriteResult> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, persisted: false, auditLogged: false, reason: 'not_configured' };
  if (!targetUid) return { configured: true, persisted: false, auditLogged: false, reason: 'invalid_target' };

  try {
    const profile = await resolveProfileByAnyUid(cfg, targetUid, fetchImpl);
    if (!profile) return { configured: true, persisted: false, auditLogged: false, reason: 'profile_lookup_failed_or_not_found' };

    const body: Record<string, unknown> = {
      status: input.status,
      updated_at: new Date().toISOString(),
    };
    if (input.status === 'banned') {
      body.ban_reason = input.reason || 'Banned by Super Admin';
      body.suspend_reason = null;
      body.suspend_expires_at = null;
    } else if (input.status === 'suspended') {
      body.suspend_reason = input.reason || 'Temporarily suspended';
      body.suspend_expires_at = input.expiresAt ? new Date(input.expiresAt).toISOString() : null;
      body.ban_reason = null;
    } else {
      body.ban_reason = null;
      body.suspend_reason = null;
      body.suspend_expires_at = null;
    }

    const writeResp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(body),
      },
      fetchImpl,
    );
    const updatedRows = writeResp.ok
      ? await writeResp.json().catch(() => []) as Array<Record<string, any>>
      : [];
    const persisted = writeResp.ok && Array.isArray(updatedRows) && updatedRows.length > 0;

    let auditLogged = false;
    try {
      const auditResp = await supabaseRestFetch(
        cfg,
        '/rest/v1/admin_audit_logs',
        {
          method: 'POST',
          body: JSON.stringify({
            actor_uid: input.actorUid && /^[0-9a-f-]{36}$/i.test(input.actorUid) ? input.actorUid : null,
            actor_role: input.actorRole || 'super_admin',
            action: `moderate_${input.status}`,
            target_uid: profile.id,
            target_resource: `profiles:${profile.firebase_uid || targetUid}`,
            metadata: {
              status: input.status,
              reason: input.reason || null,
              expiresAt: input.expiresAt || null,
              auraUid: profile.aura_uid || null,
              persistenceOutcome: persisted ? 'persisted' : 'failed',
            },
          }),
        },
        fetchImpl,
      );
      auditLogged = auditResp.ok;
    } catch {
      auditLogged = false;
    }

    return {
      configured: true,
      persisted,
      auditLogged,
      ...(!persisted ? { reason: writeResp.ok ? 'no_rows_updated' : `http_${writeResp.status}` } : {}),
    };
  } catch {
    return { configured: true, persisted: false, auditLogged: false, reason: 'backend_error_or_timeout' };
  }
}

/** Backwards-compatible boolean wrapper for existing call sites. */
export async function persistSupabaseModeration(
  targetUid: string,
  input: Parameters<typeof writeSupabaseModeration>[1],
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  return (await writeSupabaseModeration(targetUid, input, fetchImpl)).persisted;
}

export async function recordSupabaseUsageAndLog(
  input: {
    firebaseUid: string;
    kind: 'ai' | 'tool';
    providerId?: string;
    modelId?: string;
    estimatedTokens?: number;
    toolId?: string;
    outcome?: string;
    durationMs?: number;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !input.firebaseUid || input.firebaseUid === 'local-preview') return false;
  try {
    const profile = await findProfileByFirebaseUid(cfg, input.firebaseUid, fetchImpl);
    const supabaseUid = profile ? String(profile.id) : null;
    if (input.kind === 'ai') {
      await supabaseRestFetch(
        cfg,
        '/rest/v1/aura_ai_usage_logs',
        {
          method: 'POST',
          body: JSON.stringify({
            supabase_uid: supabaseUid,
            firebase_uid: input.firebaseUid,
            provider_id: input.providerId || 'gemini',
            model_id: input.modelId || '',
            estimated_tokens: Math.max(0, Math.round(input.estimatedTokens || 0)),
            status: input.outcome || 'ok',
          }),
        },
        fetchImpl,
      );
      if (profile) {
        await supabaseRestFetch(
          cfg,
          `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              ai_usage_count: Number(profile.ai_usage_count || 0) + 1,
              last_activity_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }),
          },
          fetchImpl,
        );
      }
    } else {
      await supabaseRestFetch(
        cfg,
        '/rest/v1/aura_tool_execution_logs',
        {
          method: 'POST',
          body: JSON.stringify({
            supabase_uid: supabaseUid,
            firebase_uid: input.firebaseUid,
            tool_id: input.toolId || 'unknown',
            outcome: input.outcome || 'ok',
            duration_ms: Math.max(0, Math.round(input.durationMs || 0)),
          }),
        },
        fetchImpl,
      );
      if (profile) {
        await supabaseRestFetch(
          cfg,
          `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              tool_execution_count: Number(profile.tool_execution_count || 0) + 1,
              last_activity_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }),
          },
          fetchImpl,
        );
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function persistSupabaseMessage(
  input: {
    firebaseUid: string;
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'critical';
    senderEmail?: string;
    actorRole?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return null;
  try {
    const profile = await resolveProfileByAnyUid(cfg, input.firebaseUid, fetchImpl);
    const resolvedFirebaseUid = profile?.firebase_uid ? String(profile.firebase_uid) : input.firebaseUid;
    const resp = await supabaseRestFetch(
      cfg,
      '/rest/v1/aura_user_messages',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          supabase_uid: profile ? String(profile.id) : null,
          firebase_uid: resolvedFirebaseUid,
          title: input.title,
          body: input.body,
          severity: input.severity,
          sender_email: input.senderEmail || 'superadmin@aura.ai',
        }),
      },
      fetchImpl,
    );
    if (!resp.ok) return null;
    const rows = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    await supabaseRestFetch(
      cfg,
      '/rest/v1/admin_audit_logs',
      {
        method: 'POST',
        body: JSON.stringify({
          actor_role: input.actorRole || 'super_admin',
          action: 'admin_message_send',
          target_uid: profile ? String(profile.id) : null,
          target_resource: `aura_user_messages:${resolvedFirebaseUid}`,
          metadata: { title: input.title, severity: input.severity },
        }),
      },
      fetchImpl,
    ).catch(() => {});
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function persistSupabaseAnnouncement(
  input: {
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'critical';
    active?: boolean;
    actorRole?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return null;
  try {
    const resp = await supabaseRestFetch(
      cfg,
      '/rest/v1/aura_announcements',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          title: input.title,
          body: input.body,
          severity: input.severity,
          active: input.active !== false,
        }),
      },
      fetchImpl,
    );
    if (!resp.ok) return null;
    const rows = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    await supabaseRestFetch(
      cfg,
      '/rest/v1/admin_audit_logs',
      {
        method: 'POST',
        body: JSON.stringify({
          actor_role: input.actorRole || 'super_admin',
          action: 'admin_announcement_publish',
          target_resource: 'aura_announcements',
          metadata: { title: input.title, severity: input.severity, active: input.active !== false },
        }),
      },
      fetchImpl,
    ).catch(() => {});
    return rows[0] || null;
  } catch {
    return null;
  }
}

export async function persistSupabasePrivacyConsent(
  input: {
    firebaseUid: string;
    policyVersion: string;
    consentedAtIso: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !input.firebaseUid) return false;
  try {
    const profile = await findProfileByFirebaseUid(cfg, input.firebaseUid, fetchImpl);
    if (!profile) return false;
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          privacy_policy_version: input.policyVersion,
          privacy_consent_at: input.consentedAtIso,
          updated_at: new Date().toISOString(),
        }),
      },
      fetchImpl,
    );
    await supabaseRestFetch(
      cfg,
      '/rest/v1/privacy_consents',
      {
        method: 'POST',
        body: JSON.stringify({
          uid: String(profile.id),
          consent_version: input.policyVersion,
          consent_type: 'aura_privacy_policy',
          consented_at: input.consentedAtIso,
        }),
      },
      fetchImpl,
    ).catch(() => {});
    return resp.ok;
  } catch {
    return false;
  }
}

export async function persistSupabaseProfileOnboarding(
  input: {
    firebaseUid: string;
    displayName?: string | null;
    age?: number | null;
    aboutMe?: string | null;
    userRole?: string | null;
    shareProfileWithAi?: boolean;
    locationMode?: 'none' | 'approximate' | 'precise';
    enabledPersonalities?: Record<string, boolean>;
    personalityConfigs?: Record<string, unknown>;
    personalityStudio?: PersonalityStudioConfig;
    personalityUnlocked?: boolean;
    activePersonality?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !input.firebaseUid) return false;
  try {
    const profile = await findProfileByFirebaseUid(cfg, input.firebaseUid, fetchImpl);
    if (!profile) return false;
    const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.displayName !== undefined) body.display_name = input.displayName;
    if (input.age !== undefined) body.age = input.age;
    if (input.aboutMe !== undefined) body.about_me = input.aboutMe;
    if (input.userRole !== undefined) body.user_role = input.userRole;
    if (typeof input.shareProfileWithAi === 'boolean') body.share_profile_with_ai = input.shareProfileWithAi;
    if (input.locationMode) body.location_mode = input.locationMode;
    if (input.enabledPersonalities) body.enabled_personalities = input.enabledPersonalities;
    if (input.personalityConfigs) body.personality_configs = input.personalityConfigs;
    if (input.personalityStudio) body.personality_studio = input.personalityStudio;
    if (typeof input.personalityUnlocked === 'boolean') body.personality_unlocked = input.personalityUnlocked;
    if (input.activePersonality) body.active_personality = input.activePersonality;
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      fetchImpl,
    );
    return resp.ok;
  } catch {
    return false;
  }
}

export interface AdminUserRecord extends SyncedProfileRecord {
  accessState: AccountAccessState;
  personalityTag?: string;
  activePersonality?: string | null;
  personalityUnlocked?: boolean;
  personalityStudio?: Record<string, unknown> | null;
}

function mapSupabaseProfileRow(row: Record<string, any>): AdminUserRecord {
  const mod = evaluateEffectiveModerationRow(row);
  return {
    supabaseUid: row.id ? String(row.id) : null,
    firebaseUid: String(row.firebase_uid || ''),
    auraUid: row.aura_uid ? String(row.aura_uid) : null,
    email: row.email ? String(row.email) : null,
    displayName: row.display_name ? String(row.display_name) : null,
    photoURL: row.photo_url ? String(row.photo_url) : null,
    status: mod.status,
    accessState: resolveAccountAccessState({
      authenticated: true,
      moderationStatus: mod.status,
    }),
    banReason: mod.status === 'banned' ? mod.reason : null,
    suspendReason: mod.status === 'suspended' ? mod.reason : null,
    suspendExpiresAt: mod.expiresAt,
    aiUsageCount: Number(row.ai_usage_count || 0),
    toolExecutionCount: Number(row.tool_execution_count || 0),
    age: typeof row.age === 'number' ? row.age : null,
    aboutMe: row.about_me ? String(row.about_me) : null,
    userRole: row.user_role ? String(row.user_role) : null,
    shareProfileWithAi: row.share_profile_with_ai !== false,
    privacyPolicyVersion: row.privacy_policy_version ? String(row.privacy_policy_version) : null,
    privacyConsentAt: row.privacy_consent_at ? String(row.privacy_consent_at) : null,
    locationMode: (row.location_mode as 'none' | 'approximate' | 'precise') || 'none',
    enabledPersonalities: (row.enabled_personalities as Record<string, boolean>) || null,
    personalityConfigs: (row.personality_configs as Record<string, unknown>) || null,
    activePersonality: row.active_personality ? String(row.active_personality) : null,
    personalityUnlocked: row.personality_unlocked === true,
    personalityStudio: (row.personality_studio as Record<string, unknown>) || null,
    personalityTag: (() => {
      const rawActive = String(row.active_personality || 'girlfriend');
      const active: PersonalityType = rawActive === 'jarvis_pro' || rawActive === 'boyfriend' ? rawActive : 'girlfriend';
      const studio = row.personality_studio && typeof row.personality_studio === 'object'
        ? row.personality_studio as PersonalityStudioConfig
        : undefined;
      return getPersonalityTag(active, undefined, studio);
    })(),
    createdAt: row.created_at ? String(row.created_at) : null,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    lastActivityAt: row.last_activity_at ? String(row.last_activity_at) : null,
    source: 'supabase',
  };
}

export async function listSupabaseProfiles(
  opts: { query?: string; status?: string; limit?: number; offset?: number } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ configured: boolean; users: AdminUserRecord[] }> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, users: [] };
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 50));
  const offset = Math.max(0, Number(opts.offset) || 0);
  const filters: string[] = [
    'select=id,firebase_uid,aura_uid,email,display_name,photo_url,status,ban_reason,suspend_reason,suspend_expires_at,ai_usage_count,tool_execution_count,age,about_me,user_role,share_profile_with_ai,privacy_policy_version,privacy_consent_at,location_mode,enabled_personalities,personality_configs,active_personality,personality_unlocked,personality_studio,created_at,last_login_at,last_activity_at',
    'order=updated_at.desc',
    `limit=${limit}`,
    `offset=${offset}`,
  ];
  const st = String(opts.status || '').trim().toLowerCase();
  if (st === 'active' || st === 'suspended' || st === 'banned') {
    filters.push(`status=eq.${encodeURIComponent(st)}`);
  }
  const cleanQ = String(opts.query || '').trim().replace(/[,()*]/g, '');
  if (cleanQ) {
    const pattern = `*${cleanQ}*`;
    filters.push(
      `or=(email.ilike.${encodeURIComponent(pattern)},display_name.ilike.${encodeURIComponent(pattern)},aura_uid.ilike.${encodeURIComponent(pattern)},firebase_uid.ilike.${encodeURIComponent(pattern)})`,
    );
  }
  try {
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?${filters.join('&')}`,
      { method: 'GET' },
      fetchImpl,
    );
    if (!resp.ok) return { configured: true, users: [] };
    const rows = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    return { configured: true, users: rows.map(mapSupabaseProfileRow) };
  } catch {
    return { configured: true, users: [] };
  }
}

export async function getSupabaseUserDetail(
  anyUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{
  configured: boolean;
  user: AdminUserRecord | null;
  messages: Array<Record<string, any>>;
  auditLogs: Array<Record<string, any>>;
}> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, user: null, messages: [], auditLogs: [] };
  try {
    const row = await resolveProfileByAnyUid(cfg, anyUid, fetchImpl);
    if (!row) return { configured: true, user: null, messages: [], auditLogs: [] };
    const user = mapSupabaseProfileRow(row);
    const fbUid = user.firebaseUid || anyUid;
    const [msgResp, auditResp] = await Promise.all([
      supabaseRestFetch(
        cfg,
        `/rest/v1/aura_user_messages?firebase_uid=eq.${encodeURIComponent(fbUid)}&order=created_at.desc&limit=25`,
        { method: 'GET' },
        fetchImpl,
      ).catch(() => null),
      supabaseRestFetch(
        cfg,
        `/rest/v1/admin_audit_logs?target_uid=eq.${encodeURIComponent(String(row.id))}&order=created_at.desc&limit=25`,
        { method: 'GET' },
        fetchImpl,
      ).catch(() => null),
    ]);
    const messages = msgResp && msgResp.ok ? ((await msgResp.json().catch(() => [])) as Array<Record<string, any>>) : [];
    const auditLogs = auditResp && auditResp.ok ? ((await auditResp.json().catch(() => [])) as Array<Record<string, any>>) : [];
    return { configured: true, user, messages, auditLogs };
  } catch {
    return { configured: true, user: null, messages: [], auditLogs: [] };
  }
}

export async function listSupabaseMessages(
  opts: { firebaseUid?: string; limit?: number } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ configured: boolean; messages: Array<Record<string, any>> }> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, messages: [] };
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 50));
  const parts = [`order=created_at.desc`, `limit=${limit}`];
  if (opts.firebaseUid) {
    const resolved = await resolveProfileByAnyUid(cfg, opts.firebaseUid, fetchImpl);
    const fbUid = resolved?.firebase_uid ? String(resolved.firebase_uid) : opts.firebaseUid;
    parts.push(`firebase_uid=eq.${encodeURIComponent(fbUid)}`);
  }
  try {
    const resp = await supabaseRestFetch(cfg, `/rest/v1/aura_user_messages?${parts.join('&')}`, { method: 'GET' }, fetchImpl);
    if (!resp.ok) return { configured: true, messages: [] };
    const messages = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    return { configured: true, messages };
  } catch {
    return { configured: true, messages: [] };
  }
}

export async function listSupabaseAnnouncements(
  opts: { activeOnly?: boolean; limit?: number } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ configured: boolean; announcements: Array<Record<string, any>> }> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, announcements: [] };
  const limit = Math.max(1, Math.min(100, Number(opts.limit) || 50));
  const parts = [`order=created_at.desc`, `limit=${limit}`];
  if (opts.activeOnly) parts.push('active=eq.true');
  try {
    const resp = await supabaseRestFetch(cfg, `/rest/v1/aura_announcements?${parts.join('&')}`, { method: 'GET' }, fetchImpl);
    if (!resp.ok) return { configured: true, announcements: [] };
    const announcements = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    return { configured: true, announcements };
  } catch {
    return { configured: true, announcements: [] };
  }
}

export async function listSupabaseAdminAuditLogs(
  opts: { limit?: number } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ configured: boolean; logs: Array<Record<string, any>> }> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return { configured: false, logs: [] };
  const limit = Math.max(1, Math.min(200, Number(opts.limit) || 100));
  try {
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/admin_audit_logs?order=created_at.desc&limit=${limit}`,
      { method: 'GET' },
      fetchImpl,
    );
    if (!resp.ok) return { configured: true, logs: [] };
    const logs = (await resp.json().catch(() => [])) as Array<Record<string, any>>;
    return { configured: true, logs };
  } catch {
    return { configured: true, logs: [] };
  }
}
