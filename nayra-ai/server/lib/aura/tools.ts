/**
 * AURA AI central tool registry (Phase 6).
 *
 * Source-derived catalog of 91 tool IDs from the preserved JARVIS engine plus
 * the 20 active Express declarations. Every tool carries its source, category,
 * permissions, schemas, error handling, security and verification status.
 *
 * HARD RULE: a tool is never reported successful unless its executor returns
 * `{ ok: true }`. `native-archived` and `disabled-by-policy` tools cannot be
 * executed at all — they are audited and preserved, not silently faked.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AURA_LIMITS } from './config';
import { auraAudit } from './audit';
import { redactSecrets } from './security';

export type ToolStatus = 'active-backend' | 'native-archived' | 'disabled-by-policy';

export interface ToolDefinition {
  id: string;
  function: string;
  category: string;
  source: string;
  sourceOccurrences: number;
  status: ToolStatus;
  executor: string;
  dependencies: string[];
  permissions: string[];
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  errorHandling: string;
  security: { externalContent: string; requiresConfirmation: boolean; risk: string; notes: string };
  verification: string;
}

export interface ToolCatalogFile {
  schemaVersion: number;
  total: number;
  tools: ToolDefinition[];
}

const here = path.dirname(fileURLToPath(import.meta.url));

export function loadToolCatalog(filePath = path.join(here, 'tool-catalog.json')): ToolCatalogFile {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as ToolCatalogFile;
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.tools) || parsed.tools.length < 60) {
    throw new Error('Invalid AURA tool catalog');
  }
  return parsed;
}

export interface ToolOutcome {
  ok: boolean;
  result?: unknown;
  error?: string;
  retryable?: boolean;
  verified?: boolean;
  /** Executors should set this when they can positively identify cancellation or an unknown remote outcome. */
  status?: 'completed' | 'failed' | 'cancelled' | 'unknown';
}

export type ToolOperationStatus = 'running' | 'succeeded' | 'failed' | 'cancelled' | 'outcome_unknown';

export type ToolExecutor = (
  args: Record<string, unknown>,
  opts: { actor: string; toolId: string; signal: AbortSignal; attempt: number; operationId: string },
) => Promise<ToolOutcome> | ToolOutcome;

export interface ToolExecutionOptions {
  actor: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  idempotencyKey?: string;
  confirmed?: boolean;
  maxRetries?: number;
  now?: number;
}

export interface ToolResult {
  ok: boolean;
  toolId: string;
  operationId: string;
  status: ToolOperationStatus;
  result?: unknown;
  error?: string;
  attempts: number;
  durationMs: number;
  cached: boolean;
  verified: boolean;
}

export interface ToolOperationSnapshot {
  operationId: string;
  toolId: string;
  status: ToolOperationStatus;
  startedAt: number;
  updatedAt: number;
  result?: ToolResult;
}

interface StoredToolOperation extends ToolOperationSnapshot {
  actor: string;
}

interface CachedIdempotencyResult {
  fingerprint: string;
  expiresAt: number;
  result: ToolResult;
}

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60_000;
const OPERATION_TTL_MS = 60 * 60_000;
const MAX_IDEMPOTENCY_ENTRIES = 500;
const MAX_OPERATION_ENTRIES = 500;
const MAX_ACTIVE_OPERATIONS = 100;
const ABORT_GRACE_MS = 200;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isToolOutcome(value: unknown): value is ToolOutcome {
  if (!isPlainObject(value) || typeof value.ok !== 'boolean') return false;
  const status = value.status;
  return status === undefined ||
    (typeof status === 'string' && ['completed', 'failed', 'cancelled', 'unknown'].includes(status));
}

