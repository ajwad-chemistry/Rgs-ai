/**
 * AURA AI additive HTTP routes.
 *
 * Registered from `startServer()` BEFORE the `/api` JSON 404 handler.
 * All routes are covered by the existing `/api` auth middleware, so no
 * unauthenticated access is introduced. No existing route is modified.
 */
import type { Express, Request, Response } from 'express';
import { AURA_CONFIG } from './config';
import { ZOYA_PERSONA_META } from './persona';
import { auraAudit } from './audit';
import {
  backupMemory,
  forgetMemory,
  promoteOnAccess,
  pruneExpired,
  recall,
  remember,
  restoreMemory,
  summarizeMemory,
  updateMemory,
  type YaaddashtItem,
} from './memory';

export interface AuraHttpContext {
  /** Existing per-user store proxy; AURA only adds optional fields. */
  store: Record<string, any>;
  saveStore(): void;
  resolveActor(req: Request, res: Response): Promise<{ uid: string } | null>;
  makeId(prefix: string): string;
  now(): number;
  isOwner?(actor: { uid: string }): boolean;
}

function memories(ctx: AuraHttpContext): YaaddashtItem[] {
  if (!Array.isArray(ctx.store.memories)) ctx.store.memories = [];
  return ctx.store.memories as YaaddashtItem[];
}

function setMemories(ctx: AuraHttpContext, next: YaaddashtItem[]): void {
  ctx.store.memories = next;
  ctx.saveStore();
}

function confirmation(req: Request): boolean {
  const body = (req.body || {}) as { confirm?: unknown };
  return req.header('x-aura-confirm') === 'DELETE' || body.confirm === 'DELETE';
}

function actorUid(actor: { uid: string } | null): string {
  return actor?.uid || 'local-preview';
}

