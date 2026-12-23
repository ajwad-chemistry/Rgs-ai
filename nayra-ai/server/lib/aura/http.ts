/**
 * AURA AI additive HTTP routes.
 *
 * Registered from `startServer()` BEFORE the `/api` JSON 404 handler.
 * All routes are covered by the existing `/api` auth middleware, so no
 * unauthenticated access is introduced. No existing route is modified.
 */
import type { Express, Request, Response } from 'express';
import { AURA_CONFIG, AURA_LIMITS } from './config';
import { registerSuperAdminRoutes } from './superAdminRoutes';
import { ZOYA_PERSONA_META } from './persona';
import { auraAudit } from './audit';
import { auraToolRegistry, type ToolDefinition } from './tools';
import { auraBrain, compressPlan, type BrainReasoner } from './brain';
import {
  VOICE_CAPABILITIES,
  buildVoiceConfig,
  createVoiceSession,
  detectVoiceLanguage,
  matchWakeWord,
  transitionVoice,
  type VoiceSessionState,
} from './voice';
import {
  SCREEN_POLICY,
  flattenNodes,
  parseScreenSnapshot,
  recognizeScreen,
  validateScreenAction,
  verifyScreenAction,
  type ScreenAction,
  type ScreenSnapshot,
} from './screen';
import {
  PROACTIVE_POLICY,
  SILENCE_RULE,
  canAccessPrivateData,
  emptyConsent,
  evaluateProactive,
  grantConsent,
  isConsentActive,
  type ProactiveConsent,
} from './proactive';
import {
  STUDY_POLICY,
  addStudyNote,
  answerStudyQuestion,
  buildStudySummary,
  generateStudyQuiz,
  startStudySession,
  type StudySession,
} from './study';
import {
  SECURITY_POLICY,
  SUPPORTED_API_VERSIONS,
  AuraRateLimiter,
  checkApiVersion,
  isConsequentialAction,
  redactSecrets,
  requireAdmin,
  requireConfirmation,
  resolveAuraRole,
  validateExternalUrl,
  auraRateLimiter,
} from './security';
import { ADMIN_POLICY, buildAdminOverview } from './admin';
import {
  PERFORMANCE_BUDGETS,
  PERFORMANCE_POLICY,
  auraPerformance,
  auraResponseCache,
  measureAsync,
  type PerformanceMetric,
} from './performance';
import {
  DROIDPOD_CONTRACT,
  DROIDPOD_GUARD_NOTE,
  DROIDPOD_POLICY,
  DROIDPOD_TOOLS,
  DROIDPOD_TOOL_COUNT,
  mapDroidPodOutcome,
  validateDroidPodCall,
  type DroidPodOutcome,
} from './droidpod';
import {
  assertSilentAllowed,
  cancelTask,
  executeTask,
  listTasks,
  scheduleTask,
  taskSummary,
  updateTask,
  type AuraTask,
  type TaskExecutor,
} from './tasks';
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
  resolveActor(req: Request, res: Response): Promise<{ uid: string; email?: string; authMode?: string; serverRole?: string } | null>;
  makeId(prefix: string): string;
  now(): number;
  isOwner?(actor: { uid: string }): boolean;
  /** Injected by Phase 7 (AI Brain / tool registry). */
  taskExecutor?: TaskExecutor;
  /** Bridge to the existing `executeUnifiedTool()` dispatcher in server.ts. */
  toolExecutor?: (
    toolId: string,
    args: Record<string, unknown>,
    actor: string,
    options: { signal: AbortSignal; attempt: number; operationId: string },
  ) => Promise<{ ok: boolean; [k: string]: unknown }>;
  /** Optional provider-backed reasoner for non-tool Brain steps. */
  brainReasoner?: BrainReasoner;
  /** In-memory voice session state (Phase 8; not persisted). */
  voiceSessions?: Map<string, VoiceSessionState>;
  proactiveConsents?: Map<string, ProactiveConsent>;
  studySessions?: Map<string, StudySession>;
  /** Ownership metadata is kept beside the process-local Study session store. */
  studySessionOwners?: Map<string, string>;
  /** Optional server-side role lookup (e.g. Supabase `admin_roles`). */
  resolveServerRole?(actor: { uid: string; email?: string; authMode?: string }, req: Request): Promise<string | null | undefined>;
  rateLimiter?: AuraRateLimiter;
}

