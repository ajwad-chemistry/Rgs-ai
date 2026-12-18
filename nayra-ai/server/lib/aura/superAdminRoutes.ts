import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { AURA_CONFIG } from './config';
import { AURA_TOOL_CATALOG } from './tools';
import { DROIDPOD_TOOL_COUNT } from './droidpod';
import { auraAudit } from './audit';
import {
  redactSecrets,
  resolveAccountAccessState,
  resolveAuraRole,
} from './security';
import { resolveActorFromRequest, type VerifiedActor } from '../authAndBridge';
import {
  checkSupabaseModeration,
  evaluateEffectiveModerationRow,
  generateTrustedAuraUid,
  getSupabaseUserDetail,
  listSupabaseAdminAuditLogs,
  listSupabaseAnnouncements,
  listSupabaseMessages,
  listSupabaseProfiles,
  persistSupabaseAnnouncement,
  persistSupabaseMessage,
  persistSupabaseModeration,
  syncFirebaseActorToSupabase,
  type ServerModerationDecision,
} from './supabaseBridge';

export const SUPER_ADMIN_FIREBASE_PROJECT_ID = 'imagined-vertex-m9brs';
export const SUPER_ADMIN_FIRESTORE_DATABASE_ID =
  'ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

function getAdminToken(): string {
  return (process.env.AURA_BACKEND_ADMIN_TOKEN || '').trim();
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function requireBackendAdminBearer(req: Request, res: Response): boolean {
  const configured = getAdminToken();
  if (!configured) {
    res.status(503).json({ error: 'AURA_BACKEND_ADMIN_TOKEN is not configured on this server.' });
    return false;
  }
  const authHeader = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const presented = match ? match[1].trim() : '';
  if (!presented || !timingSafeEquals(presented, configured)) {
    res.status(401).json({ error: 'Invalid or missing Super Admin Bearer token.' });
    return false;
  }
  return true;
}

export async function requireBackendAdminAuth(
  req: Request,
  res: Response,
): Promise<{ actor: string; role: 'owner' } | null> {
  const configuredToken = getAdminToken();
  const hasOwnerAllowlist = Boolean((process.env.AURA_OWNER_UIDS || '').trim());
  const authHeader = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  const presented = match ? match[1].trim() : '';

  if (configuredToken && presented && timingSafeEquals(presented, configuredToken)) {
    return { actor: 'super-admin-token', role: 'owner' };
  }

  if (presented) {
    try {
      const verified = await resolveActorFromRequest(
        { headers: { authorization: `Bearer ${presented}` } },
        SUPER_ADMIN_FIREBASE_PROJECT_ID,
      );
      if (verified && verified.authMode !== 'local_preview') {
        const decision = resolveAuraRole({
          uid: verified.uid,
          email: verified.email,
          authMode: verified.authMode,
        });
        if (decision.role === 'owner') {
          return { actor: verified.uid, role: 'owner' };
        }
        auraAudit.record({
          actor: verified.uid,
          action: 'admin.auth',
          source: 'admin',
          outcome: 'denied',
          detail: 'Authenticated user is not an authorized Super Admin owner.',
        });
        res.status(403).json({ error: 'Super Admin owner authorization required.' });
        return null;
      }
    } catch {
      // Fall through to 401/503 below
    }
  }

  if (!configuredToken && !hasOwnerAllowlist) {
    res.status(503).json({ error: 'AURA_BACKEND_ADMIN_TOKEN is not configured on this server.' });
    return null;
  }

  auraAudit.record({
    actor: 'anonymous',
    action: 'admin.auth',
    source: 'admin',
    outcome: 'denied',
    detail: 'Missing or invalid Super Admin Bearer token.',
  });
  res.status(401).json({ error: 'Invalid or missing Super Admin Bearer token.' });
  return null;
}

function loadServiceAccount(): ServiceAccountCreds | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return {
      client_email: parsed.client_email,
      private_key: parsed.private_key,
      project_id: parsed.project_id || SUPER_ADMIN_FIREBASE_PROJECT_ID,
    };
  } catch {
    return null;
  }
}

