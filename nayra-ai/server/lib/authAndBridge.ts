import crypto from 'crypto';
import type { IncomingMessage } from 'http';
import type http from 'http';
import {
  GoogleGenAI,
  InteractionStatus,
  Modality,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import { getUnifiedToolDeclarations, REMOVED_SOCIAL_ACTIONS, isRemovedSocialOrCallLink } from './toolsAndWeb';

export interface VerifiedActor {
  uid: string;
  email?: string;
  authMode: 'firebase' | 'supabase' | 'device_token' | 'local_preview';
  deviceId?: string;
  deviceName?: string;
}

export interface PairedDeviceRecord {
  id: string;
  deviceName: string;
  platform: 'android' | 'web';
  capabilities: string[];
  createdAt: number;
  lastSeenAt: number;
  online: boolean;
}

export interface SyncMutation {
  collection:
    | 'profile'
    | 'memories'
    | 'tasks'
    | 'macros'
    | 'missions'
    | 'journal'
    | 'leads'
    | 'relay'
    | 'chatHistory'
    | 'devices'
    | 'providers';
  op: 'upsert' | 'delete';
  id: string;
  data?: Record<string, unknown>;
}

export function deriveBridgeSigningSecret(env: NodeJS.ProcessEnv = process.env): Buffer {
  const configured = String(env.BRIDGE_TOKEN_SECRET || env.PROVIDER_VAULT_SECRET || '').trim();
  if (configured) {
    if (env.NODE_ENV === 'production' && Buffer.byteLength(configured) < 32) {
      throw new Error('Production device pairing requires BRIDGE_TOKEN_SECRET (or legacy PROVIDER_VAULT_SECRET) with at least 32 bytes.');
    }
    return crypto.createHash('sha256').update(configured).digest();
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('Production device pairing requires a stable BRIDGE_TOKEN_SECRET.');
  }
  return crypto.randomBytes(32);
}

const BRIDGE_SECRET = deriveBridgeSigningSecret();
const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
const LEGACY_DEVICE_TOKEN_TTL_MS = DEVICE_TOKEN_TTL_MS;
const WEBSOCKET_TICKET_TTL_MS = 30_000;

// Cache Google SecureToken x509 public certs for Firebase JWT RS256 verification
let certCache: { certs: Record<string, string>; expiresAt: number } = {
  certs: {},
  expiresAt: 0,
};

function decodeBase64Url(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function fetchGoogleCerts(fetchImpl: typeof fetch = fetch): Promise<Record<string, string>> {
  if (Date.now() < certCache.expiresAt && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }
  const resp = await fetchImpl(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(8_000) },
  );
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase verification certs (HTTP ${resp.status})`);
  }
  const cacheHeader = resp.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheHeader);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  certCache = { certs, expiresAt: Date.now() + maxAgeSec * 1000 };
  return certs;
}

export async function verifyFirebaseIdToken(
  token: string,
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ uid: string; email?: string } | null> {
  const clean = token.trim();
  const parts = clean.split('.');
  if (parts.length !== 3 || !projectId) return null;

  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.sub !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub)) return null;
    if (payload.email_verified !== true) return null;

    const certs = await fetchGoogleCerts(fetchImpl);
    const pem = certs[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const signature = decodeBase64Url(parts[2]);
    const valid = verifier.verify(pem, signature);
    if (!valid) return null;

    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}


async function verifySupabaseAccessToken(token: string, fetchImpl: typeof fetch = fetch): Promise<{ uid: string; email?: string } | null> {
  const base = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const apiKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!base || !apiKey) return null;
  try {
    const response = await fetchImpl(`${base}/auth/v1/user`, {
      headers: { apikey: apiKey, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) return null;
    const user = await response.json() as { id?: string; email?: string; email_confirmed_at?: string | null; confirmed_at?: string | null };
    if (!user.id || !(user.email_confirmed_at || user.confirmed_at)) return null;
    return { uid: user.id, email: user.email };
  } catch { return null; }
}

export interface DeviceTokenPayload {
  uid: string;
  deviceId: string;
  deviceName: string;
  platform: 'android' | 'web';
  issuedAt: number;
  /** Existing signed tokens without expiresAt are accepted only for one legacy TTL from issuedAt. */
  expiresAt?: number;
  tokenId?: string;
}

export function signDeviceToken(payload: DeviceTokenPayload, secret: Buffer = BRIDGE_SECRET): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `nayra_dev_${encoded}.${sig}`;
}

export function verifyDeviceToken(
  token: string,
  secret: Buffer = BRIDGE_SECRET,
  now = Date.now(),
): DeviceTokenPayload | null {
  const clean = token.trim();
  if (clean.length > 4096 || !clean.startsWith('nayra_dev_')) return null;
  const raw = clean.slice('nayra_dev_'.length);
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const encoded = raw.slice(0, dot);
  const providedSig = raw.slice(dot + 1);
  if (!encoded || !providedSig) return null;

  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as DeviceTokenPayload;
    if (
      typeof parsed?.uid !== 'string' || !parsed.uid.trim() || parsed.uid.length > 128 ||
      typeof parsed?.deviceId !== 'string' || !parsed.deviceId.trim() || parsed.deviceId.length > 128 ||
      typeof parsed?.deviceName !== 'string' || !parsed.deviceName.trim() || parsed.deviceName.length > 64 ||
      (parsed.platform !== 'android' && parsed.platform !== 'web') ||
      !Number.isFinite(parsed.issuedAt) || parsed.issuedAt < 0 ||
      (parsed.expiresAt !== undefined && !Number.isFinite(parsed.expiresAt)) ||
      (parsed.tokenId !== undefined && (typeof parsed.tokenId !== 'string' || parsed.tokenId.length > 128))
    ) return null;
    if (parsed.issuedAt > now + 5 * 60_000 || parsed.issuedAt < now - LEGACY_DEVICE_TOKEN_TTL_MS) return null;
    const expiresAt = parsed.expiresAt === undefined
      ? parsed.issuedAt + LEGACY_DEVICE_TOKEN_TTL_MS
      : Number(parsed.expiresAt);
    if (expiresAt <= now || expiresAt <= parsed.issuedAt || expiresAt > parsed.issuedAt + DEVICE_TOKEN_TTL_MS) return null;
    return { ...parsed, expiresAt };
  } catch {
    return null;
  }
}

export type WebSocketPurpose = 'bridge' | 'live';

interface StoredWebSocketTicket {
  actor: VerifiedActor;
  purpose: WebSocketPurpose;
  expiresAt: number;
}

/** Process-local, short-lived, single-use credentials exchanged over HTTPS. */
export class WebSocketTicketStore {
  private readonly tickets = new Map<string, StoredWebSocketTicket>();

  private key(ticket: string): string {
    return crypto.createHash('sha256').update(ticket).digest('hex');
  }

  private prune(now: number): void {
    for (const [key, entry] of this.tickets) {
      if (entry.expiresAt <= now) this.tickets.delete(key);
    }
    while (this.tickets.size > 10_000) {
      const oldest = this.tickets.keys().next().value;
      if (oldest === undefined) break;
      this.tickets.delete(oldest);
    }
  }

  issue(actor: VerifiedActor, purpose: WebSocketPurpose, now = Date.now()): { ticket: string; expiresAt: number } {
    this.prune(now);
    const ticket = crypto.randomBytes(32).toString('base64url');
    const expiresAt = now + WEBSOCKET_TICKET_TTL_MS;
    this.tickets.set(this.key(ticket), { actor: { ...actor }, purpose, expiresAt });
    this.prune(now);
    return { ticket, expiresAt };
  }

  consume(ticket: string, purpose: WebSocketPurpose, now = Date.now()): VerifiedActor | null {
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(ticket)) return null;
    const key = this.key(ticket);
    const entry = this.tickets.get(key);
    this.tickets.delete(key);
    if (!entry || entry.expiresAt <= now || entry.purpose !== purpose) return null;
    return { ...entry.actor };
  }
}

export const webSocketTicketStore = new WebSocketTicketStore();

export interface ResolveActorOptions {
  /** The server supplies a revocation-aware verifier for its persisted devices. */
  deviceTokenVerifier?: (token: string) => DeviceTokenPayload | null;
  /** Rechecks device persistence after a single-use ticket is consumed. */
  deviceActorVerifier?: (actor: VerifiedActor) => boolean;
}

export async function resolveActorFromRequest(
  req: { headers?: Record<string, string | string[] | undefined>; url?: string },
  projectId: string,
  options: ResolveActorOptions = {},
): Promise<VerifiedActor> {
  const protocolHeader = req.headers?.['sec-websocket-protocol'];
  const rawProtocols = Array.isArray(protocolHeader) ? protocolHeader.join(',') : protocolHeader || '';
  const ticketProtocol = rawProtocols.split(',').map((value) => value.trim()).find((value) => value.startsWith('aura-ticket.'));
  if (ticketProtocol) {
    let purpose: WebSocketPurpose = 'bridge';
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws/live') purpose = 'live';
    } catch {
      throw new Error('Invalid WebSocket authentication request.');
    }
    const actor = webSocketTicketStore.consume(ticketProtocol.slice('aura-ticket.'.length), purpose);
    if (actor) {
      if (actor.authMode === 'device_token' && options.deviceActorVerifier && !options.deviceActorVerifier(actor)) {
        throw new Error('Paired device is no longer authorized.');
      }
      return actor;
    }
    throw new Error('Invalid or expired WebSocket ticket.');
  }

  const authHeader = req.headers?.authorization;
  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader || '';
  const bearer = rawAuth.replace(/^Bearer\s+/i, '').trim();

  if (bearer) {
    const verifyDevice = options.deviceTokenVerifier || verifyDeviceToken;
    const devPayload = verifyDevice(bearer);
    if (devPayload) {
      return {
        uid: devPayload.uid,
        authMode: 'device_token',
        deviceId: devPayload.deviceId,
        deviceName: devPayload.deviceName,
      };
    }

    const supabase = await verifySupabaseAccessToken(bearer);
    if (supabase) return { uid: supabase.uid, email: supabase.email, authMode: 'supabase' as VerifiedActor['authMode'] };

    const fb = await verifyFirebaseIdToken(bearer, projectId);
    if (fb) {
      return { uid: fb.uid, email: fb.email, authMode: 'firebase' };
    }
    throw new Error('Invalid or expired authentication token.');
  }

  if (process.env.NODE_ENV === 'production') throw new Error('Authentication is required.');
  return { uid: 'local-preview', authMode: 'local_preview' };
}

interface ActivePairingCode {
  code: string;
  uid: string;
  expiresAt: number;
}

interface PairingRateBucket {
  attempts: number;
  resetAt: number;
}

export class PairingRateLimitError extends Error {
  constructor() {
    super('Pairing rate limit reached. Wait before trying again.');
    this.name = 'PairingRateLimitError';
  }
}

const PAIRING_CREATE_WINDOW_MS = 10 * 60_000;
const PAIRING_REDEEM_WINDOW_MS = 5 * 60_000;

export class PairingManager {
  private codes = new Map<string, ActivePairingCode>();
  private rateLimits = new Map<string, PairingRateBucket>();
  private ttlMs: number;
  private secret: Buffer;
  private isDevicePersisted?: (uid: string, deviceId: string) => boolean;

  constructor(
    ttlMs = 5 * 60_000,
    secret: Buffer = BRIDGE_SECRET,
    isDevicePersisted?: (uid: string, deviceId: string) => boolean,
  ) {
    this.ttlMs = ttlMs;
    this.secret = secret;
    this.isDevicePersisted = isDevicePersisted;
  }

  private pruneExpired(now = Date.now()) {
    for (const [code, item] of this.codes.entries()) {
      if (item.expiresAt <= now) this.codes.delete(code);
    }
    for (const [key, bucket] of this.rateLimits.entries()) {
      if (bucket.resetAt <= now) this.rateLimits.delete(key);
    }
    while (this.rateLimits.size > 10_000) {
      const oldest = this.rateLimits.keys().next().value;
      if (oldest === undefined) break;
      this.rateLimits.delete(oldest);
    }
  }

  private allowAttempt(key: string, limit: number, windowMs: number, now: number): boolean {
    this.pruneExpired(now);
    const current = this.rateLimits.get(key);
    if (!current || current.resetAt <= now) {
      this.rateLimits.set(key, { attempts: 1, resetAt: now + windowMs });
      return true;
    }
    if (current.attempts >= limit) return false;
    current.attempts++;
    return true;
  }

  createCode(uid: string, rateKey = 'unknown', now = Date.now()): { code: string; expiresAt: number } {
    const safeUid = String(uid || '').trim();
    if (!safeUid || safeUid.length > 128) throw new Error('A valid account is required to create a pairing code.');
    const safeRateKey = String(rateKey || 'unknown').slice(0, 128);
    if (
      !this.allowAttempt(`create:uid:${safeUid}`, 5, PAIRING_CREATE_WINDOW_MS, now) ||
      !this.allowAttempt(`create:source:${safeRateKey}`, 20, PAIRING_CREATE_WINDOW_MS, now)
    ) throw new PairingRateLimitError();

    this.pruneExpired(now);
    let countForUid = 0;
    for (const item of this.codes.values()) {
      if (item.uid === safeUid) countForUid++;
    }
    if (countForUid >= 5) {
      for (const [k, item] of this.codes.entries()) {
        if (item.uid === safeUid) {
          this.codes.delete(k);
          break;
        }
      }
    }

    let code = '';
    for (let i = 0; i < 32; i++) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      if (!this.codes.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) throw new Error('Could not allocate a pairing code.');

    const expiresAt = now + this.ttlMs;
    this.codes.set(code, { code, uid: safeUid, expiresAt });
    return { code, expiresAt };
  }

  /** Counts each attempt before doing moderation or other backend work. */
  getPendingOwner(code: string, rateKey = 'unknown', now = Date.now()): string | null {
    const safeRateKey = String(rateKey || 'unknown').slice(0, 128);
    if (!this.allowAttempt(`redeem:source:${safeRateKey}`, 10, PAIRING_REDEEM_WINDOW_MS, now)) {
      throw new PairingRateLimitError();
    }
    const clean = String(code || '').trim();
    if (!/^\d{6}$/.test(clean)) return null;
    const entry = this.codes.get(clean);
    if (!entry || entry.expiresAt <= now) return null;
    return entry.uid;
  }

  invalidateCode(code: string): void {
    this.codes.delete(String(code || '').trim());
  }

  redeemCode(
    code: string,
    opts: { deviceName: string; platform?: 'android' | 'web'; capabilities?: string[] },
    rateKey = 'unknown',
    attemptAlreadyChecked = false,
  ): { device: PairedDeviceRecord; deviceToken: string; uid: string } | null {
    const now = Date.now();
    if (!attemptAlreadyChecked) {
      const safeRateKey = String(rateKey || 'unknown').slice(0, 128);
      if (!this.allowAttempt(`redeem:source:${safeRateKey}`, 10, PAIRING_REDEEM_WINDOW_MS, now)) {
        throw new PairingRateLimitError();
      }
    }
    this.pruneExpired(now);
    const clean = String(code || '').trim();
    const entry = this.codes.get(clean);
    if (!entry || entry.expiresAt <= now) {
      return null;
    }
    this.codes.delete(clean);

    const deviceId = `dev-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const platform = opts.platform === 'web' ? 'web' : 'android';
    const deviceName = (opts.deviceName || 'Android Phone').trim().slice(0, 64) || 'Android Phone';
    const capabilities = Array.isArray(opts.capabilities)
      ? opts.capabilities.map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 25)
      : ['torch', 'media', 'volume', 'brightness', 'ui_accessibility'];

    const device: PairedDeviceRecord = {
      id: deviceId,
      deviceName,
      platform,
      capabilities,
      createdAt: now,
      lastSeenAt: now,
      online: false,
    };

    const deviceToken = signDeviceToken(
      {
        uid: entry.uid,
        deviceId,
        deviceName,
        platform,
        issuedAt: now,
        expiresAt: now + DEVICE_TOKEN_TTL_MS,
        tokenId: crypto.randomUUID(),
      },
      this.secret,
    );

    return { device, deviceToken, uid: entry.uid };
  }

  verifyDeviceActor(actor: VerifiedActor): boolean {
    if (actor.authMode !== 'device_token') return true;
    return Boolean(actor.deviceId && (!this.isDevicePersisted || this.isDevicePersisted(actor.uid, actor.deviceId)));
  }

  verifyToken(token: string): DeviceTokenPayload | null {
    const payload = verifyDeviceToken(token, this.secret);
    if (!payload) return null;
    if (this.isDevicePersisted && !this.isDevicePersisted(payload.uid, payload.deviceId)) return null;
    return payload;
  }
}

