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
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AURA_LIMITS } from './config';
import { auraAudit } from './audit';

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
}

export type ToolExecutor = (
  args: Record<string, unknown>,
  opts: { actor: string; toolId: string; signal: AbortSignal; attempt: number },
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
  result?: unknown;
  error?: string;
  attempts: number;
  durationMs: number;
  cached: boolean;
  verified: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export class AuraToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly executors = new Map<string, ToolExecutor>();
  private readonly idempotency = new Map<string, ToolResult>();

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
    if (!isPlainObject(args)) return 'Tool arguments must be a JSON object.';
    if (JSON.stringify(args).length > 64_000) return 'Tool arguments exceed the 64 KB limit.';
    if (tool.security.requiresConfirmation && opts.confirmed !== true) return 'Explicit confirmation is required for this consequential tool.';
    return null;
  }

  async execute(id: string, args: Record<string, unknown>, opts: ToolExecutionOptions): Promise<ToolResult> {
    const started = opts.now ?? Date.now();
    const attemptsLimit = Math.max(0, Math.min(5, opts.maxRetries ?? AURA_LIMITS.toolMaxRetries));
    const timeoutMs = Math.max(100, Math.min(120_000, opts.timeoutMs ?? AURA_LIMITS.toolTimeoutMs));
    const base: Omit<ToolResult, 'ok' | 'error' | 'result'> = { toolId: id, attempts: 0, durationMs: 0, cached: false, verified: false };

    const validationError = this.validate(id, args, opts);
    if (validationError) {
      auraAudit.record({ actor: opts.actor, action: `tool.${id}`, source: 'tool', outcome: 'denied', target: id, detail: validationError });
      return { ...base, ok: false, error: validationError, durationMs: (opts.now ?? Date.now()) - started };
    }

    if (opts.idempotencyKey) {
      const cached = this.idempotency.get(opts.idempotencyKey);
      if (cached) {
        auraAudit.record({ actor: opts.actor, action: `tool.${id}`, source: 'tool', target: id, detail: 'duplicate suppressed by idempotency key' });
        return { ...cached, cached: true };
      }
    }

    const executor = this.executors.get(id)!;
    const signal = opts.signal ?? new AbortController().signal;
    let lastError = 'Execution failed.';
    for (let attempt = 1; attempt <= attemptsLimit + 1; attempt++) {
      if (signal.aborted) {
        auraAudit.record({ actor: opts.actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: 'cancelled' });
        return { ...base, ok: false, error: 'Tool execution cancelled.', attempts: attempt - 1, durationMs: Date.now() - started };
      }
      let outcome: ToolOutcome;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        outcome = await Promise.race([
          Promise.resolve(executor(args, { actor: opts.actor, toolId: id, signal, attempt })),
          new Promise<ToolOutcome>((resolve) => {
            timer = setTimeout(() => resolve({ ok: false, error: `Tool timed out after ${timeoutMs} ms.`, retryable: false }), timeoutMs);
            signal.addEventListener('abort', () => {
              if (timer) clearTimeout(timer);
              resolve({ ok: false, error: 'Tool execution cancelled.', retryable: false });
            }, { once: true });
          }),
        ]);
      } catch (err) {
        outcome = { ok: false, error: err instanceof Error ? err.message : 'Executor threw an error.', retryable: true };
      } finally {
        // Critical: a winning executor must not leave a 15 s timer alive.
        if (timer) clearTimeout(timer);
      }
      if (!outcome || typeof outcome.ok !== 'boolean') outcome = { ok: false, error: 'Executor returned no verification result.', retryable: false };

      if (outcome.ok) {
        const result: ToolResult = {
          ...base, ok: true, attempts: attempt, durationMs: Date.now() - started,
          verified: outcome.verified === true || outcome.ok === true,
          result: outcome.result,
        };
        if (opts.idempotencyKey) {
          this.idempotency.set(opts.idempotencyKey, result);
          if (this.idempotency.size > 500) this.idempotency.delete(this.idempotency.keys().next().value!);
        }
        auraAudit.record({ actor: opts.actor, action: `tool.${id}`, source: 'tool', target: id, detail: `verified in ${attempt} attempt(s)` });
        return result;
      }
      lastError = String(outcome.error || 'Execution failed without a reason.').slice(0, 300);
      if (outcome.retryable !== true || attempt > attemptsLimit) break;
    }

    auraAudit.record({ actor: opts.actor, action: `tool.${id}`, source: 'tool', outcome: 'error', target: id, detail: lastError });
    return { ...base, ok: false, error: lastError, attempts: attemptsLimit + 1, durationMs: Date.now() - started };
  }

  /** Test-only helper. */
  clearExecutors(): void { this.executors.clear(); this.idempotency.clear(); }
}

export const auraToolRegistry = new AuraToolRegistry(loadToolCatalog());
export const AURA_TOOL_CATALOG = loadToolCatalog();
