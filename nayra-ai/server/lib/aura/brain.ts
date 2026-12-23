/**
 * AURA AI Brain (Phase 7).
 *
 * Bounded, deterministic multi-step orchestration on top of the Phase 6 tool
 * registry and the Phase 5 task engine. No uncontrolled loops: every plan is
 * capped by `brainMaxSteps` and `brainMaxWallMs`, every step must be VERIFIED
 * before the plan advances, and failures trigger one bounded recovery attempt
 * or an explicit failed state.
 *
 * A model-backed reasoner is INJECTED; the default refuses to fabricate a
 * reasoning result when no provider is configured.
 */
import crypto from 'node:crypto';
import { AURA_LIMITS } from './config';
import { auraAudit } from './audit';
import { auraToolRegistry, type ToolOperationStatus, type ToolResult } from './tools';

export type BrainIntent = 'question' | 'tool' | 'multi_step' | 'memory' | 'task' | 'study' | 'unknown';
export type BrainState =
  | 'planning'
  | 'awaiting_input'
  | 'awaiting_confirmation'
  | 'executing'
  | 'verifying'
  | 'recovering'
  | 'partially_completed'
  | 'outcome_unknown'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface BrainStep {
  id: string;
  description: string;
  toolId?: string;
  args: Record<string, unknown>;
  missingParams?: string[];
  status: 'pending' | 'running' | 'completed' | 'failed' | 'outcome_unknown' | 'skipped';
  result?: string;
  error?: string;
  toolOperationId?: string;
  toolOperationStatus?: ToolOperationStatus;
  attempts: number;
  durationMs?: number;
  requiresConfirmation: boolean;
}

export interface BrainPlan {
  id: string;
  /** Authenticated owner of this private plan; never inferred from client input. */
  ownerUid: string;
  goal: string;
  intent: BrainIntent;
  state: BrainState;
  steps: BrainStep[];
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  currentStep: number;
  error?: string;
  recoverySuggestion?: string;
}

export interface ReasonResult { ok: boolean; result?: string; error?: string }
export type BrainReasoner = (prompt: string, context: string) => Promise<ReasonResult> | ReasonResult;

export function detectIntent(text: string): BrainIntent {
  const s = String(text || '').toLowerCase().slice(0, 2000);
  if (!s.trim()) return 'unknown';
  if (/(exam|quiz|assessment|padhai|study|syllabus|homework)/.test(s)) return 'study';
  if (/(yaad|remember|bhool|forget|memory|summarize my)/.test(s)) return 'memory';
  if (/(remind|schedule|alarm|kal |baad mein|later|task)/.test(s)) return 'task';
  if (/\b(then|aur phir|uske baad|after that|;|\band then\b|step \d)/.test(s)) return 'multi_step';
  if (/(open|set |turn |play |weather|search|find|send |save |start |cancel |brightness|volume|flashlight)/.test(s)) return 'tool';
  return 'question';
}

function scoreToolMatch(toolId: string, lowerText: string): number {
  const tokens = toolId.split('_').filter((w) => w.length > 3);
  let score = 0;
  for (const w of tokens) {
    if (lowerText.includes(w)) score += w.length;
  }
  if (toolId === 'open_website' && /(https?:\/\/|website|\.com|\.org|\.net|browser|url)/i.test(lowerText)) {
    score += 20;
  }
  if (toolId === 'open_app' && /\b(app|application)\b/i.test(lowerText) && !/website|https?:\/\//i.test(lowerText)) {
    score += 12;
  }
  return score;
}

function detectMissingParams(toolId: string, text: string): string[] {
  if (toolId === 'send_to_relay' && !/\b(to|recipient|message|body)\b|:/i.test(text)) {
    return ['recipient_or_message'];
  }
  return [];
}