export function registerAuraRoutes(app: Express, ctx: AuraHttpContext): void {
  // ------------------------------------------------------------- identity --
  app.get('/api/aura/status', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({
      ...ZOYA_PERSONA_META,
      mode: ctx.store.profile?.auraMode ?? 'normal',
      subscription: {
        policy: AURA_CONFIG.subscription.policy,
        enforcePayment: AURA_CONFIG.subscription.enforcePayment,
      },
      memory: summarizeMemory(memories(ctx), ctx.now()),
      engine: AURA_CONFIG.engine,
      verified: true,
    });
  });

  // ------------------------------------------------- Phase 4: Yaaddasht --
  app.get('/api/aura/memory', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const now = ctx.now();
    const pruned = pruneExpired(memories(ctx), now);
    if (pruned.expiredIds.length) setMemories(ctx, pruned.items);
    res.json({
      name: AURA_CONFIG.memory.name,
      operations: AURA_CONFIG.memory.operations,
      items: pruned.items,
      summary: summarizeMemory(pruned.items, now),
    });
  });

  app.get('/api/aura/memory/summary', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(summarizeMemory(memories(ctx), ctx.now()));
  });

  app.post('/api/aura/memory/remember', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const result = remember(memories(ctx), {
      id: ctx.makeId('mem'),
      title: String(body.title ?? ''),
      detail: String(body.detail ?? ''),
      category: typeof body.category === 'string' ? body.category : 'note',
      term: body.term === 'long' ? 'long' : 'short',
      importance: typeof body.importance === 'number' ? body.importance : undefined,
      ttlMs: typeof body.ttlMs === 'number' ? body.ttlMs : null,
      tags: Array.isArray(body.tags) ? body.tags.filter((t) => typeof t === 'string').slice(0, 12) as string[] : undefined,
    }, ctx.now());
    if (result.error) {
      auraAudit.record({ actor: actorUid(actor), action: 'memory.remember', source: 'memory', outcome: 'error', detail: result.error });
      res.status(400).json({ error: result.error });
      return;
    }
    setMemories(ctx, result.items);
    auraAudit.record({ actor: actorUid(actor), action: 'memory.remember', source: 'memory', target: result.item.id, detail: result.deduped ? 'deduplicated / corrected' : 'created' });
    res.json({ memory: result.item, deduped: result.deduped, summary: summarizeMemory(result.items, ctx.now()) });
  });

  app.post('/api/aura/memory/recall', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const query = String(body.query ?? '');
    const ranked = recall(memories(ctx), query, {
      now: ctx.now(),
      limit: typeof body.limit === 'number' ? body.limit : 10,
      category: typeof body.category === 'string' ? body.category : undefined,
      term: body.term === 'long' || body.term === 'short' ? body.term : undefined,
      includeExpired: body.includeExpired === true,
    });
    const promoted = promoteOnAccess(memories(ctx), ranked.map((r) => r.item.id), ctx.now());
    setMemories(ctx, promoted);
    auraAudit.record({ actor: actorUid(actor), action: 'memory.recall', source: 'memory', detail: `${ranked.length} results` });
    res.json({ query, results: ranked, promoted: ranked.filter((r) => (promoted.find((m) => m.id === r.item.id)?.term ?? 'short') === 'long').length });
  });

  app.post('/api/aura/memory/search', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const results = recall(memories(ctx), String(body.query ?? ''), {
      now: ctx.now(),
      limit: typeof body.limit === 'number' ? body.limit : 20,
      category: typeof body.category === 'string' ? body.category : undefined,
      term: body.term === 'long' || body.term === 'short' ? body.term : undefined,
    });
    res.json({ operation: 'search_memory', results });
  });

  app.patch('/api/aura/memory/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: Parameters<typeof updateMemory>[2] = {};
    if (typeof body.title === 'string') patch.title = body.title;
    if (typeof body.detail === 'string') patch.detail = body.detail;
    if (typeof body.category === 'string') patch.category = body.category;
    if (body.term === 'long' || body.term === 'short') patch.term = body.term;
    if (typeof body.importance === 'number') patch.importance = body.importance;
    if (body.expiresAt === null || typeof body.expiresAt === 'number') patch.expiresAt = body.expiresAt as number | null;
    if (Array.isArray(body.tags)) patch.tags = body.tags.filter((t) => typeof t === 'string').slice(0, 12) as string[];
    const result = updateMemory(memories(ctx), req.params.id, patch, ctx.now());
    if (result.error) {
      auraAudit.record({ actor: actorUid(actor), action: 'memory.update', source: 'memory', outcome: 'error', target: req.params.id });
      res.status(result.error.includes('not found') ? 404 : 400).json({ error: result.error });
      return;
    }
    setMemories(ctx, result.items);
    auraAudit.record({ actor: actorUid(actor), action: 'memory.update', source: 'memory', target: req.params.id });
    res.json({ operation: 'update_memory', memory: result.item });
  });

  app.delete('/api/aura/memory/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const permanent = body.permanent === true;
    if (permanent && !confirmation(req)) {
      auraAudit.record({ actor: actorUid(actor), action: 'memory.forget', source: 'security', outcome: 'denied', target: req.params.id, detail: 'permanent deletion without confirmation' });
      res.status(428).json({ error: 'Permanent deletion requires explicit confirmation: send {"confirm":"DELETE"}.' });
      return;
    }
    const result = forgetMemory(memories(ctx), req.params.id, { permanent });
    if (!result.removed && !result.archived) { res.status(404).json({ error: 'Memory not found.' }); return; }
    setMemories(ctx, result.items);
    auraAudit.record({ actor: actorUid(actor), action: 'memory.forget', source: 'memory', target: req.params.id, detail: permanent ? 'permanent (confirmed)' : 'archived' });
    res.json({ operation: 'forget_memory', archived: result.archived, removed: result.removed, summary: summarizeMemory(result.items, ctx.now()) });
  });

  app.get('/api/aura/memory/backup', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const backup = backupMemory(memories(ctx), ctx.now());
    auraAudit.record({ actor: actorUid(actor), action: 'memory.backup', source: 'memory', detail: `${backup.count} items` });
    res.json(backup);
  });

  app.post('/api/aura/memory/restore', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const result = restoreMemory(memories(ctx), (req.body || {}).backup);
    if (result.error) { res.status(400).json({ error: result.error }); return; }
    setMemories(ctx, result.items);
    auraAudit.record({ actor: actorUid(actor), action: 'memory.restore', source: 'memory', detail: `+${result.added} / skipped ${result.skipped}` });
    res.json({ operation: 'restore', added: result.added, skipped: result.skipped, summary: summarizeMemory(result.items, ctx.now()) });
  });

  app.post('/api/aura/memory/prune', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const result = pruneExpired(memories(ctx), ctx.now());
    if (result.expiredIds.length) setMemories(ctx, result.items);
    res.json({ expiredIds: result.expiredIds, count: result.expiredIds.length });
  });
}
