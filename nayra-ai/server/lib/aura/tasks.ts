/**
 * AURA AI task engine (Phase 5).
 *
 * Additive: the original `store.tasks` reminders remain untouched. AURA tasks
 * live in a NEW `store.auraTasks` array that is persisted by `saveStore()` and
 * restored by `loadStore()` (see server.ts). No existing record is converted.
 *
 * Native WorkManager / AlarmManager scheduling is documented in
 * AURA-AI-TASK-REPORT.md; this module is the persistence + state layer.
 */
import { AURA_LIMITS } from './config';

export type AuraTaskKind = 'reminder' | 'alarm' | 'mission' | 'tool' | 'silent';
export type AuraTaskStatus = 'scheduled' | 'running' | 'completed' | 'failed' | 'cancelled' | 'expired';

export type CanonicalTaskState =
  | 'CREATED'
  | 'WAITING_FOR_AUTHORIZATION'
  | 'SCHEDULED'
  | 'QUEUED'
  | 'RUNNING'
  | 'WAITING_FOR_INPUT'
  | 'WAITING_FOR_CONFIRMATION'
  | 'PARTIALLY_COMPLETED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export function toCanonicalTaskState(task: AuraTask): CanonicalTaskState {
  switch (task.status) {
    case 'running': return 'RUNNING';
    case 'completed': return 'COMPLETED';
    case 'failed': return 'FAILED';
    case 'cancelled': return 'CANCELLED';
    case 'expired': return 'EXPIRED';
    case 'scheduled':
    default:
      if (task.silent && !task.authorized) return 'WAITING_FOR_AUTHORIZATION';
      return 'SCHEDULED';
  }
}

export function expireOverdueTasks(tasks: AuraTask[], now = Date.now(), graceMs = 7 * 86_400_000): AuraTask[] {
  return tasks.map((t) => {
    if (t.status === 'scheduled' && t.recurrence.type === 'once' && t.runAt + graceMs < now) {
      return pushHistory({ ...t, status: 'expired', updatedAt: now }, 'expired', 'missed overdue window', now);
    }
    return t;
  });
}

export interface AuraRecurrence {
  type: 'once' | 'interval' | 'daily' | 'weekly';
  intervalMs?: number;
  maxRuns?: number;
}

export interface AuraTaskHistoryEntry {
  at: number;
  event: string;
  detail?: string;
}

export interface AuraTask {
  id: string;
  title: string;
  kind: AuraTaskKind;
  status: AuraTaskStatus;
  createdAt: number;
  updatedAt: number;
  runAt: number;
  recurrence: AuraRecurrence;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  lastResult?: string;
  silent: boolean;
  sensitive: boolean;
  authorized: boolean;
  history: AuraTaskHistoryEntry[];
  completedAt?: number;
}

export interface ScheduleTaskInput {
  id: string;
  title: string;
  kind?: AuraTaskKind;
  runAt: number;
  recurrence?: AuraRecurrence;
  payload?: Record<string, unknown>;
  maxAttempts?: number;
  silent?: boolean;
  sensitive?: boolean;
  authorized?: boolean;
}

export interface TaskExecutionResult {
  ok: boolean;
  result?: string;
  error?: string;
  verified?: boolean;
}

export type TaskExecutor = (task: AuraTask) => Promise<TaskExecutionResult> | TaskExecutionResult;

const VALID_KINDS: AuraTaskKind[] = ['reminder', 'alarm', 'mission', 'tool', 'silent'];

function pushHistory(task: AuraTask, event: string, detail: string | undefined, now: number): AuraTask {
  const entry: AuraTaskHistoryEntry = { at: now, event, ...(detail ? { detail: detail.slice(0, 200) } : {}) };
  return { ...task, history: [...task.history, entry].slice(-20) };
}

function nextRunAt(task: AuraTask, now: number): number | null {
  const r = task.recurrence;
  if (r.type === 'once') return null;
  if (r.maxRuns && task.attempts >= r.maxRuns) return null;
  const step = r.type === 'daily' ? 86_400_000
    : r.type === 'weekly' ? 604_800_000
      : Math.max(60_000, Number(r.intervalMs) || 3_600_000);
  return now + step;
}

