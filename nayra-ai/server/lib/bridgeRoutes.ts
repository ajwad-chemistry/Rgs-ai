import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  BridgeHub,
  PairingManager,
  PairingRateLimitError,
  webSocketTicketStore,
  type PairedDeviceRecord,
  type VerifiedActor,
  type WebSocketTicketStore,
  type WebSocketPurpose,
} from './authAndBridge';
import type { ServerModerationDecision } from './aura/moderationPolicy';

export interface BridgeRouteContext {
  resolveActor: (req: Request, res: Response) => Promise<VerifiedActor | null>;
  pairingManager: PairingManager;
  bridgeHub: BridgeHub;
  checkModeration: (uid: string) => Promise<ServerModerationDecision>;
  getPersistedDevices: (uid: string) => PairedDeviceRecord[];
  savePersistedDevices: (uid: string, devices: PairedDeviceRecord[]) => boolean | void;
  ticketStore?: WebSocketTicketStore;
}

function sourceRateKey(req: Request): string {
  // Use Express's configured client IP; never parse X-Forwarded-For directly here.
  return crypto.createHash('sha256')
    .update(String(req.ip || req.socket.remoteAddress || 'unknown'))
    .digest('hex');
}

function respondRateLimit(res: Response, error: unknown): boolean {
  if (!(error instanceof PairingRateLimitError)) return false;
  res.status(429).json({ error: error.message });
  return true;
}

/** Registers the production bridge routes so they can be exercised as HTTP routes in tests. */
export function registerBridgeRoutes(app: Express, ctx: BridgeRouteContext): void {
  const tickets = ctx.ticketStore ?? webSocketTicketStore;

  app.post('/api/bridge/socket-ticket', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const purpose = req.body?.purpose;
    if (purpose !== 'bridge' && purpose !== 'live') {
      res.status(400).json({ error: 'A valid WebSocket purpose (bridge or live) is required.' });
      return;
    }
    const issued = tickets.issue(actor, purpose as WebSocketPurpose);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
    res.json(issued);
  });

  app.post('/api/bridge/pair', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    try {
      const { code, expiresAt } = ctx.pairingManager.createCode(actor.uid, sourceRateKey(req));
      res.setHeader('Cache-Control', 'no-store, private');
      res.json({ code, expiresAt, uid: actor.uid, wsPath: '/ws/bridge' });
    } catch (error) {
      if (!respondRateLimit(res, error)) throw error;
    }
  });

  app.post('/api/bridge/redeem', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      code?: unknown;
      deviceName?: unknown;
      platform?: unknown;
      capabilities?: unknown;
    };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'A valid 6-digit pairing code is required.' });
      return;
    }

    const rateKey = sourceRateKey(req);
    let ownerUid: string | null;
    try {
      ownerUid = ctx.pairingManager.getPendingOwner(code, rateKey);
    } catch (error) {
      if (!respondRateLimit(res, error)) throw error;
      return;
    }
    if (!ownerUid) {
      res.status(404).json({ error: 'Pairing code expired or invalid.' });
      return;
    }

    const moderation = await ctx.checkModeration(ownerUid);
    if (
      moderation.state === 'blocked' || moderation.blocked ||
      moderation.status === 'banned' || moderation.status === 'suspended'
    ) {
      ctx.pairingManager.invalidateCode(code);
      res.status(403).json({ error: moderation.reason || 'This account is not permitted to pair a device.' });
      return;
    }
    // Only an explicit active decision permits a device token to be minted.
    if (moderation.state !== 'active' || moderation.status !== 'active') {
      res.status(503).json({ error: 'Pairing is temporarily unavailable until account moderation can be verified.' });
      return;
    }

    const redeemed = ctx.pairingManager.redeemCode(code, {
      deviceName: typeof body.deviceName === 'string' ? body.deviceName : 'Android Phone',
      platform: body.platform === 'web' ? 'web' : 'android',
      capabilities: Array.isArray(body.capabilities) ? body.capabilities.map(String) : undefined,
    }, rateKey, true);
    if (!redeemed) {
      res.status(404).json({ error: 'Pairing code expired or invalid.' });
      return;
    }

    const devices = ctx.getPersistedDevices(redeemed.uid);
    let persisted: boolean | void;
    try {
      persisted = ctx.savePersistedDevices(redeemed.uid, [redeemed.device, ...devices].slice(0, 20));
    } catch {
      persisted = false;
    }
    if (persisted === false) {
      res.status(503).json({ error: 'The paired device could not be saved; no device token was issued.' });
      return;
    }
    ctx.bridgeHub.broadcastEvent(redeemed.uid, {
      type: 'bridge:devices',
      devices: ctx.bridgeHub.getDevices(redeemed.uid),
    });
    res.json({
      uid: redeemed.uid,
      device: redeemed.device,
      deviceToken: redeemed.deviceToken,
      wsPath: `/ws/bridge?platform=${redeemed.device.platform}`,
    });
  });

  app.get('/api/bridge/devices', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ devices: ctx.bridgeHub.getDevices(actor.uid) });
  });

  app.delete('/api/bridge/devices/:deviceId', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const deviceId = String(req.params.deviceId || '').trim();
    const devices = ctx.getPersistedDevices(actor.uid);
    if (!deviceId || !devices.some((device) => device.id === deviceId)) {
      res.status(404).json({ error: 'Paired device not found.' });
      return;
    }
    let persisted: boolean | void;
    try {
      persisted = ctx.savePersistedDevices(actor.uid, devices.filter((device) => device.id !== deviceId));
    } catch {
      persisted = false;
    }
    if (persisted === false) {
      res.status(503).json({ error: 'Device revocation could not be persisted; the device remains authorized.' });
      return;
    }
    ctx.bridgeHub.disconnectDevice(actor.uid, deviceId);
    res.json({ ok: true, deviceId, devices: ctx.bridgeHub.getDevices(actor.uid) });
  });
}