interface BridgeClient {
  ws: WebSocket;
  uid: string;
  deviceId: string;
  deviceName: string;
  platform: 'android' | 'web';
  capabilities: string[];
  connectedAt: number;
}

export type BridgeCommandOutcome = 'completed' | 'failed' | 'cancelled' | 'unknown';

interface PendingCommand {
  resolve: (value: { ok: boolean; status: string; data?: unknown; outcome: BridgeCommandOutcome }) => void;
  timer: NodeJS.Timeout;
  removeAbortListener?: () => void;
}

export class BridgeHub {
  private clientsByUid = new Map<string, Set<BridgeClient>>();
  private pendingCommands = new Map<string, PendingCommand>();
  private persistDeviceCallback?: (uid: string, device: PairedDeviceRecord) => void;
  private listPersistedDevicesCallback?: (uid: string) => PairedDeviceRecord[];

  configureStorage(opts: {
    onUpsertDevice: (uid: string, device: PairedDeviceRecord) => void;
    getPersistedDevices: (uid: string) => PairedDeviceRecord[];
  }) {
    this.persistDeviceCallback = opts.onUpsertDevice;
    this.listPersistedDevicesCallback = opts.getPersistedDevices;
  }

  registerClient(client: BridgeClient) {
    let set = this.clientsByUid.get(client.uid);
    if (!set) {
      set = new Set();
      this.clientsByUid.set(client.uid, set);
    }
    set.add(client);

    const record: PairedDeviceRecord = {
      id: client.deviceId,
      deviceName: client.deviceName,
      platform: client.platform,
      capabilities: client.capabilities,
      createdAt: client.connectedAt,
      lastSeenAt: Date.now(),
      online: true,
    };
    this.persistDeviceCallback?.(client.uid, record);
    this.broadcastEvent(client.uid, {
      type: 'bridge:devices',
      devices: this.getDevices(client.uid),
    });
  }