export function scheduleTask(
  tasks: AuraTask[],
  input: ScheduleTaskInput,
  now = Date.now(),
): { tasks: AuraTask[]; task?: AuraTask; error?: string } {
  const title = String(input.title || '').trim().slice(0, 140);
  if (!title) return { tasks, error: 'Task title cannot be empty.' };
  if (!Number.isFinite(input.runAt)) return { tasks, error: 'A valid runAt timestamp is required.' };
  const kind: AuraTaskKind = VALID_KINDS.includes(input.kind as AuraTaskKind) ? (input.kind as AuraTaskKind) : 'reminder';
  const silent = input.silent === true;
  const sensitive = input.sensitive === true;
  if (silent && (sensitive || input.authorized !== true)) {
    return { tasks, error: 'do_silently requires explicit authorization and a non-sensitive task.' };
  }
  if (silent && kind === 'tool') {
    return { tasks, error: 'Silent tool execution with external side effects is not permitted here.' };
  }
  const recurrence: AuraRecurrence = {
    type: input.recurrence?.type ?? 'once',
    ...(input.recurrence?.intervalMs !== undefined ? { intervalMs: Math.max(60_000, Number(input.recurrence.intervalMs)) } : {}),
    ...(input.recurrence?.maxRuns !== undefined ? { maxRuns: Math.max(1, Math.min(1000, Number(input.recurrence.maxRuns))) } : {}),
  };
  const task: AuraTask = {
    id: input.id,
    title,
    kind,
    status: 'scheduled',
    createdAt: now,
    updatedAt: now,
    runAt: input.runAt,
    recurrence,
    payload: input.payload ?? {},
    attempts: 0,
    maxAttempts: Math.max(0, Math.min(5, Number(input.maxAttempts) || AURA_LIMITS.toolMaxRetries)),
    silent,
    sensitive,
    authorized: input.authorized === true,
    history: [{ at: now, event: 'scheduled' }],
  };
  return { tasks: [...tasks, task].slice(-AURA_LIMITS.maxTaskHistory), task };
}

export function listTasks(
  tasks: AuraTask[],
  filter: { status?: AuraTaskStatus; kind?: AuraTaskKind; dueBefore?: number; limit?: number } = {},
): AuraTask[] {
  return tasks
    .filter((t) => !filter.status || t.status === filter.status)
    .filter((t) => !filter.kind || t.kind === filter.kind)
    .filter((t) => !filter.dueBefore || t.runAt <= filter.dueBefore)
    .slice(-Math.max(1, Math.min(AURA_LIMITS.maxTaskHistory, filter.limit ?? 100)));
}

export function dueTasks(tasks: AuraTask[], now = Date.now()): AuraTask[] {
  return tasks.filter((t) => t.status === 'scheduled' && t.runAt <= now);
}

export function cancelTask(
  tasks: AuraTask[],
  id: string,
  now = Date.now(),
): { tasks: AuraTask[]; task?: AuraTask; error?: string } {
  const target = tasks.find((t) => t.id === id);
  if (!target) return { tasks, error: 'Task not found.' };
  if (['completed', 'cancelled', 'expired'].includes(target.status)) {
    return { tasks, error: `${target.status} tasks cannot be cancelled.` };
  }
  let updated: AuraTask = { ...target, status: 'cancelled', updatedAt: now };
  updated = pushHistory(updated, 'cancelled', undefined, now);
  return { tasks: tasks.map((t) => (t.id === id ? updated : t)), task: updated };
}

export function updateTask(
  tasks: AuraTask[],
  id: string,
  patch: Partial<Pick<AuraTask, 'title' | 'runAt' | 'recurrence' | 'payload' | 'maxAttempts'>>,
  now = Date.now(),
): { tasks: AuraTask[]; task?: AuraTask; error?: string } {
  const target = tasks.find((t) => t.id === id);
  if (!target) return { tasks, error: 'Task not found.' };
  if (['running', 'completed', 'cancelled', 'expired'].includes(target.status)) {
    return { tasks, error: 'Running or terminal tasks cannot be edited.' };
  }
  const next: AuraTask = {
    ...target,
    ...(patch.title !== undefined ? { title: String(patch.title).trim().slice(0, 140) } : {}),
    ...(patch.runAt !== undefined && Number.isFinite(patch.runAt) ? { runAt: patch.runAt } : {}),
    ...(patch.recurrence !== undefined ? { recurrence: patch.recurrence } : {}),
    ...(patch.payload !== undefined ? { payload: patch.payload } : {}),
    ...(patch.maxAttempts !== undefined ? { maxAttempts: Math.max(0, Math.min(5, Number(patch.maxAttempts))) } : {}),
    updatedAt: now,
  };
  const withHistory = pushHistory(next, 'updated', 'task fields changed', now);
  return { tasks: tasks.map((t) => (t.id === id ? withHistory : t)), task: withHistory };
}