async function getGoogleAccessToken(creds: ServiceAccountCreds): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claim = Buffer.from(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  ).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const sig = signer.sign(creds.private_key, 'base64url');
  const jwt = `${header}.${claim}.${sig}`;

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(jwt)}`,
  });
  const data = (await resp.json()) as { access_token?: string; error?: string };
  if (!resp.ok || !data.access_token) {
    throw new Error(data.error || `OAuth token error ${resp.status}`);
  }
  return data.access_token;
}

function firestoreDocPath(collectionPath: string): string {
  return `projects/${SUPER_ADMIN_FIREBASE_PROJECT_ID}/databases/${SUPER_ADMIN_FIRESTORE_DATABASE_ID}/documents/${collectionPath}`;
}

export async function checkFirestoreModeration(
  uid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ServerModerationDecision> {
  if (!uid || uid === 'local-preview') {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
  const creds = loadServiceAccount();
  if (!creds) {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
  try {
    const token = await getGoogleAccessToken(creds);
    const url = `https://firestore.googleapis.com/v1/${firestoreDocPath(`users/${uid}`)}`;
    const resp = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6_000),
    });
    if (!resp.ok) {
      return { blocked: false, status: 'active', reason: null, expiresAt: null };
    }
    const docData = (await resp.json()) as {
      fields?: Record<string, { stringValue?: string; timestampValue?: string; nullValue?: unknown }>;
    };
    const fields = docData.fields || {};
    const decision = evaluateEffectiveModerationRow({
      status: fields.status?.stringValue || 'active',
      ban_reason: fields.banReason?.stringValue || null,
      suspend_reason: fields.suspendReason?.stringValue || null,
      suspend_expires_at: fields.suspendExpiresAt?.timestampValue || null,
    });
    if (decision.autoRestored) {
      await fetchImpl(
        `https://firestore.googleapis.com/v1/${firestoreDocPath(`users/${uid}`)}?updateMask.fieldPaths=status&updateMask.fieldPaths=suspendReason&updateMask.fieldPaths=suspendExpiresAt`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            fields: {
              status: { stringValue: 'active' },
              suspendReason: { nullValue: null },
              suspendExpiresAt: { nullValue: null },
            },
          }),
        },
      ).catch(() => {});
    }
    return decision;
  } catch {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
}

export async function checkCombinedServerModeration(uid: string): Promise<ServerModerationDecision> {
  if (!uid || uid === 'local-preview') {
    return { blocked: false, status: 'active', reason: null, expiresAt: null };
  }
  const [fbDecision, sbDecision] = await Promise.all([
    checkFirestoreModeration(uid),
    checkSupabaseModeration(uid),
  ]);
  if (fbDecision.status === 'banned') return fbDecision;
  if (sbDecision.status === 'banned') return sbDecision;
  if (fbDecision.blocked) return fbDecision;
  if (sbDecision.blocked) return sbDecision;
  return { blocked: false, status: 'active', reason: null, expiresAt: null };
}

export async function incrementUserUsageCounter(
  uid: string,
  field: 'aiUsageCount' | 'toolExecutionCount',
  delta: number = 1,
): Promise<{ committed: boolean; reason?: string }> {
  if (!uid || !Number.isInteger(delta) || delta <= 0) {
    return { committed: false, reason: 'invalid_args' };
  }
  const creds = loadServiceAccount();
  if (!creds) {
    return { committed: false, reason: 'no_service_account' };
  }
  try {
    const token = await getGoogleAccessToken(creds);
    const endpoint = `https://firestore.googleapis.com/v1/projects/${SUPER_ADMIN_FIREBASE_PROJECT_ID}/databases/${SUPER_ADMIN_FIRESTORE_DATABASE_ID}/documents:commit`;
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        writes: [
          {
            transform: {
              document: firestoreDocPath(`users/${uid}`),
              fieldTransforms: [
                { fieldPath: field, increment: { integerValue: String(delta) } },
                { fieldPath: 'lastActivityAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          },
        ],
      }),
    });
    if (!resp.ok) {
      return { committed: false, reason: `http_${resp.status}` };
    }
    return { committed: true };
  } catch (err) {
    return { committed: false, reason: err instanceof Error ? err.message : 'commit_error' };
  }
}