  unregisterClient(client: BridgeClient) {
    const set = this.clientsByUid.get(client.uid);
    if (set) {
      set.delete(client);
      if (set.size === 0) this.clientsByUid.delete(client.uid);
    }
    const stillOnline = Array.from(set || []).some((c) => c.deviceId === client.deviceId);
    const wasPersisted = this.listPersistedDevicesCallback?.(client.uid).some((device) => device.id === client.deviceId) ?? true;
    if (wasPersisted) {
      this.persistDeviceCallback?.(client.uid, {
        id: client.deviceId,
        deviceName: client.deviceName,
        platform: client.platform,
        capabilities: client.capabilities,
        createdAt: client.connectedAt,
        lastSeenAt: Date.now(),
        online: stillOnline,
      });
    }
    this.broadcastEvent(client.uid, {
      type: 'bridge:devices',
      devices: this.getDevices(client.uid),
    });
  }

  getDevices(uid: string): PairedDeviceRecord[] {
    const persisted = this.listPersistedDevicesCallback ? this.listPersistedDevicesCallback(uid) : [];
    const byId = new Map<string, PairedDeviceRecord>();
    for (const d of persisted) {
      byId.set(d.id, { ...d, online: false });
    }
    const live = this.clientsByUid.get(uid);
    if (live) {
      for (const c of live) {
        const existing = byId.get(c.deviceId);
        if (this.listPersistedDevicesCallback && !existing) continue;
        byId.set(c.deviceId, {
          id: c.deviceId,
          deviceName: c.deviceName,
          platform: c.platform,
          capabilities: c.capabilities.length ? c.capabilities : existing?.capabilities || [],
          createdAt: existing?.createdAt || c.connectedAt,
          lastSeenAt: Date.now(),
          online: c.ws.readyState === WebSocket.OPEN,
        });
      }
    }
    return Array.from(byId.values()).sort((a, b) => Number(b.online) - Number(a.online) || b.lastSeenAt - a.lastSeenAt);
  }