/**
 * Execute a task with an injected executor. Never reports success unless the
 * executor returns ok; on failure it records the error and either retries
 * (bounded) or marks the task failed. Recurring tasks are rescheduled only
 * after a VERIFIED success.
 */
export async function executeTask(
  tasks: AuraTask[],
  id: string,
  executor: TaskExecutor,
  now = Date.now(),
): Promise<{ tasks: AuraTask[]; task?: AuraTask; outcome?: TaskExecutionResult; error?: string }> {
  const target = tasks.find((t) => t.id === id);
  if (!target) return { tasks, error: 'Task not found.' };
  if (target.status !== 'scheduled' && target.status !== 'failed') return { tasks, error: `Task is ${target.status}; cannot execute.` };
  if (target.silent && (!target.authorized || target.sensitive)) {
    return { tasks, error: 'Silent execution requires authorization and a non-sensitive task.' };
  }
  let running: AuraTask = { ...target, status: 'running', attempts: target.attempts + 1, updatedAt: now };
  running = pushHistory(running, 'execution_started', undefined, now);
  const replace = (t: AuraTask) => tasks.map((item) => (item.id === id ? t : item));

  let outcome: TaskExecutionResult;
  try {
    outcome = await executor(running);
  } catch (err) {
    outcome = { ok: false, error: err instanceof Error ? err.message : 'Executor threw an error.' };
  }
  if (!outcome || typeof outcome.ok !== 'boolean') outcome = { ok: false, error: 'Executor returned no verification result.' };

  if (outcome.ok) {
    let done: AuraTask = {
      ...running,
      status: 'completed',
      lastResult: String(outcome.result ?? 'verified').slice(0, 300),
      lastError: undefined,
      completedAt: now,
      updatedAt: now,
    };
    const next = nextRunAt(running, now);
    if (next) {
      done = { ...done, status: 'scheduled', runAt: next, completedAt: undefined };
      done = pushHistory(done, 'rescheduled', `next run ${new Date(next).toISOString()}`, now);
    } else {
      done = pushHistory(done, 'completed', outcome.result, now);
    }
    return { tasks: replace(done), task: done, outcome };
  }

  const error = String(outcome.error || 'Execution failed without a reason.').slice(0, 300);
  let failed: AuraTask = { ...running, status: 'failed', lastError: error, updatedAt: now };
  failed = pushHistory(failed, 'failed', error, now);
  if (running.attempts <= running.maxAttempts) {
    failed = { ...failed, status: 'scheduled', runAt: now + Math.min(60_000 * running.attempts, 300_000) };
    failed = pushHistory(failed, 'retry_scheduled', `attempt ${running.attempts}/${running.maxAttempts}`, now);
  }
  return { tasks: replace(failed), task: failed, outcome };
}

/**
 * `do_silently` — the ONLY path that suppresses user-visible output.
 * Refuses sensitive, unauthorized, or externally side-effecting work.
 */
export function assertSilentAllowed(task: AuraTask): { allowed: boolean; reason?: string } {
  if (!task.silent) return { allowed: false, reason: 'Task was not created as silent.' };
  if (!task.authorized) return { allowed: false, reason: 'Explicit authorization is required.' };
  if (task.sensitive) return { allowed: false, reason: 'Sensitive tasks can never run silently.' };
  if (task.kind === 'tool') return { allowed: false, reason: 'External side effects require visible confirmation.' };
  return { allowed: true };
}

export function taskSummary(tasks: AuraTask[], now = Date.now()): {
  total: number;
  byStatus: Record<string, number>;
  byKind: Record<string, number>;
  due: number;
  failed: number;
  recurring: number;
  silent: number;
  nextRunAt: number | null;
} {
  const byStatus: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  for (const t of tasks) {
    byStatus[t.status] = (byStatus[t.status] ?? 0) + 1;
    byKind[t.kind] = (byKind[t.kind] ?? 0) + 1;
  }
  const scheduled = tasks.filter((t) => t.status === 'scheduled').map((t) => t.runAt);
  return {
    total: tasks.length,
    byStatus,
    byKind,
    due: dueTasks(tasks, now).length,
    failed: tasks.filter((t) => t.status === 'failed').length,
    recurring: tasks.filter((t) => t.recurrence.type !== 'once').length,
    silent: tasks.filter((t) => t.silent).length,
    nextRunAt: scheduled.length ? Math.min(...scheduled) : null,
  };
}