function canonicalJson(value: unknown, depth = 0): string {
  if (depth > 64) throw new Error('Tool arguments exceed the canonicalization depth limit.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item, depth + 1)).join(',')}]`;
  if (isPlainObject(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`).join(',')}}`;
  }
  throw new Error('Tool arguments must contain JSON values only.');
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeToolError(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? 'Execution failed.');
  return redactSecrets(raw).replace(/[\r\n\t]+/g, ' ').slice(0, 300) || 'Execution failed.';
}

export class AuraToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly executors = new Map<string, ToolExecutor>();
  private readonly idempotency = new Map<string, CachedIdempotencyResult>();
  private readonly inFlight = new Map<string, { fingerprint: string; promise: Promise<ToolResult> }>();
  private readonly operations = new Map<string, StoredToolOperation>();
  /** Includes executors still settling after their public operation became outcome_unknown. */
  private readonly activeExecutors = new Map<string, number>();

  constructor(catalog: ToolCatalogFile) {
    for (const tool of catalog.tools) {
      if (this.tools.has(tool.id)) throw new Error(`Duplicate tool id: ${tool.id}`);
      this.tools.set(tool.id, Object.freeze(tool));
    }
  }

  get(id: string): ToolDefinition | undefined { return this.tools.get(id); }

  list(filter: { status?: ToolStatus; category?: string; risk?: string } = {}): ToolDefinition[] {
    return [...this.tools.values()]
      .filter((t) => !filter.status || t.status === filter.status)
      .filter((t) => !filter.category || t.category === filter.category)
      .filter((t) => !filter.risk || t.security.risk === filter.risk);
  }

  stats(): { total: number; byStatus: Record<string, number>; byCategory: Record<string, number>; executors: number; highRisk: number } {
    const byStatus: Record<string, number> = {};
    const byCategory: Record<string, number> = {};
    for (const t of this.tools.values()) {
      byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
      byCategory[t.category] = (byCategory[t.category] ?? 0) + 1;
    }
    return {
      total: this.tools.size,
      byStatus,
      byCategory,
      executors: this.executors.size,
      highRisk: [...this.tools.values()].filter((t) => t.security.risk === 'high').length,
    };
  }

  registerExecutor(id: string, executor: ToolExecutor): void {
    const tool = this.tools.get(id);
    if (!tool) throw new Error(`Unknown tool id: ${id}`);
    if (tool.status !== 'active-backend') throw new Error(`Tool ${id} has no active backend executor (${tool.status}).`);
    this.executors.set(id, executor);
  }

  /** Validation happens BEFORE any side effect. Returns a human-readable error. */
  validate(id: string, args: unknown, opts: ToolExecutionOptions): string | null {
    const tool = this.tools.get(id);
    if (!tool) return 'Unknown tool id.';
    if (tool.status === 'disabled-by-policy') return 'This social/call action is disabled by policy.';
    if (tool.status === 'native-archived') return 'This tool exists in the preserved JARVIS engine but is not integrated or verified in the active app.';
    if (!this.executors.has(id)) return 'No verified executor is registered for this tool.';
    if (typeof opts.actor !== 'string' || !opts.actor.trim()) return 'An authenticated actor is required.';
    if (opts.idempotencyKey !== undefined && (typeof opts.idempotencyKey !== 'string' || opts.idempotencyKey.trim().length > 128)) {
      return 'Idempotency keys must be between 1 and 128 characters.';
    }
    if (!isPlainObject(args)) return 'Tool arguments must be a JSON object.';
    try {
      if (Buffer.byteLength(JSON.stringify(args)) > 64_000) return 'Tool arguments exceed the 64 KB limit.';
    } catch {
      return 'Tool arguments must be valid JSON.';
    }
    if (tool.security.requiresConfirmation && opts.confirmed !== true) return 'Explicit confirmation is required for this consequential tool.';
    return null;
  }

  private pruneIdempotency(now: number): void {
    for (const [key, entry] of this.idempotency) {
      if (entry.expiresAt <= now) this.idempotency.delete(key);
    }
    while (this.idempotency.size > MAX_IDEMPOTENCY_ENTRIES) {
      const oldest = this.idempotency.keys().next().value;
      if (oldest === undefined) break;
      this.idempotency.delete(oldest);
    }
  }

  private pruneOperations(now: number): void {
    for (const [id, operation] of this.operations) {
      if (operation.status !== 'running' && now - operation.updatedAt > OPERATION_TTL_MS) this.operations.delete(id);
    }
    while (this.operations.size > MAX_OPERATION_ENTRIES) {
      const oldestCompleted = [...this.operations.entries()].find(([, operation]) => operation.status !== 'running');
      if (!oldestCompleted) break;
      this.operations.delete(oldestCompleted[0]);
    }
  }

  private scopedIdempotencyKey(actor: string, toolId: string, key: string): string {
    return sha256(JSON.stringify([actor, toolId, key]));
  }

  private saveIdempotency(key: string | undefined, fingerprint: string | undefined, result: ToolResult, now = Date.now()): void {
    if (!key || !fingerprint) return;
    this.idempotency.delete(key);
    this.idempotency.set(key, { fingerprint, expiresAt: now + IDEMPOTENCY_TTL_MS, result });
    this.pruneIdempotency(now);
  }

  private recordOperation(actor: string, result: ToolResult, startedAt: number): void {
    const existing = this.operations.get(result.operationId);
    this.operations.set(result.operationId, {
      operationId: result.operationId,
      actor,
      toolId: result.toolId,
      status: result.status,
      startedAt: existing?.startedAt ?? startedAt,
      updatedAt: Date.now(),
      result,
    });
    this.pruneOperations(Date.now());
  }

  /** Returns operation state only to the actor that started it. */
  getOperation(operationId: string, actor: string): ToolOperationSnapshot | undefined {
    const operation = this.operations.get(operationId);
    if (!operation || operation.actor !== actor) return undefined;
    return {
      operationId: operation.operationId,
      toolId: operation.toolId,
      status: operation.status,
      startedAt: operation.startedAt,
      updatedAt: operation.updatedAt,
      ...(operation.result ? { result: { ...operation.result } } : {}),
    };
  }

  async execute(id: string, args: Record<string, unknown>, opts: ToolExecutionOptions): Promise<ToolResult> {
    const started = Date.now();
    const actor = String(opts.actor || '').trim();
    const operationId = crypto.randomUUID();
    const validationError = this.validate(id, args, { ...opts, actor });
    const failure = (error: string, status: ToolOperationStatus = 'failed'): ToolResult => ({
      ok: false,
      toolId: id,
      operationId,
      status,
      error: safeToolError(error),
      attempts: 0,
      durationMs: Math.max(0, Date.now() - started),
      cached: false,
      verified: false,
    });

    if (validationError) {
      auraAudit.record({ actor: actor || 'anonymous', action: `tool.${id}`, source: 'tool', outcome: 'denied', target: id, detail: validationError });
      return failure(validationError);
    }

    let canonicalArgs: string;
    try {
      canonicalArgs = canonicalJson(args);
    } catch (error) {
      return failure(safeToolError(error));
    }
    const fingerprint = sha256(canonicalArgs);
    const rawKey = opts.idempotencyKey?.trim();
    if (rawKey === '') return failure('Idempotency keys must be between 1 and 128 characters.');
    const cacheKey = rawKey ? this.scopedIdempotencyKey(actor, id, rawKey) : undefined;
    const cacheNow = opts.now ?? Date.now();
    this.pruneIdempotency(cacheNow);
    this.pruneOperations(Date.now());

    if (cacheKey) {
      const cached = this.idempotency.get(cacheKey);
      if (cached) {
        if (cached.fingerprint !== fingerprint) {
          auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'denied', target: id, detail: 'idempotency key fingerprint conflict' });
          return failure('Idempotency key was already used with different arguments. Use a new key for a different operation.');
        }
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', target: id, detail: 'duplicate suppressed by actor/tool/idempotency key' });
        return { ...cached.result, cached: true };
      }
      const active = this.inFlight.get(cacheKey);
      if (active) {
        if (active.fingerprint !== fingerprint) {
          auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'denied', target: id, detail: 'in-flight idempotency key fingerprint conflict' });
          return failure('Idempotency key is already executing a different request.');
        }
        const result = await active.promise;
        return { ...result, cached: true };
      }
    }

    if (this.activeExecutors.size >= MAX_ACTIVE_OPERATIONS) return failure('Too many tool operations are currently running. Try again later.');

    const timeoutMs = Math.max(100, Math.min(120_000, opts.timeoutMs ?? AURA_LIMITS.toolTimeoutMs));
    const attemptsLimit = Math.max(0, Math.min(5, opts.maxRetries ?? AURA_LIMITS.toolMaxRetries));
    const pending = this.runOperation(id, args, opts, operationId, started, timeoutMs, attemptsLimit, cacheKey, fingerprint, cacheNow);
    if (cacheKey) this.inFlight.set(cacheKey, { fingerprint, promise: pending });
    try {
      const result = await pending;
      const recorded = this.operations.get(operationId)?.result || result;
      this.saveIdempotency(cacheKey, fingerprint, recorded, cacheNow);
      return recorded;
    } finally {
      if (cacheKey && this.inFlight.get(cacheKey)?.promise === pending) this.inFlight.delete(cacheKey);
    }
  }

  private async runOperation(
    id: string,
    args: Record<string, unknown>,
    opts: ToolExecutionOptions,
    operationId: string,
    started: number,
    timeoutMs: number,
    attemptsLimit: number,
    cacheKey: string | undefined,
    fingerprint: string | undefined,
    cacheNow: number,
  ): Promise<ToolResult> {
    const executor = this.executors.get(id)!;
    const controller = new AbortController();
    const actor = opts.actor.trim();
    let attempts = 0;
    const initial: ToolResult = {
      ok: false,
      toolId: id,
      operationId,
      status: 'running',
      attempts,
      durationMs: 0,
      cached: false,
      verified: false,
    };
    this.recordOperation(actor, initial, started);

    const finish = (result: ToolResult): ToolResult => {
      this.recordOperation(actor, result, started);
      if (result.status !== 'running') this.saveIdempotency(cacheKey, fingerprint, result, cacheNow);
      return result;
    };
    const resultForOutcome = (outcome: ToolOutcome, attempt: number, forcedUnknown = false): ToolResult => {
      const durationMs = Math.max(0, Date.now() - started);
      if (forcedUnknown || outcome.status === 'unknown' || (outcome.status === 'completed' && !outcome.ok)) {
        return {
          ok: false, toolId: id, operationId, status: 'outcome_unknown',
          error: outcome.status === 'completed' && !outcome.ok
            ? 'The executor reported completion without a verified success result; its external outcome is unknown. Check operation status before retrying.'
            : 'The operation may still have completed; its external outcome is unknown. Check operation status before retrying.',
          attempts: attempt, durationMs, cached: false, verified: false,
        };
      }
      if (outcome.status === 'cancelled') {
        return { ok: false, toolId: id, operationId, status: 'cancelled', error: safeToolError(outcome.error || 'Tool execution was cancelled.'), attempts: attempt, durationMs, cached: false, verified: false };
      }
      if (outcome.status !== 'failed' && outcome.ok) {
        return {
          ok: true, toolId: id, operationId, status: 'succeeded',
          ...(outcome.result !== undefined ? { result: outcome.result } : {}),
          attempts: attempt, durationMs, cached: false,
          verified: outcome.verified === true || outcome.ok === true,
        };
      }
      return {
        ok: false, toolId: id, operationId, status: 'failed',
        error: safeToolError(outcome.error || (outcome.status === 'failed' ? 'Executor reported a failed outcome.' : 'Execution failed without a reason.')),
        attempts: attempt, durationMs, cached: false, verified: false,
      };
    };
    const isVerifiedSuccess = (outcome: ToolOutcome): boolean =>
      outcome.ok && outcome.status !== 'unknown' && outcome.status !== 'cancelled' && outcome.status !== 'failed';

    const settleLateOperation = (settled: { kind: 'outcome'; outcome: ToolOutcome } | { kind: 'throw'; error: unknown }, attempt: number) => {
      let finalResult: ToolResult;
      if (settled.kind === 'throw') {
        finalResult = resultForOutcome({ ok: false, error: safeToolError(settled.error), status: 'unknown' }, attempt);
      } else if (!isToolOutcome(settled.outcome)) {
        finalResult = resultForOutcome({ ok: false, error: 'Executor returned no valid verification result.', status: 'unknown' }, attempt);
      } else {
        finalResult = resultForOutcome(settled.outcome, attempt);
      }
      this.recordOperation(actor, finalResult, started);
      this.saveIdempotency(cacheKey, fingerprint, finalResult);
      auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', target: operationId, outcome: finalResult.ok ? 'ok' : 'error', detail: `late executor settlement: ${finalResult.status}` });
    };

    for (let attempt = 1; attempt <= attemptsLimit + 1; attempt++) {
      attempts = attempt;
      if (opts.signal?.aborted) {
        const result = { ok: false, toolId: id, operationId, status: 'cancelled' as const, error: 'Tool execution was cancelled before the executor started.', attempts: attempt - 1, durationMs: Math.max(0, Date.now() - started), cached: false, verified: false };
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'cancelled before executor start' });
        return finish(result);
      }

      const executorPromise: Promise<{ kind: 'outcome'; outcome: ToolOutcome } | { kind: 'throw'; error: unknown }> = Promise.resolve()
        .then(() => executor(args, { actor, toolId: id, signal: controller.signal, attempt, operationId }))
        .then((outcome) => ({ kind: 'outcome' as const, outcome }), (error: unknown) => ({ kind: 'throw' as const, error }));
      this.activeExecutors.set(operationId, (this.activeExecutors.get(operationId) || 0) + 1);
      void executorPromise.then(() => {
        const remaining = (this.activeExecutors.get(operationId) || 1) - 1;
        if (remaining <= 0) this.activeExecutors.delete(operationId);
        else this.activeExecutors.set(operationId, remaining);
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      let abortListener: (() => void) | undefined;
      const timeoutPromise = new Promise<{ kind: 'timeout' }>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs);
      });
      const abortPromise = opts.signal
        ? new Promise<{ kind: 'abort' }>((resolve) => {
            abortListener = () => resolve({ kind: 'abort' });
            if (opts.signal!.aborted) abortListener();
            else opts.signal!.addEventListener('abort', abortListener, { once: true });
          })
        : new Promise<{ kind: 'abort' }>(() => {});

      const first = await Promise.race([executorPromise, timeoutPromise, abortPromise]);
      if (timer) clearTimeout(timer);
      if (abortListener) opts.signal?.removeEventListener('abort', abortListener);

      if (first.kind === 'timeout' || first.kind === 'abort') {
        controller.abort();
        const wasTimeout = first.kind === 'timeout';
        const settledDuringGrace = await Promise.race([
          executorPromise,
          new Promise<{ kind: 'grace_timeout' }>((resolve) => setTimeout(() => resolve({ kind: 'grace_timeout' }), ABORT_GRACE_MS)),
        ]);
        if (settledDuringGrace.kind !== 'grace_timeout') {
          if (settledDuringGrace.kind === 'outcome' && !isToolOutcome(settledDuringGrace.outcome)) {
            settleLateOperation(settledDuringGrace, attempt);
            const result = this.operations.get(operationId)?.result;
            if (result) return result;
          }
          if (
            settledDuringGrace.kind === 'outcome' &&
            (settledDuringGrace.outcome.status === 'unknown' ||
              (settledDuringGrace.outcome.status === 'completed' && !settledDuringGrace.outcome.ok))
          ) {
            settleLateOperation(settledDuringGrace, attempt);
            const result = this.operations.get(operationId)?.result;
            if (result) return result;
          }
          if (settledDuringGrace.kind === 'outcome' && settledDuringGrace.outcome.status === 'cancelled') {
            const result = resultForOutcome(settledDuringGrace.outcome, attempt);
            auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'executor confirmed cancellation' });
            return finish(result);
          }
          if (settledDuringGrace.kind === 'outcome' && settledDuringGrace.outcome.status === 'failed') {
            const result = resultForOutcome(settledDuringGrace.outcome, attempt);
            auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: result.error || 'executor reported failure after abort' });
            return finish(result);
          }
          if (settledDuringGrace.kind === 'outcome' && isVerifiedSuccess(settledDuringGrace.outcome)) {
            const result = resultForOutcome(settledDuringGrace.outcome, attempt);
            auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', target: id, detail: `completed during ${wasTimeout ? 'timeout' : 'cancellation'} handling` });
            return finish(result);
          }
          settleLateOperation(settledDuringGrace, attempt);
          const result = this.operations.get(operationId)?.result;
          if (result) return result;
        }

        const unknown: ToolResult = {
          ok: false, toolId: id, operationId, status: 'outcome_unknown',
          error: wasTimeout
            ? `Tool timed out after ${timeoutMs} ms. The executor was asked to cancel, but its external outcome is unknown; check operation status before retrying.`
            : 'Cancellation was requested, but the executor did not confirm that the external operation stopped. Its outcome is unknown.',
          attempts: attempt, durationMs: Math.max(0, Date.now() - started), cached: false, verified: false,
        };
        const result = finish(unknown);
        void executorPromise.then((settled) => settleLateOperation(settled, attempt));
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: result.error || 'outcome_unknown' });
        return result;
      }

      if (first.kind === 'throw') {
        const result = resultForOutcome({ ok: false, error: safeToolError(first.error), status: 'unknown' }, attempt);
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'executor threw; outcome unknown' });
        return finish(result);
      }

      const outcome = first.outcome;
      if (!isToolOutcome(outcome)) {
        const result = resultForOutcome({ ok: false, error: 'Executor returned no valid verification result.', status: 'unknown' }, attempt);
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'missing executor outcome' });
        return finish(result);
      }
      if (outcome.status === 'unknown' || (outcome.status === 'completed' && !outcome.ok)) {
        const result = resultForOutcome(outcome, attempt);
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'executor returned an unknown or unverifiable outcome' });
        return finish(result);
      }
      if (outcome.status === 'cancelled') {
        const result = resultForOutcome(outcome, attempt);
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'executor returned cancelled' });
        return finish(result);
      }
      if (isVerifiedSuccess(outcome)) {
        const result = resultForOutcome(outcome, attempt);
        auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', target: id, detail: `verified in ${attempt} attempt(s)` });
        return finish(result);
      }
      if (outcome.retryable === true && attempt <= attemptsLimit) {
        continue;
      }
      const result = resultForOutcome({ ...outcome, ok: false }, attempt);
      auraAudit.record({ actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: result.error || 'execution failed' });
      return finish(result);
    }

    const exhausted: ToolResult = {
      ok: false, toolId: id, operationId, status: 'failed',
      error: 'Tool retry budget exhausted.', attempts, durationMs: Math.max(0, Date.now() - started), cached: false, verified: false,
    };
    return finish(exhausted);
  }

  /** Test-only helper. */
  clearExecutors(): void {
    this.executors.clear();
    this.idempotency.clear();
    this.inFlight.clear();
    this.operations.clear();
    this.activeExecutors.clear();
  }
}

export const auraToolRegistry = new AuraToolRegistry(loadToolCatalog());
export const AURA_TOOL_CATALOG = loadToolCatalog();