export function registerSuperAdminRoutes(
  app: Express,
  ctx?: { store?: Record<string, any>; saveStore?: () => void },
): void {
  app.get('/admin/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      app: AURA_CONFIG.brand.name,
      firebaseProjectId: SUPER_ADMIN_FIREBASE_PROJECT_ID,
      firestoreDatabaseId: SUPER_ADMIN_FIRESTORE_DATABASE_ID,
      freeProductPolicy: AURA_CONFIG.subscription.policy === 'free',
      enforcePayment: AURA_CONFIG.subscription.enforcePayment,
      accountAccessStates: [
        'AUTHENTICATED',
        'UNAUTHENTICATED',
        'SUSPENDED',
        'BANNED',
        'SECURITY_RESTRICTED',
      ],
    });
  });

  app.get('/admin/users', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const limit = Number(req.query.limit || 50);
    const offset = Number(req.query.offset || 0);
    const result = await listSupabaseProfiles({ query: q, status, limit, offset });
    auraAudit.record({
      actor: admin.actor,
      action: 'admin.users.list',
      source: 'admin',
      outcome: 'ok',
      detail: `q=${q || '*'} status=${status || 'all'} count=${result.users.length}`,
    });
    res.json({
      ok: true,
      configured: result.configured,
      total: result.users.length,
      users: result.users,
      freeProductPolicy: true,
    });
  });

  app.get('/admin/users/:uid', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const uid = String(req.params.uid || '').trim();
    if (!uid) {
      res.status(400).json({ error: 'Valid user UID or AURA UID is required.' });
      return;
    }
    const detail = await getSupabaseUserDetail(uid);
    if (detail.configured && !detail.user) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }
    auraAudit.record({
      actor: admin.actor,
      action: 'admin.users.view',
      source: 'admin',
      outcome: 'ok',
      detail: uid,
    });
    res.json({
      ok: true,
      configured: detail.configured,
      user: detail.user,
      messages: detail.messages,
      auditLogs: detail.auditLogs,
      freeProductPolicy: true,
    });
  });

  app.post('/admin/users/:uid/moderate', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const rawUid = String(req.params.uid || '').trim();
    const body = (req.body || {}) as Record<string, unknown>;
    const action = String(body.action || '').trim().toUpperCase();
    const reason = String(body.reason || '').trim().slice(0, 400);
    const expiresAtRaw = body.expiresAt ? String(body.expiresAt).trim() : null;

    if (!rawUid || !['BAN', 'UNBAN', 'SUSPEND', 'UNSUSPEND'].includes(action)) {
      res.status(400).json({ error: 'Valid uid and action (BAN|UNBAN|SUSPEND|UNSUSPEND) required.' });
      return;
    }
    if ((action === 'BAN' || action === 'SUSPEND') && reason.length < 3) {
      res.status(400).json({ error: `A clear reason (at least 3 characters) is required for ${action}.` });
      return;
    }
    let expiresAt: string | null = null;
    if (expiresAtRaw) {
      const parsedMs = Date.parse(expiresAtRaw);
      if (!Number.isFinite(parsedMs)) {
        res.status(400).json({ error: 'expiresAt must be a valid ISO-8601 date/time.' });
        return;
      }
      expiresAt = new Date(parsedMs).toISOString();
    }

    // Resolve AURA-XXXX-XXXX or Supabase UUID -> Firebase UID when available
    let firebaseUid = rawUid;
    if (/^AURA-[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(rawUid) || /^[0-9a-f-]{36}$/i.test(rawUid)) {
      const resolved = await getSupabaseUserDetail(rawUid);
      if (resolved.user?.firebaseUid) {
        firebaseUid = resolved.user.firebaseUid;
      }
    }

    const nextStatus =
      action === 'BAN' ? 'banned' : action === 'SUSPEND' ? 'suspended' : 'active';

    const creds = loadServiceAccount();
    let mode: 'firestore' | 'audit-only' = 'audit-only';
    if (creds) {
      try {
        const token = await getGoogleAccessToken(creds);
        const fields: Record<string, unknown> = {
          status: { stringValue: nextStatus },
        };
        if (action === 'BAN') {
          fields.banReason = { stringValue: reason };
          fields.suspendReason = { nullValue: null };
          fields.suspendExpiresAt = { nullValue: null };
        } else if (action === 'SUSPEND') {
          fields.suspendReason = { stringValue: reason };
          fields.suspendExpiresAt = expiresAt
            ? { timestampValue: expiresAt }
            : { nullValue: null };
        } else {
          fields.banReason = { nullValue: null };
          fields.suspendReason = { nullValue: null };
          fields.suspendExpiresAt = { nullValue: null };
        }
        const maskParams = Object.keys(fields)
          .map((f) => `updateMask.fieldPaths=${encodeURIComponent(f)}`)
          .concat('updateMask.fieldPaths=updatedAt')
          .join('&');
        const url = `https://firestore.googleapis.com/v1/${firestoreDocPath(`users/${firebaseUid}`)}?${maskParams}`;
        const r = await fetch(url, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ fields }),
        });
        if (r.ok) mode = 'firestore';
      } catch {
        // fall through to audit-only response
      }
    }

    const supabasePersisted = await persistSupabaseModeration(rawUid, {
      status: nextStatus,
      reason: reason || null,
      expiresAt,
      actorUid: admin.actor,
      actorRole: admin.role,
    });

    auraAudit.record({
      actor: admin.actor,
      action: `admin.moderate.${action.toLowerCase()}`,
      source: 'admin',
      outcome: 'ok',
      detail: redactSecrets(`${firebaseUid} -> ${nextStatus} (${reason || 'restored'})`),
    });

    res.json({
      ok: true,
      uid: firebaseUid,
      action,
      status: nextStatus,
      accessState: resolveAccountAccessState({ authenticated: true, moderationStatus: nextStatus }),
      reason: reason || null,
      expiresAt,
      mode,
      supabasePersisted,
    });
  });

  app.get('/admin/messages', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const uid = typeof req.query.uid === 'string' ? req.query.uid.trim() : undefined;
    const limit = Number(req.query.limit || 50);
    const result = await listSupabaseMessages({ firebaseUid: uid, limit });
    res.json({
      ok: true,
      configured: result.configured,
      messages: result.messages,
    });
  });

  app.post('/admin/messages', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const targetUid = String(body.targetUid || '').trim();
    const title = String(body.title || '').trim().slice(0, 120);
    const msgBody = String(body.body || '').trim().slice(0, 2000);
    const severityRaw = String(body.severity || 'info').toLowerCase();
    const severity: 'info' | 'warning' | 'critical' =
      severityRaw === 'warning' || severityRaw === 'critical' ? severityRaw : 'info';

    if (!targetUid || !title || !msgBody) {
      res.status(400).json({ error: 'targetUid, title, and body are required.' });
      return;
    }

    const sbRow = await persistSupabaseMessage({
      firebaseUid: targetUid,
      title,
      body: msgBody,
      severity,
      actorRole: admin.role,
    });
    const id = sbRow?.id ? String(sbRow.id) : `msg_${Date.now().toString(36)}`;
    auraAudit.record({
      actor: admin.actor,
      action: 'admin.message.send',
      source: 'admin',
      outcome: 'ok',
      detail: `to ${targetUid}: ${title}`,
    });

    res.status(201).json({
      ok: true,
      id,
      targetUid,
      title,
      body: msgBody,
      severity,
      deliveryStatus: 'sent',
      supabasePersisted: Boolean(sbRow),
    });
  });

  app.get('/admin/announcements', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const activeOnly = req.query.activeOnly === 'true';
    const limit = Number(req.query.limit || 50);
    const result = await listSupabaseAnnouncements({ activeOnly, limit });
    res.json({
      ok: true,
      configured: result.configured,
      announcements: result.announcements,
    });
  });

  app.post('/admin/announcements', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const title = String(body.title || '').trim().slice(0, 120);
    const annBody = String(body.body || '').trim().slice(0, 2000);
    const severityRaw = String(body.severity || 'info').toLowerCase();
    const severity: 'info' | 'warning' | 'critical' =
      severityRaw === 'warning' || severityRaw === 'critical' ? severityRaw : 'info';

    if (!title || !annBody) {
      res.status(400).json({ error: 'title and body are required.' });
      return;
    }

    const sbRow = await persistSupabaseAnnouncement({
      title,
      body: annBody,
      severity,
      active: true,
      actorRole: admin.role,
    });
    const id = sbRow?.id ? String(sbRow.id) : `ann_${Date.now().toString(36)}`;
    auraAudit.record({
      actor: admin.actor,
      action: 'admin.announcement.publish',
      source: 'admin',
      outcome: 'ok',
      detail: title,
    });

    res.status(201).json({
      ok: true,
      id,
      title,
      body: annBody,
      severity,
      active: true,
      supabasePersisted: Boolean(sbRow),
    });
  });

  app.get('/admin/audit', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const limit = Math.max(1, Math.min(200, Number(req.query.limit || 100)));
    const sbLogs = await listSupabaseAdminAuditLogs({ limit });
    const memoryLogs = auraAudit.list({ limit }).map((entry) => ({
      ...entry,
      detail: redactSecrets(entry.detail ?? ''),
    }));
    res.json({
      ok: true,
      configured: sbLogs.configured,
      supabaseAuditLogs: sbLogs.logs,
      runtimeAuditLogs: memoryLogs,
    });
  });

  app.post('/api/account/sync', async (req: Request, res: Response) => {
    const actor = (res.locals.actor || null) as VerifiedActor | null;
    if (!actor || !actor.uid || actor.authMode === 'local_preview') {
      res.json({
        synced: false,
        uidProvisioningStatus: 'unauthenticated',
        accessState: resolveAccountAccessState({ authenticated: false }),
        auraUid: null,
        freeProductPolicy: true,
        profile: {
          firebaseUid: actor?.uid || 'local-preview',
          auraUid: null,
          status: 'active',
          source: 'local',
        },
      });
      return;
    }
    const body = (req.body || {}) as { displayName?: string; photoURL?: string; touchLogin?: boolean };
    const [syncedProfile, moderation] = await Promise.all([
      syncFirebaseActorToSupabase(actor, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        photoURL: typeof body.photoURL === 'string' ? body.photoURL : undefined,
        touchLogin: Boolean(body.touchLogin),
      }),
      checkCombinedServerModeration(actor.uid),
    ]);
    // Trusted backend immutable AURA UID provisioning: strictly scoped per Firebase UID.
    // Never trust client-supplied auraUid and never share fallback UIDs across different users.
    const uidMap =
      ctx?.store && typeof ctx.store === 'object'
        ? (ctx.store.auraUidsByFirebaseUid ??= {} as Record<string, string>)
        : null;
    const existingForActor =
      uidMap && typeof uidMap[actor.uid] === 'string' && /^AURA-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(uidMap[actor.uid])
        ? uidMap[actor.uid]
        : null;
    const issuedAuraUid = syncedProfile.auraUid || existingForActor || generateTrustedAuraUid();
    if (uidMap && uidMap[actor.uid] !== issuedAuraUid) {
      uidMap[actor.uid] = issuedAuraUid;
      ctx?.saveStore?.();
    }
    if (ctx?.store?.profile && !ctx.store.profile.auraUid) {
      ctx.store.profile.auraUid = issuedAuraUid;
      ctx.saveStore?.();
    }
    res.json({
      synced: true,
      uidProvisioningStatus: 'verified',
      accessState: resolveAccountAccessState({
        authenticated: true,
        moderationStatus: moderation.status,
      }),
      auraUid: issuedAuraUid,
      freeProductPolicy: true,
      profile: {
        ...syncedProfile,
        auraUid: issuedAuraUid,
      },
      moderation,
    });
  });

  app.get('/admin/ai/metrics', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    const usage = ctx?.store?.usage || { requests: 0, estimatedTokens: 0 };
    res.json({
      firebaseProjectId: SUPER_ADMIN_FIREBASE_PROJECT_ID,
      firestoreDatabaseId: SUPER_ADMIN_FIRESTORE_DATABASE_ID,
      usage,
      freeProductPolicy: true,
    });
  });

  app.get('/admin/tools', async (req: Request, res: Response) => {
    const admin = await requireBackendAdminAuth(req, res);
    if (!admin) return;
    res.json({
      total: AURA_TOOL_CATALOG.total,
      droidPodDisabledContractCount: DROIDPOD_TOOL_COUNT,
      tools: AURA_TOOL_CATALOG.tools,
    });
  });
}