/** Deterministic goal decomposition; never invents a tool that is not registered. */
export function createPlan(
  goal: string,
  id: string,
  now = Date.now(),
  ownerUid = 'local-preview',
): BrainPlan {
  const intent = detectIntent(goal);
  const chunks = goal.split(/\b(?:then|aur phir|uske baad|after that|and then)\b|;/i)
    .map((s) => s.trim()).filter(Boolean).slice(0, AURA_LIMITS.brainMaxSteps);
  const parts = chunks.length ? chunks : [goal.trim()].filter(Boolean);
  const activeTools = auraToolRegistry.list({ status: 'active-backend' });
  const steps: BrainStep[] = parts.map((part, index) => {
    const lower = part.toLowerCase();
    let matched: (typeof activeTools)[number] | undefined;
    let bestScore = 0;
    for (const candidate of activeTools) {
      const score = scoreToolMatch(candidate.id, lower);
      if (score > bestScore) {
        bestScore = score;
        matched = candidate;
      }
    }
    const tool = matched && !matched.security.requiresConfirmation ? matched : undefined;
    const missingParams = tool ? detectMissingParams(tool.id, part) : [];
    return {
      id: `${id}-s${index + 1}`,
      description: part.slice(0, 200),
      ...(tool ? { toolId: tool.id } : {}),
      args: tool ? extractArgs(tool.id, part) : {},
      ...(missingParams.length ? { missingParams } : {}),
      status: 'pending' as const,
      attempts: 0,
      requiresConfirmation: matched?.security.requiresConfirmation ?? false,
    };
  });
  const needsInput = steps.some((s) => Array.isArray(s.missingParams) && s.missingParams.length > 0);
  const needsConfirm = steps.some((s) => s.requiresConfirmation);
  return {
    id,
    ownerUid,
    goal: goal.slice(0, 500),
    intent,
    state: needsConfirm ? 'awaiting_confirmation' : needsInput ? 'awaiting_input' : 'planning',
    steps,
    createdAt: now, updatedAt: now, currentStep: 0,
  };
}

function extractArgs(toolId: string, text: string): Record<string, unknown> {
  const trimmed = text.trim().slice(0, 300);
  if (toolId.includes('weather')) {
    const city = trimmed.match(/\b(?:in|for|at)\s+([A-Za-z]{3,30})/i)?.[1];
    return city ? { city } : { query: trimmed };
  }
  if (toolId.includes('website') || toolId.includes('open')) return { query: trimmed };
  if (toolId.includes('memory')) return { detail: trimmed };
  if (toolId.includes('reminder') || toolId.includes('task')) return { title: trimmed, minutesFromNow: 5 };
  return { query: trimmed };
}

/** Bounded context compression: short, deterministic, no unbounded history. */
export function compressPlan(plan: BrainPlan, maxChars = 1200): string {
  const lines = [
    `Goal: ${plan.goal.slice(0, 160)}`,
    `Intent: ${plan.intent} · State: ${plan.state} · Step ${plan.currentStep}/${plan.steps.length}`,
  ];
  for (const step of plan.steps) {
    const detail = (step.result || step.error || '').replace(/\s+/g, ' ').slice(0, 140);
    lines.push(`- [${step.status}] ${step.description.slice(0, 100)}${step.toolId ? ` (${step.toolId})` : ''}${detail ? `: ${detail}` : ''}`);
  }
  return lines.join('\n').slice(0, maxChars);
}

export interface RunPlanOptions {
  actor: string;
  reasoner?: BrainReasoner;
  confirmed?: boolean;
  signal?: AbortSignal;
  now?: number;
}

const defaultReasoner: BrainReasoner = () => ({
  ok: false,
  error: 'No model-backed reasoner is configured. Supply a provider-backed reasoner for non-tool steps.',
});

class AuraBrain {
  private readonly plans = new Map<string, BrainPlan>();

  create(goal: string, id: string, now = Date.now(), ownerUid = 'local-preview'): BrainPlan {
    const plan = createPlan(goal, id, now, ownerUid);
    if (this.plans.size >= 200) {
      const oldest = this.plans.keys().next().value;
      if (oldest) this.plans.delete(oldest);
    }
    this.plans.set(plan.id, plan);
    auraAudit.record({ actor: ownerUid, action: 'brain.plan', source: 'brain', target: plan.id, detail: `${plan.steps.length} steps / ${plan.intent}` });
    return plan;
  }

