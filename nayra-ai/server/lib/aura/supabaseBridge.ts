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
  status: 'active' | 'suspended' | 'banned';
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

export interface ServerModerationDecision {
  blocked: boolean;
  status: 'active' | 'suspended' | 'banned';
  reason: string | null;
  expiresAt: string | null;
  autoRestored?: boolean;
}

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
  if (!row) {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
  const rawStatus = String(row.status || 'active').toLowerCase();
  if (rawStatus === 'banned') {
    return {
      blocked: true,
      status: 'banned',
      reason: String(row.ban_reason || 'Account permanently banned by Super Admin.'),
      expiresAt: null,
    };
  }
  if (rawStatus === 'suspended') {
    const expStr = row.suspend_expires_at ? String(row.suspend_expires_at) : null;
    const expMs = expStr ? Date.parse(expStr) : NaN;
    if (expStr && Number.isFinite(expMs) && expMs <= nowMs) {
      return {
        blocked: false,
        status: 'active',
        reason: null,
        expiresAt: null,
        autoRestored: true,
      };
    }
    return {
      blocked: true,
      status: 'suspended',
      reason: String(row.suspend_reason || 'Account temporarily suspended by Super Admin.'),
      expiresAt: expStr,
    };
  }
  return { blocked: false, status: 'active', reason: null, expiresAt: null };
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

export async function syncFirebaseActorToSupabase(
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

export async function checkSupabaseModeration(
  firebaseUid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ServerModerationDecision> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !firebaseUid || firebaseUid === 'local-preview') {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
  try {
    const profile = await findProfileByFirebaseUid(cfg, firebaseUid, fetchImpl);
    if (!profile) {
      return { blocked: false, status: 'active', reason: null, expiresAt: null };
    }
    const decision = evaluateEffectiveModerationRow(profile);
    if (decision.autoRestored) {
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
      ).catch(() => {});
    }
    return decision;
  } catch {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
}

export async function persistSupabaseModeration(
  firebaseUid: string,
  input: {
    status: 'active' | 'banned' | 'suspended';
    reason?: string | null;
    expiresAt?: string | null;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg || !firebaseUid) return false;
  try {
    const profile = await findProfileByFirebaseUid(cfg, firebaseUid, fetchImpl);
    if (!profile) return false;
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
    } else {
      body.ban_reason = null;
      body.suspend_reason = null;
      body.suspend_expires_at = null;
    }
    const resp = await supabaseRestFetch(
      cfg,
      `/rest/v1/profiles?id=eq.${encodeURIComponent(String(profile.id))}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      fetchImpl,
    );
    await supabaseRestFetch(
      cfg,
      '/rest/v1/admin_audit_logs',
      {
        method: 'POST',
        body: JSON.stringify({
          actor_role: 'super_admin',
          action: `moderate_${input.status}`,
          target_uid: profile.id,
          target_resource: `profiles:${firebaseUid}`,
          metadata: { status: input.status, reason: input.reason || null, expiresAt: input.expiresAt || null },
        }),
      },
      fetchImpl,
    ).catch(() => {});
    return resp.ok;
  } catch {
    return false;
  }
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
  },
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, any> | null> {
  const cfg = getSupabaseBridgeConfig();
  if (!cfg) return null;
  try {
    const profile = await findProfileByFirebaseUid(cfg, input.firebaseUid, fetchImpl);
    const resp = await supabaseRestFetch(
      cfg,
      '/rest/v1/aura_user_messages',
      {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          supabase_uid: profile ? String(profile.id) : null,
          firebase_uid: input.firebaseUid,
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
