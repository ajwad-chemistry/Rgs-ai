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

const BRIDGE_SECRET = crypto
  .createHash('sha256')
  .update(
    process.env.BRIDGE_TOKEN_SECRET ||
      process.env.PROVIDER_VAULT_SECRET ||
      process.env.GEMINI_API_KEY ||
      crypto.randomBytes(32),
  )
  .digest();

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
}

export function signDeviceToken(payload: DeviceTokenPayload, secret: Buffer = BRIDGE_SECRET): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `nayra_dev_${encoded}.${sig}`;
}

export function verifyDeviceToken(token: string, secret: Buffer = BRIDGE_SECRET): DeviceTokenPayload | null {
  const clean = token.trim();
  if (!clean.startsWith('nayra_dev_')) return null;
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
    if (!parsed?.uid || !parsed?.deviceId || !parsed?.deviceName) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function resolveActorFromRequest(
  req: { headers?: Record<string, string | string[] | undefined>; url?: string },
  projectId: string,
): Promise<VerifiedActor> {
  const authHeader = req.headers?.authorization;
  const rawAuth = Array.isArray(authHeader) ? authHeader[0] : authHeader || '';
  let bearer = rawAuth.replace(/^Bearer\s+/i, '').trim();

  if (!bearer && req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      bearer = (parsed.searchParams.get('token') || '').trim();
    } catch {
      // ignore malformed URL
    }
  }

  if (bearer) {
    const devPayload = verifyDeviceToken(bearer);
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

export class PairingManager {
  private codes = new Map<string, ActivePairingCode>();
  private ttlMs: number;
  private secret: Buffer;

  constructor(ttlMs = 5 * 60_000, secret: Buffer = BRIDGE_SECRET) {
    this.ttlMs = ttlMs;
    this.secret = secret;
  }

  private pruneExpired() {
    const now = Date.now();
    for (const [code, item] of this.codes.entries()) {
      if (item.expiresAt <= now) {
        this.codes.delete(code);
      }
    }
  }

  createCode(uid: string): { code: string; expiresAt: number } {
    this.pruneExpired();
    let countForUid = 0;
    for (const item of this.codes.values()) {
      if (item.uid === uid) countForUid++;
    }
    if (countForUid >= 5) {
      for (const [k, item] of this.codes.entries()) {
        if (item.uid === uid) {
          this.codes.delete(k);
          break;
        }
      }
    }

    let code = '';
    for (let i = 0; i < 8; i++) {
      const candidate = String(crypto.randomInt(100000, 1000000));
      if (!this.codes.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) code = String(crypto.randomInt(100000, 1000000));

    const expiresAt = Date.now() + this.ttlMs;
    this.codes.set(code, { code, uid, expiresAt });
    return { code, expiresAt };
  }

  redeemCode(
    code: string,
    opts: { deviceName: string; platform?: 'android' | 'web'; capabilities?: string[] },
  ): { device: PairedDeviceRecord; deviceToken: string; uid: string } | null {
    this.pruneExpired();
    const clean = code.trim();
    const entry = this.codes.get(clean);
    if (!entry || entry.expiresAt <= Date.now()) {
      return null;
    }
    this.codes.delete(clean);

    const deviceId = `dev-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const platform = opts.platform === 'web' ? 'web' : 'android';
    const deviceName = (opts.deviceName || 'Android Phone').trim().slice(0, 64) || 'Android Phone';
    const capabilities = Array.isArray(opts.capabilities)
      ? opts.capabilities.map((c) => String(c).trim().slice(0, 60)).filter(Boolean).slice(0, 25)
      : ['torch', 'media', 'volume', 'brightness', 'ui_accessibility'];

    const now = Date.now();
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
      },
      this.secret,
    );

    return { device, deviceToken, uid: entry.uid };
  }

  verifyToken(token: string): DeviceTokenPayload | null {
    return verifyDeviceToken(token, this.secret);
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

interface PendingCommand {
  resolve: (value: { ok: boolean; status: string; data?: unknown }) => void;
  timer: NodeJS.Timeout;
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
    this.persistDeviceCallback?.(client.uid, {
      id: client.deviceId,
      deviceName: client.deviceName,
      platform: client.platform,
      capabilities: client.capabilities,
      createdAt: client.connectedAt,
      lastSeenAt: Date.now(),
      online: stillOnline,
    });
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
    this.pendingCommands.delete(commandId);
    pending.resolve({ ok, status, data });
  }

  async dispatchToAndroid(
    uid: string,
    action: string,
    args: Record<string, unknown>,
    targetDeviceId?: string,
  ): Promise<{ delivered: boolean; ok: boolean; status: string; targetDevice?: string; data?: unknown }> {
    const androids = this.getOnlineAndroidClients(uid);
    const chosen = targetDeviceId
      ? androids.find((c) => c.deviceId === targetDeviceId) || androids[0]
      : androids[0];

    if (!chosen) {
      return {
        delivered: false,
        ok: false,
        status: 'No paired Android device is currently connected over WebSocket bridge.',
      };
    }

    const commandId = `cmd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(commandId);
        resolve({
          delivered: true,
          ok: false,
          targetDevice: chosen.deviceName,
          status: `Command "${action}" sent to ${chosen.deviceName}, awaiting device execution acknowledgement.`,
        });
      }, 6500);

      this.pendingCommands.set(commandId, {
        timer,
        resolve: (ack) =>
          resolve({
            delivered: true,
            ok: ack.ok,
            targetDevice: chosen.deviceName,
            status: ack.status,
            data: ack.data,
          }),
      });

      chosen.ws.send(
        JSON.stringify({
          type: 'device:command',
          commandId,
          action,
          args,
        }),
      );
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
  const bridgeWss = new WebSocketServer({ noServer: true });
  const liveWss = new WebSocketServer({ noServer: true });

  bridgeWss.on('connection', async (ws: WebSocket, req: IncomingMessage) => {
    let actor: VerifiedActor;
    try {
      actor = await resolveActorFromRequest(req, ctx.projectId);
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
      actor = await resolveActorFromRequest(req, ctx.projectId);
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

    if (pathname === '/ws/bridge') {
      bridgeWss.handleUpgrade(request, socket, head, (ws) => {
        bridgeWss.emit('connection', ws, request);
      });
      return;
    }

    if (pathname === '/ws/live') {
      liveWss.handleUpgrade(request, socket, head, (ws) => {
        liveWss.emit('connection', ws, request);
      });
      return;
    }

    // Leave Vite HMR or other upgrade paths untouched if present
  });
}