  /** Missing and cross-owner IDs are intentionally indistinguishable to callers. */
  get(id: string, ownerUid: string): BrainPlan | undefined {
    const plan = this.plans.get(id);
    return plan?.ownerUid === ownerUid ? plan : undefined;
  }

  list(ownerUid: string, limit = 20): BrainPlan[] {
    return [...this.plans.values()].filter((plan) => plan.ownerUid === ownerUid).slice(-limit);
  }

  stats(ownerUid?: string): { total: number; byState: Record<string, number>; completed: number; failed: number } {
    const plans = [...this.plans.values()].filter((plan) => ownerUid === undefined || plan.ownerUid === ownerUid);
    const byState: Record<string, number> = {};
    for (const p of plans) byState[p.state] = (byState[p.state] ?? 0) + 1;
    return {
      total: plans.length,
      byState,
      completed: plans.filter((p) => p.state === 'completed').length,
      failed: plans.filter((p) => p.state === 'failed').length,
    };
  }

  cancel(id: string, ownerUid: string, now = Date.now()): BrainPlan | undefined {
    const plan = this.get(id, ownerUid);
    if (!plan || ['completed', 'failed', 'cancelled', 'outcome_unknown'].includes(plan.state)) return plan;
    plan.state = 'cancelled';
    plan.updatedAt = now;
    plan.finishedAt = now;
    auraAudit.record({ actor: ownerUid, action: 'brain.cancel', source: 'brain', target: id, outcome: 'ok' });
    return plan;
  }