  getOnlineAndroidClients(uid: string): BridgeClient[] {
    const set = this.clientsByUid.get(uid);
    if (!set) return [];
    return Array.from(set).filter((c) => c.platform === 'android' && c.ws.readyState === WebSocket.OPEN);
  }

  disconnectDevice(uid: string, deviceId: string): void {
    const set = this.clientsByUid.get(uid);
    if (!set) return;
    for (const client of set) {
      if (client.deviceId !== deviceId) continue;
      try {
        client.ws.close(1008, 'Device pairing revoked');
        const ws = client.ws;
        const terminateTimer = setTimeout(() => {
          if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
        }, 1000);
        terminateTimer.unref?.();
      } catch {
        try { client.ws.terminate(); } catch { /* Ignore already-closed sockets. */ }
      }
    }
  }

  broadcastEvent(uid: string, event: Record<string, unknown>) {
    const set = this.clientsByUid.get(uid);
    if (!set) return;
    const raw = JSON.stringify(event);
    for (const c of set) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }

  resolveCommandAck(commandId: string, ok: boolean, status: string, data?: unknown) {
    const pending = this.pendingCommands.get(commandId);
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.removeAbortListener?.();
    this.pendingCommands.delete(commandId);
    pending.resolve({ ok, status, data, outcome: ok ? 'completed' : 'failed' });
  }