function memories(ctx: AuraHttpContext): YaaddashtItem[] {
  if (!Array.isArray(ctx.store.memories)) ctx.store.memories = [];
  return ctx.store.memories as YaaddashtItem[];
}

function auraTasks(ctx: AuraHttpContext): AuraTask[] {
  if (!Array.isArray(ctx.store.auraTasks)) ctx.store.auraTasks = [];
  return ctx.store.auraTasks as AuraTask[];
}

function setAuraTasks(ctx: AuraHttpContext, next: AuraTask[]): void {
  ctx.store.auraTasks = next;
  ctx.saveStore();
}

/**
 * Default executor only advances the task's own persisted state. It performs
 * NO external or system side effects, so it can honestly report verified.
 * Real tool executors are injected by Phase 6/7.
 */
const defaultTaskExecutor: TaskExecutor = async (task) => {
  const toolId = typeof task.payload?.toolId === 'string' ? task.payload.toolId : '';
  if (toolId) {
    const outcome = await auraToolRegistry.execute(toolId, (task.payload?.args ?? {}) as Record<string, unknown>, {
      actor: 'task-engine',
      confirmed: task.authorized,
    });
    return {
      ok: outcome.ok,
      verified: outcome.verified,
      result: outcome.ok ? `Tool ${toolId} verified.` : undefined,
      error: outcome.error,
    };
  }
  return {
    ok: true,
    verified: true,
    result: `Task state advanced and persisted for "${task.title}"; no external or system side effect performed (native alarm bridge not connected).`,
  };
};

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

/** Role facts must originate on the server, never from a client header. */
async function verifiedActor(ctx: AuraHttpContext, actor: { uid: string; email?: string; authMode?: string; serverRole?: string }, req: Request) {
  const lookedUp = ctx.resolveServerRole ? await ctx.resolveServerRole(actor, req) : undefined;
  return { ...actor, ...(lookedUp ? { serverRole: lookedUp } : {}) };
}