  async run(id: string, opts: RunPlanOptions): Promise<BrainPlan> {
    const plan = this.get(id, opts.actor);
    if (!plan) throw new Error('Plan not found.');
    if (plan.state === 'completed' || plan.state === 'cancelled') return plan;
    if (plan.state === 'awaiting_input') {
      const missing = plan.steps.flatMap((s) => s.missingParams || []);
      plan.error = `Missing required parameter(s): ${missing.join(', ')}. Please provide them instead of guessing.`;
      return plan;
    }
    if (plan.state === 'awaiting_confirmation' && opts.confirmed !== true) {
      plan.error = 'Explicit confirmation is required for this consequential plan.';
      auraAudit.record({ actor: opts.actor, action: 'brain.run', source: 'brain', outcome: 'denied', target: id });
      return plan;
    }
    const now = opts.now ?? Date.now();
    const deadline = now + AURA_LIMITS.brainMaxWallMs;
    const reasoner = opts.reasoner ?? defaultReasoner;
    plan.state = 'executing';
    plan.error = undefined;
    plan.recoverySuggestion = undefined;
    plan.finishedAt = undefined;
    plan.startedAt = now;
    plan.updatedAt = now;

    for (let i = plan.currentStep; i < plan.steps.length; i++) {
      if (opts.signal?.aborted || Date.now() > deadline) {
        const anyCompleted = plan.steps.some((s) => s.status === 'completed');
        plan.state = opts.signal?.aborted ? (anyCompleted ? 'partially_completed' : 'failed') : (anyCompleted ? 'partially_completed' : 'failed');
        plan.error = opts.signal?.aborted ? 'Plan cancelled by signal.' : 'Plan exceeded its wall-clock budget.';
        break;
      }
      const step = plan.steps[i];
      plan.currentStep = i;
      step.status = 'running';
      step.attempts += 1;
      const stepStart = Date.now();
      plan.updatedAt = stepStart;

      let outcome: { ok: boolean; result?: string; error?: string; retryable?: boolean };
      if (step.toolId) {
        const previousOperationStatus = step.toolOperationStatus;
        const retryMarker = previousOperationStatus === 'failed' || previousOperationStatus === 'cancelled'
          ? `-retry-${step.attempts}`
          : '';
        const idempotencyKey = `brain-${crypto.createHash('sha256').update(`${plan.id}\0${step.id}${retryMarker}`).digest('hex')}`;
        step.toolOperationStatus = 'running';
        const toolOutcome: ToolResult = await auraToolRegistry.execute(step.toolId, step.args, {
          actor: opts.actor,
          confirmed: opts.confirmed === true,
          idempotencyKey,
        });
        step.toolOperationId = toolOutcome.operationId;
        step.toolOperationStatus = toolOutcome.status;
        if (toolOutcome.status === 'outcome_unknown') {
          step.durationMs = Math.max(0, Date.now() - stepStart);
          step.status = 'outcome_unknown';
          step.error = toolOutcome.error;
          plan.state = 'outcome_unknown';
          plan.error = `Step ${i + 1} has an unknown external outcome. Check operation ${toolOutcome.operationId} before retrying.`;
          plan.recoverySuggestion = 'Check the tool operation status before retrying. Re-running this plan reuses the same key; if you verify no side effect occurred, start a new plan to issue a fresh operation.';
          plan.updatedAt = Date.now();
          auraAudit.record({ actor: opts.actor, action: 'brain.run', source: 'brain', outcome: 'error', target: id, detail: plan.error });
          break;
        }
        outcome = { ok: toolOutcome.ok, result: toolOutcome.ok ? String(toolOutcome.result ?? 'verified').slice(0, 200) : undefined, error: toolOutcome.error };
      } else {
        outcome = await reasoner(step.description, compressPlan(plan));
      }
      step.durationMs = Math.max(0, Date.now() - stepStart);
      if (!outcome || typeof outcome.ok !== 'boolean') outcome = { ok: false, error: 'Step returned no verification result.' };

      if (outcome.ok) {
        step.status = 'completed';
        step.result = String(outcome.result ?? 'verified').slice(0, 300);
        step.error = undefined;
        plan.state = i === plan.steps.length - 1 ? 'completed' : 'executing';
        plan.updatedAt = Date.now();
        continue;
      }

      // Bounded recovery: one retry, then fail or mark partially_completed.
      plan.state = 'recovering';
      const retryable = outcome.retryable === true && step.attempts <= 1;
      if (retryable) {
        plan.currentStep = i;
        i -= 1; // re-run this exact step once
        step.status = 'pending';
        plan.updatedAt = Date.now();
        continue;
      }
      step.status = 'failed';
      step.error = String(outcome.error || 'Step failed without a reason.').slice(0, 300);
      const anyDone = plan.steps.some((s) => s.status === 'completed');
      plan.state = plan.steps.length > 1 && anyDone ? 'partially_completed' : 'failed';
      plan.error = `Step ${i + 1} failed: ${step.error}`;
      plan.recoverySuggestion = step.toolId
        ? 'Check the tool arguments, backend connectivity and provider configuration, then retry the plan.'
        : 'Configure a provider-backed reasoner, or rephrase the goal into explicit tool steps.';
      auraAudit.record({ actor: opts.actor, action: 'brain.run', source: 'brain', outcome: 'error', target: id, detail: plan.error });
      break;
    }

    if (plan.state === 'executing' || plan.state === 'recovering') {
      plan.state = plan.steps.every((s) => s.status === 'completed') ? 'completed' : 'failed';
      if (plan.state === 'failed' && !plan.error) plan.error = 'Plan ended without all steps verified.';
    }
    if (['completed', 'partially_completed', 'failed', 'cancelled'].includes(plan.state)) plan.finishedAt = Date.now();
    plan.updatedAt = Date.now();
    auraAudit.record({ actor: opts.actor, action: 'brain.run', source: 'brain', target: id, outcome: plan.state === 'completed' ? 'ok' : 'error', detail: plan.state });
    return plan;
  }

  /** Test-only helper. */
  reset(): void { this.plans.clear(); }
}

export const auraBrain = new AuraBrain();
