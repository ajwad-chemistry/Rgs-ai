import type { NextFunction, Request, Response } from 'express';
import type { VerifiedActor } from './authAndBridge';
import { isModerationSensitiveRequest, type ServerModerationDecision } from './aura/moderationPolicy';
import { auraAudit } from './aura/audit';

export interface ApiAuthModerationContext {
  resolveActor: (req: Request) => Promise<VerifiedActor>;
  checkModeration: (uid: string) => Promise<ServerModerationDecision>;
  runWithUid?: (uid: string, next: NextFunction) => void;
}

/** Authenticates API requests, scopes downstream work to the actor, and fails closed on sensitive moderation uncertainty. */
export function createApiAuthModerationMiddleware(ctx: ApiAuthModerationContext) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Device redemption has no bearer token; its route independently verifies the code owner's moderation state.
    if (req.path === '/bridge/redeem') {
      next();
      return;
    }

    try {
      const actor = await ctx.resolveActor(req);
      res.locals.actor = actor;
      const allowModBypass = req.path === '/account/sync' || (req.method === 'GET' && req.path === '/maya/state');
      if (!allowModBypass && actor.uid && actor.authMode !== 'local_preview') {
        const moderation = await ctx.checkModeration(actor.uid);
        const blocked = moderation.state === 'blocked' || moderation.blocked ||
          moderation.status === 'banned' || moderation.status === 'suspended';
        if (blocked) {
          res.status(403).json({
            error: moderation.reason || 'Account access restricted by Super Admin.',
            code: moderation.status === 'banned' ? 'ACCOUNT_BANNED' : 'ACCOUNT_SUSPENDED',
            state: moderation.state,
            status: moderation.status,
            reason: moderation.reason,
            expiresAt: moderation.expiresAt,
          });
          return;
        }
        if (moderation.state !== 'active' || moderation.status !== 'active') {
          res.setHeader('X-AURA-Moderation-State', 'unknown');
          if (isModerationSensitiveRequest(req.method, req.path)) {
            auraAudit.record({
              actor: actor.uid,
              action: 'moderation.gate',
              source: 'security',
              outcome: 'denied',
              detail: 'Sensitive operation denied because moderation state is unknown.',
            });
            res.status(503).json({
              error: 'This sensitive operation is temporarily unavailable until account moderation can be verified.',
              code: 'MODERATION_STATUS_UNAVAILABLE',
              state: 'unknown',
            });
            return;
          }
        }
      }
      if (ctx.runWithUid) ctx.runWithUid(actor.uid, next);
      else next();
    } catch (error) {
      res.status(401).json({ error: error instanceof Error ? error.message : 'Unauthorized' });
    }
  };
}