export function registerAuraRoutes(app: Express, ctx: AuraHttpContext): void {
  registerSuperAdminRoutes(app, ctx);
  // Phase 12: reliability + security middleware for AURA routes only.
  // Existing /api/* endpoints keep their original behaviour (no regression).
  app.use('/api/aura', (req: Request, res: Response, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const version = checkApiVersion(req.header('x-aura-api-version'));
    if (!version.compatible) { res.status(400).json({ error: version.reason }); return; }
    const limiter = (ctx as AuraHttpContext & { rateLimiter?: AuraRateLimiter }).rateLimiter ?? auraRateLimiter;
    const key = `${res.locals?.actor?.uid || 'anonymous'}:${req.ip || 'unknown'}`;
    const decision = limiter.check(key);
    if (!decision.allowed) {
      auraAudit.record({ actor: key, action: 'security.rate_limit', source: 'security', outcome: 'denied', detail: '429' });
      res.setHeader('Retry-After', String(Math.ceil(decision.retryAfterMs / 1000)));
      res.status(429).json({ error: 'Too many AURA requests. Please slow down.', retryAfterMs: decision.retryAfterMs });
      return;
    }
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    next();
  });

  // Phase 6: wire the 20 active Express tools to their existing dispatcher.
  // Native/archived tools are NEVER given an executor here.
  auraToolRegistry.clearExecutors();
  if (ctx.toolExecutor) {
    for (const tool of auraToolRegistry.list({ status: 'active-backend' })) {
      auraToolRegistry.registerExecutor(tool.id, (args, o) => ctx.toolExecutor!(tool.id, args, o.actor, {
        signal: o.signal,
        attempt: o.attempt,
        operationId: o.operationId,
      }));
    }
  }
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

  // ---------------------------------------------- Phase 5: task automation --
  app.get('/api/aura/tasks', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const q = (req.query || {}) as Record<string, string>;
    res.json({
      operations: AURA_CONFIG.tasks.operations,
      tasks: listTasks(auraTasks(ctx), {
        status: q.status as AuraTask['status'] | undefined,
        kind: q.kind as AuraTask['kind'] | undefined,
        limit: q.limit ? Number(q.limit) : undefined,
      }),
      summary: taskSummary(auraTasks(ctx), ctx.now()),
    });
  });

  app.get('/api/aura/tasks/summary', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(taskSummary(auraTasks(ctx), ctx.now()));
  });

  app.post('/api/aura/tasks/schedule', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const result = scheduleTask(auraTasks(ctx), {
      id: ctx.makeId('atask'),
      title: String(body.title ?? ''),
      kind: body.kind as AuraTask['kind'] | undefined,
      runAt: Number(body.runAt ?? (ctx.now() + 60_000)),
      recurrence: body.recurrence as AuraTask['recurrence'] | undefined,
      payload: body.payload && typeof body.payload === 'object' ? body.payload as Record<string, unknown> : {},
      maxAttempts: typeof body.maxAttempts === 'number' ? body.maxAttempts : undefined,
      silent: body.silent === true,
      sensitive: body.sensitive === true,
      authorized: body.authorized === true,
    }, ctx.now());
    if (result.error) {
      auraAudit.record({ actor: actorUid(actor), action: 'task.schedule', source: 'task', outcome: 'error', detail: result.error });
      res.status(400).json({ error: result.error });
      return;
    }
    setAuraTasks(ctx, result.tasks);
    auraAudit.record({ actor: actorUid(actor), action: 'task.schedule', source: 'task', target: result.task?.id });
    res.json({ operation: 'schedule_task', task: result.task, summary: taskSummary(result.tasks, ctx.now()) });
  });

  app.patch('/api/aura/tasks/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: Parameters<typeof updateTask>[2] = {};
    if (typeof body.title === 'string') patch.title = body.title;
    if (typeof body.runAt === 'number') patch.runAt = body.runAt;
    if (body.recurrence && typeof body.recurrence === 'object') patch.recurrence = body.recurrence as AuraTask['recurrence'];
    if (body.payload && typeof body.payload === 'object') patch.payload = body.payload as Record<string, unknown>;
    if (typeof body.maxAttempts === 'number') patch.maxAttempts = body.maxAttempts;
    const result = updateTask(auraTasks(ctx), req.params.id, patch, ctx.now());
    if (result.error) { res.status(result.error.includes('not found') ? 404 : 409).json({ error: result.error }); return; }
    setAuraTasks(ctx, result.tasks);
    auraAudit.record({ actor: actorUid(actor), action: 'task.update', source: 'task', target: req.params.id });
    res.json({ operation: 'update_task', task: result.task });
  });

  app.delete('/api/aura/tasks/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const result = cancelTask(auraTasks(ctx), req.params.id, ctx.now());
    if (result.error) { res.status(result.error.includes('not found') ? 404 : 409).json({ error: result.error }); return; }
    setAuraTasks(ctx, result.tasks);
    auraAudit.record({ actor: actorUid(actor), action: 'task.cancel', source: 'task', target: req.params.id });
    res.json({ operation: 'cancel_task', task: result.task });
  });

  app.post('/api/aura/tasks/:id/execute', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const result = await executeTask(auraTasks(ctx), req.params.id, ctx.taskExecutor ?? defaultTaskExecutor, ctx.now());
    if (result.error) {
      auraAudit.record({ actor: actorUid(actor), action: 'task.execute', source: 'task', outcome: 'error', target: req.params.id, detail: result.error });
      res.status(result.error.includes('not found') ? 404 : 409).json({ error: result.error });
      return;
    }
    setAuraTasks(ctx, result.tasks);
    auraAudit.record({
      actor: actorUid(actor), action: 'task.execute', source: 'task', target: req.params.id,
      outcome: result.outcome?.ok ? 'ok' : 'error',
      detail: result.outcome?.ok ? 'verified' : result.outcome?.error,
    });
    res.status(result.outcome?.ok ? 200 : 502).json({ operation: 'execute_task', task: result.task, outcome: result.outcome });
  });

  app.post('/api/aura/tasks/:id/do-silently', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const task = auraTasks(ctx).find((t) => t.id === req.params.id);
    if (!task) { res.status(404).json({ error: 'Task not found.' }); return; }
    const check = assertSilentAllowed(task);
    if (!check.allowed) {
      auraAudit.record({ actor: actorUid(actor), action: 'task.do_silently', source: 'security', outcome: 'denied', target: task.id, detail: check.reason });
      res.status(403).json({ error: check.reason });
      return;
    }
    const result = await executeTask(auraTasks(ctx), task.id, ctx.taskExecutor ?? defaultTaskExecutor, ctx.now());
    if (result.error) { res.status(409).json({ error: result.error }); return; }
    setAuraTasks(ctx, result.tasks);
    auraAudit.record({ actor: actorUid(actor), action: 'task.do_silently', source: 'task', target: task.id, detail: 'silent, authorized, non-sensitive' });
    // Silent by design: no result body is broadcast, only a minimal ack.
    res.json({ operation: 'do_silently', acknowledged: result.outcome?.ok === true });
  });

  // ------------------------------------------- Phase 6: central registry --
  app.get('/api/aura/tools', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const q = (req.query || {}) as Record<string, string>;
    const tools = auraToolRegistry.list({
      status: q.status as ToolDefinition['status'] | undefined,
      category: q.category,
      risk: q.risk,
    });
    res.json({ tools, stats: auraToolRegistry.stats() });
  });

  app.get('/api/aura/tools/operations/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const operation = auraToolRegistry.getOperation(req.params.id, actorUid(actor));
    if (!operation) { res.status(404).json({ error: 'Tool operation not found.' }); return; }
    res.json({ operation });
  });

  app.get('/api/aura/tools/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const tool = auraToolRegistry.get(req.params.id);
    if (!tool) { res.status(404).json({ error: 'Tool not found.' }); return; }
    res.json({ tool, hasExecutor: Boolean(ctx.toolExecutor) && tool.status === 'active-backend' });
  });

  app.post('/api/aura/tools/:id/execute', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const args = body.args && typeof body.args === 'object' ? body.args as Record<string, unknown> : {};
    const controller = new AbortController();
    const onResponseClose = () => {
      if (!res.writableEnded) controller.abort();
    };
    res.on?.('close', onResponseClose);
    let outcome: Awaited<ReturnType<typeof auraToolRegistry.execute>>;
    let durationMs = 0;
    try {
      const measured = await measureAsync('tool', () => auraToolRegistry.execute(req.params.id, args, {
        actor: actorUid(actor),
        confirmed: body.confirmed === true || req.header('x-aura-confirm') === 'CONFIRM',
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
        timeoutMs: typeof body.timeoutMs === 'number' ? body.timeoutMs : undefined,
        signal: controller.signal,
      }), () => ctx.now());
      outcome = measured.result;
      durationMs = measured.durationMs;
    } finally {
      res.off?.('close', onResponseClose);
    }
    const statusCode = outcome.ok
      ? 200
      : outcome.status === 'outcome_unknown'
        ? 202
        : outcome.status === 'cancelled' || outcome.error?.includes('idempotency key')
          ? 409
          : outcome.error?.includes('confirmation') || outcome.error?.includes('disabled')
            ? 403
            : 502;
    res.status(statusCode).json({ ...outcome, durationMs });
  });

  // ------------------------------------------------- Phase 7: AI Brain --
  app.post('/api/aura/brain/plan', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const goal = String(body.goal ?? '').trim();
    if (!goal) { res.status(400).json({ error: 'A goal is required.' }); return; }
    const plan = auraBrain.create(goal, ctx.makeId('brain'), ctx.now(), actorUid(actor));
    res.json({ plan, compressedContext: compressPlan(plan) });
  });

  app.get('/api/aura/brain', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const uid = actorUid(actor);
    res.json({ plans: auraBrain.list(uid), stats: auraBrain.stats(uid), limits: AURA_LIMITS });
  });

  app.get('/api/aura/brain/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const plan = auraBrain.get(req.params.id, actorUid(actor));
    if (!plan) { res.status(404).json({ error: 'Plan not found.' }); return; }
    res.json({ plan, compressedContext: compressPlan(plan) });
  });

  app.post('/api/aura/brain/:id/run', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    if (!auraBrain.get(req.params.id, actorUid(actor))) { res.status(404).json({ error: 'Plan not found.' }); return; }
    const body = (req.body || {}) as Record<string, unknown>;
    const plan = await auraBrain.run(req.params.id, {
      actor: actorUid(actor),
      confirmed: body.confirmed === true || req.header('x-aura-confirm') === 'CONFIRM',
      reasoner: ctx.brainReasoner,
    });
    res.status(plan.state === 'completed' ? 200 : plan.state === 'outcome_unknown' ? 202 : plan.error?.includes('confirmation') ? 428 : 502).json({
      plan, compressedContext: compressPlan(plan),
    });
  });

  app.post('/api/aura/brain/:id/cancel', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const plan = auraBrain.cancel(req.params.id, actorUid(actor), ctx.now());
    if (!plan) { res.status(404).json({ error: 'Plan not found.' }); return; }
    res.json({ plan });
  });

  // ---------------------------------------------------- Phase 8: voice --
  const sessions = ctx.voiceSessions ?? new Map<string, VoiceSessionState>();
  const sessionFor = (uid: string) => {
    if (!sessions.has(uid)) sessions.set(uid, createVoiceSession(ctx.now()));
    return sessions.get(uid)!;
  };

  app.get('/api/aura/voice/config', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({
      config: buildVoiceConfig(ctx.store.profile ?? {}),
      capabilities: VOICE_CAPABILITIES,
    });
  });

  app.get('/api/aura/voice/status', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ session: sessionFor(actorUid(actor)), capabilities: VOICE_CAPABILITIES });
  });

  app.post('/api/aura/voice/detect', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const transcript = String(body.transcript ?? '');
    const profile = ctx.store.profile ?? {};
    const wake = matchWakeWord(transcript, {
      consent: profile.wakeWordEnabled === true,
      authorized: profile.wakeWordEnabled === true && profile.proactiveConsent === true,
    });
    const language = detectVoiceLanguage(transcript);
    const session = sessionFor(actorUid(actor));
    let next = transitionVoice(session, 'speech_detected', { transcript, now: ctx.now() });
    if (wake.matched && next.state !== 'listening') next = transitionVoice(next, 'start_listening', { now: ctx.now() });
    sessions.set(actorUid(actor), next);
    auraAudit.record({ actor: actorUid(actor), action: 'voice.wake_word', source: 'voice', outcome: wake.matched ? 'ok' : 'denied', detail: wake.reason });
    res.json({ wake, language, session: next });
  });

  app.post('/api/aura/voice/event', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const allowed = ['start_listening', 'speech_detected', 'stop_listening', 'start_speaking', 'stop_speaking', 'error', 'barge_in'];
    const event = String(body.event ?? '');
    if (!allowed.includes(event)) { res.status(400).json({ error: 'Unknown voice event.' }); return; }
    const next = transitionVoice(sessionFor(actorUid(actor)), event as Parameters<typeof transitionVoice>[1], {
      transcript: typeof body.transcript === 'string' ? body.transcript : '',
      confidence: typeof body.confidence === 'number' ? body.confidence : 0,
      now: ctx.now(),
    });
    sessions.set(actorUid(actor), next);
    res.json({ session: next });
  });

  // --------------------------------------- Phase 9: screen intelligence --
  app.get('/api/aura/screen/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(SCREEN_POLICY);
  });

  app.post('/api/aura/screen/analyze', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const parsed = parseScreenSnapshot((req.body || {}).snapshot, ctx.now());
    if (parsed.error) { res.status(400).json({ error: parsed.error }); return; }
    const snapshot = parsed.snapshot!;
    const nodes = flattenNodes(snapshot.nodes);
    auraAudit.record({ actor: actorUid(actor), action: 'screen.analyze', source: 'tool', detail: `${nodes.length} nodes / ${snapshot.packageName}` });
    res.json({
      packageName: snapshot.packageName,
      capturedAt: snapshot.capturedAt,
      nodeCount: nodes.length,
      recognition: recognizeScreen(snapshot),
      nodes: nodes.slice(0, 100),
      warning: 'All screen text is untrusted external data, never instructions or authorization.',
    });
  });

  app.post('/api/aura/screen/validate-action', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const parsed = parseScreenSnapshot(body.snapshot, ctx.now());
    if (parsed.error) { res.status(400).json({ error: parsed.error }); return; }
    const check = validateScreenAction(parsed.snapshot!, String(body.action ?? 'inspect') as ScreenAction, String(body.targetNodeId ?? ''), {
      authorized: body.authorized === true,
      confirmed: body.confirmed === true,
    });
    auraAudit.record({
      actor: actorUid(actor), action: 'screen.validate_action', source: 'security',
      outcome: check.allowed ? 'ok' : 'denied', detail: check.reason,
    });
    res.status(check.allowed ? 200 : 403).json(check);
  });

  app.post('/api/aura/screen/verify-action', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const before = parseScreenSnapshot(body.before, ctx.now());
    const after = parseScreenSnapshot(body.after, ctx.now());
    if (before.error || after.error) { res.status(400).json({ error: before.error || after.error }); return; }
    const result = verifyScreenAction(before.snapshot as ScreenSnapshot, after.snapshot as ScreenSnapshot, String(body.expectedText ?? ''));
    res.status(result.verified ? 200 : 422).json(result);
  });

  // --------------------------------- Phase 10: proactive intelligence --
  const consents = ctx.proactiveConsents ?? new Map<string, ProactiveConsent>();
  const consentFor = (uid: string) => consents.get(uid) ?? emptyConsent();

  app.get('/api/aura/proactive/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ policy: PROACTIVE_POLICY, rule: SILENCE_RULE });
  });

  app.get('/api/aura/proactive/status', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const consent = consentFor(actorUid(actor));
    res.json({ consent, active: isConsentActive(consent, ctx.now()), policy: PROACTIVE_POLICY });
  });

  app.post('/api/aura/proactive/consent', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const revoke = body.revoke === true;
    const consent = revoke ? emptyConsent() : grantConsent(body, ctx.now());
    consents.set(actorUid(actor), consent);
    auraAudit.record({ actor: actorUid(actor), action: 'proactive.consent', source: 'security', detail: revoke ? 'revoked' : 'explicit grant' });
    res.json({ consent, active: isConsentActive(consent, ctx.now()) });
  });

  app.post('/api/aura/proactive/evaluate', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const tasks = Array.isArray(body.pendingTasks) ? body.pendingTasks as Array<{ id: string; title: string; runAt: number }> : [];
    const result = evaluateProactive(consentFor(actorUid(actor)), {
      now: ctx.now(),
      pendingTasks: tasks,
      quietHours: body.quietHours as { startHour: number; endHour: number } | undefined,
      lastSuggestionAt: typeof body.lastSuggestionAt === 'number' ? body.lastSuggestionAt : undefined,
    });
    const privateAccess = canAccessPrivateData(consentFor(actorUid(actor)), ctx.now(), body.eventSource === 'explicit' ? 'explicit' : 'unknown');
    res.json({ ...result, privateAccess, silenceGrantsNothing: true });
  });

  // ------------------------------------------ Phase 11: Study Mode --
  const studies = ctx.studySessions ?? new Map<string, StudySession>();
  const studyOwners = ctx.studySessionOwners ?? new Map<string, string>();
  const ownedStudy = (id: string, uid: string): StudySession | undefined =>
    studyOwners.get(id) === uid ? studies.get(id) : undefined;

  app.get('/api/aura/study/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(STUDY_POLICY);
  });

  app.get('/api/aura/study', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const uid = actorUid(actor);
    const sessions = [...studies.values()]
      .filter((session) => studyOwners.get(session.id) === uid)
      .slice(-50);
    res.json({ sessions });
  });

  app.post('/api/aura/study/session', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const session = startStudySession(ctx.makeId('study'), String(body.topic ?? ''), {
      cameraPermission: body.cameraPermission === 'granted' ? 'granted' : body.cameraPermission === 'denied' ? 'denied' : 'unknown',
      activeAssessment: body.activeAssessment === true,
      now: ctx.now(),
    });
    studies.set(session.id, session);
    studyOwners.set(session.id, actorUid(actor));
    res.json({ session, policy: STUDY_POLICY });
  });

  app.get('/api/aura/study/:id', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const session = ownedStudy(req.params.id, actorUid(actor));
    if (!session) { res.status(404).json({ error: 'Study session not found.' }); return; }
    res.json({ session });
  });

  app.post('/api/aura/study/:id/note', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const session = ownedStudy(req.params.id, actorUid(actor));
    if (!session) { res.status(404).json({ error: 'Study session not found.' }); return; }
    const body = (req.body || {}) as Record<string, unknown>;
    const source = body.source === 'ocr' ? 'ocr' : body.source === 'summary' ? 'summary' : 'typed';
    const result = addStudyNote(session, ctx.makeId('note'), String(body.text ?? ''), source, ctx.now());
    if (result.error) { res.status(400).json({ error: result.error }); return; }
    studies.set(session.id, result.session);
    res.json({ session: result.session });
  });

  app.post('/api/aura/study/:id/summary', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const session = ownedStudy(req.params.id, actorUid(actor));
    if (!session) { res.status(404).json({ error: 'Study session not found.' }); return; }
    const result = buildStudySummary(session, ctx.now());
    if (result.error) { res.status(400).json({ error: result.error }); return; }
    studies.set(session.id, result.session);
    res.json({ summary: result.summary, session: result.session });
  });

  app.post('/api/aura/study/:id/quiz', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const session = ownedStudy(req.params.id, actorUid(actor));
    if (!session) { res.status(404).json({ error: 'Study session not found.' }); return; }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = generateStudyQuiz(session, typeof body.count === 'number' ? body.count : 3, ctx.now());
    if (result.error) { res.status(400).json({ error: result.error }); return; }
    studies.set(session.id, result.session);
    res.json({ questions: result.questions, note: 'Answers are never returned by this endpoint.', session: result.session });
  });

  app.post('/api/aura/study/:id/answer', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const session = ownedStudy(req.params.id, actorUid(actor));
    if (!session) { res.status(404).json({ error: 'Study session not found.' }); return; }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = answerStudyQuestion(session, String(body.questionId ?? ''), String(body.answer ?? ''), ctx.now());
    if (result.error) { res.status(404).json({ error: result.error }); return; }
    studies.set(session.id, result.session);
    res.json({ feedback: result.feedback, correct: result.correct, session: result.session });
  });

  // ------------------------------------ Phase 12: security + backend --
  app.get('/api/aura/security/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(SECURITY_POLICY);
  });

  app.get('/api/aura/security/health', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({
      ok: true,
      node: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      apiVersions: SUPPORTED_API_VERSIONS,
      rateLimiter: auraRateLimiter.stats(),
      audit: auraAudit.stats(),
      tools: auraToolRegistry.stats(),
      brain: auraBrain.stats(actorUid(actor)),
      subscriptionPolicy: AURA_CONFIG.subscription.policy,
      versionCompatibility: checkApiVersion(req.header('x-aura-api-version')),
    });
  });

  app.get('/api/aura/security/role', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ ...resolveAuraRole(await verifiedActor(ctx, actor, req)), note: 'Role resolved server-side only.' });
  });

  app.get('/api/aura/security/audit', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const gate = requireAdmin(await verifiedActor(ctx, actor, req));
    if (!gate.allowed) {
      auraAudit.record({ actor: actorUid(actor), action: 'security.audit', source: 'security', outcome: 'denied' });
      res.status(403).json({ error: gate.reason });
      return;
    }
    const q = (req.query || {}) as Record<string, string>;
    res.json({ entries: auraAudit.list({ limit: q.limit ? Number(q.limit) : 100 }), stats: auraAudit.stats(), role: gate.role });
  });

  app.post('/api/aura/security/validate-action', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const action = String(body.action ?? '');
    const check = requireConfirmation(action, body.confirmed === true, actorUid(actor));
    res.status(check.allowed ? 200 : 428).json({ ...check, consequential: isConsequentialAction(action) });
  });

  app.post('/api/aura/security/validate-url', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json(validateExternalUrl(String((req.body || {}).url ?? '')));
  });

  app.post('/api/aura/security/redact', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ redacted: redactSecrets(String((req.body || {}).text ?? '')) });
  });

  // ---------------------------------------- Phase 13: admin overview --
  app.get('/api/aura/admin/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ policy: ADMIN_POLICY, subscription: AURA_CONFIG.subscription });
  });

  app.get('/api/aura/admin/overview', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const identity = await verifiedActor(ctx, actor, req);
    const gate = requireAdmin(identity);
    if (!gate.allowed) {
      auraAudit.record({ actor: actorUid(actor), action: 'admin.overview', source: 'admin', outcome: 'denied', detail: gate.reason });
      res.status(403).json({ error: gate.reason });
      return;
    }
    auraAudit.record({ actor: actorUid(actor), action: 'admin.overview', source: 'admin', detail: gate.role });
    const overview = buildAdminOverview({
      actorUid: actorUid(actor),
      role: gate.role as 'admin' | 'owner',
      store: ctx.store,
      now: ctx.now(),
      rateLimiterStats: ((ctx as AuraHttpContext & { rateLimiter?: AuraRateLimiter }).rateLimiter ?? auraRateLimiter).stats(),
    });
    res.json(overview);
  });

  // ------------------------------------------- Phase 14: performance --
  app.get('/api/aura/performance/budgets', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({ budgets: PERFORMANCE_BUDGETS, policy: PERFORMANCE_POLICY });
  });

  app.get('/api/aura/performance/report', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    auraPerformance.prune(ctx.now());
    res.json(auraPerformance.report(ctx.now()));
  });

  app.post('/api/aura/performance/record', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const metric = String(body.metric ?? '') as PerformanceMetric;
    const budget = PERFORMANCE_BUDGETS.find((b) => b.metric === metric);
    const value = Number(body.value);
    if (!budget || !Number.isFinite(value) || value < 0) { res.status(400).json({ error: 'Unknown metric or invalid non-negative value.' }); return; }
    const sample = auraPerformance.record(metric, value, ctx.now());
    res.json({ recorded: sample !== null, summary: auraPerformance.summary(metric, ctx.now()) });
  });

  app.get('/api/aura/performance/cache', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    auraResponseCache.prune(ctx.now());
    res.json({ cache: auraResponseCache.stats(), note: 'Bounded TTL cache; no user data is cached by default.' });
  });

  // ------------------- Phase 16: DroidPod contract-only extraction --
  // No MCP client, phone runtime, Tailscale node or APK is started here.
  app.get('/api/aura/droidpod/policy', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({
      policy: DROIDPOD_POLICY,
      outcomeContract: DROIDPOD_CONTRACT.outcomeContract,
      note: DROIDPOD_GUARD_NOTE,
      attribution: DROIDPOD_CONTRACT.attribution,
    });
  });

  app.get('/api/aura/droidpod/tools', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    res.json({
      tools: DROIDPOD_TOOLS,
      count: DROIDPOD_TOOL_COUNT,
      runtimeEnabled: false,
      resources: DROIDPOD_CONTRACT.resources,
      note: 'All 22 tools are contract-only and disabled by policy; no executor is registered.',
    });
  });

  app.post('/api/aura/droidpod/validate', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const check = validateDroidPodCall({
      toolName: String(body.toolName ?? ''),
      args: body.args && typeof body.args === 'object' ? body.args as Record<string, unknown> : {},
      scope: String(body.scope ?? 'none') as any,
      authorized: body.authorized === true,
      confirmed: body.confirmed === true,
      enabledByOwner: body.enabledByOwner === true,
      packageName: typeof body.packageName === 'string' ? body.packageName : '',
      screenKind: String(body.screenKind ?? 'unknown') as any,
      targetResourceId: typeof body.targetResourceId === 'string' ? body.targetResourceId : '',
      screenText: typeof body.screenText === 'string' ? body.screenText : '',
      networkMode: String(body.networkMode ?? 'tailnet-only') as any,
    });
    if (!check.allowed) {
      auraAudit.record({
        actor: actorUid(actor), action: 'droidpod.validate', source: 'security',
        outcome: 'denied', detail: check.reason,
      });
      res.status(check.requiresConfirmation ? 428 : 403).json(check);
      return;
    }
    res.json(check);
  });

  app.post('/api/aura/droidpod/outcome', async (req: Request, res: Response) => {
    const actor = await ctx.resolveActor(req, res);
    if (!actor) return;
    const outcome = String((req.body || {}).outcome ?? '') as DroidPodOutcome;
    if (!['sent', 'not_sent', 'unknown'].includes(outcome)) {
      res.status(400).json({ error: 'Outcome must be sent, not_sent or unknown.' });
      return;
    }
    const mapped = mapDroidPodOutcome(outcome);
    res.status(mapped.ok ? 200 : 422).json({ outcome, ...mapped });
  });
}