  async dispatchToAndroid(
    uid: string,
    action: string,
    args: Record<string, unknown>,
    targetDeviceId?: string,
    signal?: AbortSignal,
  ): Promise<{ delivered: boolean; ok: boolean; status: string; outcome: BridgeCommandOutcome; targetDevice?: string; data?: unknown }> {
    if (signal?.aborted) {
      return { delivered: false, ok: false, outcome: 'cancelled', status: 'Cancelled before sending a device command.' };
    }
    const androids = this.getOnlineAndroidClients(uid);
    const chosen = targetDeviceId
      ? androids.find((c) => c.deviceId === targetDeviceId) || androids[0]
      : androids[0];

    if (!chosen) {
      return {
        delivered: false,
        ok: false,
        outcome: 'failed',
        status: 'No paired Android device is currently connected over WebSocket bridge.',
      };
    }

    const commandId = `cmd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    return new Promise((resolve) => {
      const finish = (result: { delivered: boolean; ok: boolean; status: string; outcome: BridgeCommandOutcome; targetDevice?: string; data?: unknown }) => {
        const pending = this.pendingCommands.get(commandId);
        if (pending) {
          clearTimeout(pending.timer);
          pending.removeAbortListener?.();
          this.pendingCommands.delete(commandId);
        }
        resolve(result);
      };
      const timer = setTimeout(() => {
        finish({
          delivered: true,
          ok: false,
          outcome: 'unknown',
          targetDevice: chosen.deviceName,
          status: cancellationRequested
            ? `Cancellation was requested after command delivery to ${chosen.deviceName}, but no acknowledgement arrived; the external outcome is unknown.`
            : `Command "${action}" was sent to ${chosen.deviceName}, but no execution acknowledgement arrived. Its outcome is unknown.`,
        });
      }, 6500);
      timer.unref?.();
      let cancellationRequested = false;
      const onAbort = () => {
        // We cannot claim to stop a device action after delivery; continue waiting
        // for an acknowledgement so a late result can reconcile outcome_unknown.
        cancellationRequested = true;
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const pending: PendingCommand = {
        timer,
        removeAbortListener: () => signal?.removeEventListener('abort', onAbort),
        resolve: (ack) => finish({
          delivered: true,
          ok: ack.ok,
          outcome: ack.outcome,
          targetDevice: chosen.deviceName,
          status: ack.status,
          data: ack.data,
        }),
      };
      this.pendingCommands.set(commandId, pending);

      try {
        chosen.ws.send(JSON.stringify({ type: 'device:command', commandId, action, args }));
      } catch {
        // A send failure does not prove that a remote side effect did not begin.
        finish({
          delivered: true,
          ok: false,
          outcome: 'unknown',
          targetDevice: chosen.deviceName,
          status: `Could not confirm delivery of command "${action}" to ${chosen.deviceName}; its outcome is unknown.`,
        });
      }
    });
  }
}

export interface LiveSessionContext {
  projectId: string;
  pairingManager: PairingManager;
  bridgeHub: BridgeHub;
  getLiveSystemInstruction: (uid?: string) => string;
  getVoiceName: (uid?: string) => string;
  executeUnifiedTool: (
    name: string,
    args: Record<string, unknown>,
    uid: string,
  ) => Promise<{
    result: Record<string, unknown>;
    queuedActions: Array<{ action: string; target?: string; text?: string }>;
    syncMutations: SyncMutation[];
  }>;
}

const liveAiSingleton = (() => {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
})();

function getLiveAiClient(): GoogleGenAI | null {
  if (liveAiSingleton) return liveAiSingleton;
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function attachUnifiedWebSockets(server: http.Server, ctx: LiveSessionContext) {
  const safeProtocol = (protocols: Set<string>) => protocols.has('aura-v1') ? 'aura-v1' : false;
  const bridgeWss = new WebSocketServer({ noServer: true, handleProtocols: safeProtocol });
  const liveWss = new WebSocketServer({ noServer: true, handleProtocols: safeProtocol });
  const authorizedActors = new WeakMap<IncomingMessage, VerifiedActor>();
  const actorOptions: ResolveActorOptions = {
    deviceTokenVerifier: (token) => ctx.pairingManager.verifyToken(token),
    deviceActorVerifier: (actor) => ctx.pairingManager.verifyDeviceActor(actor),
  };
  const resolveSocketActor = (req: IncomingMessage) =>
    authorizedActors.get(req) ? Promise.resolve(authorizedActors.get(req)!) : resolveActorFromRequest(req, ctx.projectId, actorOptions);

  bridgeWss.on('connection', async (ws: WebSocket, req: IncomingMessage) => {
    let actor: VerifiedActor;
    try {
      actor = await resolveSocketActor(req);
    } catch (err) {
      ws.send(JSON.stringify({ type: 'error', message: err instanceof Error ? err.message : 'Unauthorized' }));
      ws.close(1008, 'Unauthorized');
      return;
    }

    const url = new URL(req.url || '/ws/bridge', 'http://localhost');
    const platform = url.searchParams.get('platform') === 'android' ? 'android' : 'web';
    const deviceName =
      actor.deviceName ||
      (url.searchParams.get('deviceName') || (platform === 'android' ? 'Android Device' : 'Web Command Core')).slice(
        0,
        64,
      );
    const deviceId =
      actor.deviceId ||
      (url.searchParams.get('deviceId') || `${platform}-${actor.uid.slice(0, 10)}`).replace(/[^a-zA-Z0-9_-]/g, '');

    const client: BridgeClient = {
      ws,
      uid: actor.uid,
      deviceId,
      deviceName,
      platform,
      capabilities: platform === 'android' ? ['torch', 'media', 'ui_accessibility'] : ['web_audio', 'relay'],
      connectedAt: Date.now(),
    };
    ctx.bridgeHub.registerClient(client);

    ws.send(
      JSON.stringify({
        type: 'bridge:ready',
        uid: actor.uid,
        authMode: actor.authMode,
        deviceId,
        devices: ctx.bridgeHub.getDevices(actor.uid),
      }),
    );

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          commandId?: string;
          ok?: boolean;
          status?: string;
          data?: unknown;
          action?: string;
          args?: Record<string, unknown>;
          targetDeviceId?: string;
          capabilities?: string[];
        };

        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }

        if (msg.type === 'device:hello' && Array.isArray(msg.capabilities)) {
          client.capabilities = msg.capabilities.map((c) => String(c).slice(0, 48)).slice(0, 25);
          ctx.bridgeHub.registerClient(client);
          return;
        }

        if (msg.type === 'device:ack' && msg.commandId) {
          ctx.bridgeHub.resolveCommandAck(
            msg.commandId,
            Boolean(msg.ok),
            String(msg.status || (msg.ok ? 'Executed' : 'Failed')),
            msg.data,
          );
          return;
        }

        if (msg.type === 'device:command' && msg.action) {
          const args = msg.args || {};
          const socialUrls = Array.isArray(args.urls) ? args.urls.map(String) : typeof args.query === 'string' ? [args.query] : [];
          const directUrl = String(args.url || args.target || '');
          if (REMOVED_SOCIAL_ACTIONS.has(msg.action) || (msg.action === 'open_website' && socialUrls.some(isRemovedSocialOrCallLink)) || (msg.action === 'open_url' && isRemovedSocialOrCallLink(directUrl))) {
            ws.send(JSON.stringify({ type: 'device:dispatch_result', action: msg.action, delivered: false, ok: false, status: 'Social media and calling links are disabled.' }));
            return;
          }
          const dispatchRes = await ctx.bridgeHub.dispatchToAndroid(actor.uid, msg.action, args, msg.targetDeviceId);
          ws.send(JSON.stringify({ type: 'device:dispatch_result', action: msg.action, ...dispatchRes }));
        }
      } catch {
        // ignore malformed JSON frames
      }
    });

    ws.on('close', () => {
      ctx.bridgeHub.unregisterClient(client);
    });
  });

  liveWss.on('connection', async (clientWs: WebSocket, req: IncomingMessage) => {
    let actor: VerifiedActor;
    try {
      actor = await resolveSocketActor(req);
    } catch (err) {
      clientWs.send(JSON.stringify({ type: 'error', message: err instanceof Error ? err.message : 'Unauthorized' }));
      clientWs.close(1008, 'Unauthorized');
      return;
    }

    const liveAi = getLiveAiClient();
    if (!liveAi) {
      clientWs.send(
        JSON.stringify({
          type: 'error',
          code: 'MISSING_GEMINI_KEY',
          message: 'GEMINI_API_KEY is missing in server environment secrets.',
        }),
      );
      clientWs.close(1011, 'GEMINI_API_KEY missing');
      return;
    }

    let session: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let closed = false;

    try {
      session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: ctx.getVoiceName(actor.uid) || 'Kore',
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          tools: [{ functionDeclarations: getUnifiedToolDeclarations(true) }],
          systemInstruction: ctx.getLiveSystemInstruction(actor.uid),
        },
        callbacks: {
          onmessage: async (message: LiveServerMessage) => {
            if (closed || clientWs.readyState !== WebSocket.OPEN) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              clientWs.send(JSON.stringify({ type: 'input_transcript', text: content.inputTranscription.text }));
            }
            if (content?.outputTranscription?.text) {
              clientWs.send(JSON.stringify({ type: 'output_transcript', text: content.outputTranscription.text }));
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                clientWs.send(JSON.stringify({ type: 'audio', data: part.inlineData.data }));
              }
            }

            if (content?.interrupted) {
              clientWs.send(JSON.stringify({ type: 'interrupted' }));
            }

            const calls = message.toolCall?.functionCalls ?? [];
            if (calls.length > 0 && session) {
              const responses = [];
              for (const call of calls) {
                const toolName = call.name || 'unknown';
                const toolArgs = (call.args as Record<string, unknown>) || {};
                const exec = await ctx.executeUnifiedTool(toolName, toolArgs, actor.uid);
                if (exec.queuedActions.length > 0) {
                  clientWs.send(JSON.stringify({ type: 'device_actions', actions: exec.queuedActions }));
                }
                if (exec.syncMutations.length > 0) {
                  clientWs.send(JSON.stringify({ type: 'sync_mutations', mutations: exec.syncMutations }));
                }
                clientWs.send(JSON.stringify({ type: 'tool_event', name: toolName, result: exec.result }));
                responses.push({
                  id: call.id,
                  name: toolName,
                  response: exec.result,
                });
              }
              session.sendToolResponse({ functionResponses: responses });
            }

            const status = content?.interactionStatus;
            if (status === InteractionStatus.IN_PROGRESS) {
              clientWs.send(JSON.stringify({ type: 'status', status: 'in_progress' }));
            } else if (status === InteractionStatus.IDLE) {
              clientWs.send(JSON.stringify({ type: 'status', status: 'idle' }));
            }
          },
          onerror: (err: unknown) => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(
                JSON.stringify({
                  type: 'error',
                  message: err instanceof Error ? err.message : 'Gemini Live session error',
                }),
              );
            }
          },
          onclose: () => {
            if (!closed && clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ type: 'closed' }));
              clientWs.close();
            }
          },
        },
      });

      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'ready', model: 'gemini-4-live' }));
      }
    } catch (err) {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            type: 'error',
            message: err instanceof Error ? err.message : 'Failed to connect Gemini Live session',
          }),
        );
        clientWs.close(1011, 'Live connection failed');
      }
      return;
    }

    clientWs.on('message', (rawData) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(rawData.toString()) as {
          type?: string;
          audio?: string;
          video?: string;
          mimeType?: string;
          text?: string;
        };
        if (msg.audio) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.video) {
          session.sendRealtimeInput({
            video: { data: msg.video, mimeType: msg.mimeType || 'image/jpeg' },
          });
        } else if (msg.text) {
          session.sendRealtimeInput({ text: msg.text });
        }
      } catch {
        // ignore malformed frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // ignore close error
      }
    });
  });

  server.on('upgrade', (request, socket, head) => {
    const pathname = (() => {
      try {
        return new URL(request.url || '/', 'http://localhost').pathname;
      } catch {
        return '';
      }
    })();
    const target = pathname === '/ws/bridge' ? bridgeWss : pathname === '/ws/live' ? liveWss : null;
    if (!target) return; // Leave Vite HMR or other upgrade paths untouched.

    void (async () => {
      try {
        const actor = await resolveActorFromRequest(request, ctx.projectId, actorOptions);
        authorizedActors.set(request, actor);
        if (socket.destroyed) return;
        target.handleUpgrade(request, socket, head, (ws) => {
          target.emit('connection', ws, request);
        });
      } catch {
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
          socket.destroy();
        }
      }
    })();
  });
}
