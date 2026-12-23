/**
 * AURA AI performance budgets & bounded measurement (Phase 14).
 *
 * This module records measurements; it does NOT claim startup, battery, voice,
 * Compose or DB improvements that were never measured on a device.
 */
export type PerformanceMetric =
  | 'startup' | 'memory' | 'cpu' | 'battery' | 'voice' | 'ai'
  | 'db' | 'network' | 'background' | 'compose' | 'tool';

export interface PerformanceBudget {
  metric: PerformanceMetric;
  label: string;
  max: number;
  unit: string;
  deviceMeasured: boolean;
  note: string;
}

export const PERFORMANCE_BUDGETS: readonly PerformanceBudget[] = Object.freeze([
  { metric: 'startup', label: 'Cold start', max: 3000, unit: 'ms', deviceMeasured: false, note: 'Needs a real Android cold-start trace.' },
  { metric: 'memory', label: 'Heap growth', max: 96, unit: 'MB', deviceMeasured: false, note: 'Process heap is observable; device heap is not.' },
  { metric: 'cpu', label: 'Sustained CPU', max: 80, unit: '%', deviceMeasured: false, note: 'No on-device CPU profiler is connected.' },
  { metric: 'battery', label: 'Background battery drain', max: 2, unit: '%/h', deviceMeasured: false, note: 'Battery saver / WorkManager measurement pending.' },
  { metric: 'voice', label: 'Wake-to-reply latency', max: 1800, unit: 'ms', deviceMeasured: false, note: 'Device STT + TTS + barge-in test pending.' },
  { metric: 'ai', label: 'AI planning / reply latency', max: 8000, unit: 'ms', deviceMeasured: false, note: 'Provider-dependent; no live provider key.' },
  { metric: 'db', label: 'Store read/write latency', max: 250, unit: 'ms', deviceMeasured: false, note: 'Local JSON store; Room DB test pending.' },
  { metric: 'network', label: 'External API latency', max: 5000, unit: 'ms', deviceMeasured: false, note: 'HTTPS-only; live network test pending.' },
  { metric: 'background', label: 'Background task duration', max: 10000, unit: 'ms', deviceMeasured: false, note: 'WorkManager/AlarmManager bridge pending.' },
  { metric: 'compose', label: 'Compose frame time', max: 16, unit: 'ms', deviceMeasured: false, note: 'Needs a real UI frame trace.' },
  { metric: 'tool', label: 'Verified tool execution', max: 15000, unit: 'ms', deviceMeasured: true, note: 'Timed around AURA tool executions in this process.' },
]);

export interface PerformanceSample { metric: PerformanceMetric; value: number; at: number }

export interface MetricSummary {
  metric: PerformanceMetric;
  count: number;
  min: number;
  max: number;
  avg: number;
  p95: number;
  budget: number;
  unit: string;
  status: 'no-data' | 'ok' | 'exceeded';
  deviceMeasured: boolean;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

export class AuraPerformanceTracker {
  private samples: PerformanceSample[] = [];
  constructor(private readonly maxSamples = 500, private readonly windowMs = 15 * 60_000) {}

  record(metric: PerformanceMetric, value: number, at = Date.now()): PerformanceSample | null {
    if (!Number.isFinite(value) || value < 0) return null;
    const sample: PerformanceSample = { metric, value, at };
    this.samples.push(sample);
    this.prune(at);
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples);
    return sample;
  }

  prune(now = Date.now()): void {
    this.samples = this.samples.filter((s) => now - s.at < this.windowMs);
  }

  list(metric?: PerformanceMetric): PerformanceSample[] {
    return metric ? this.samples.filter((s) => s.metric === metric) : [...this.samples];
  }

  summary(metric: PerformanceMetric, now = Date.now()): MetricSummary {
    const budget = PERFORMANCE_BUDGETS.find((b) => b.metric === metric)!;
    const values = this.list(metric).filter((s) => now - s.at < this.windowMs).map((s) => s.value);
    const count = values.length;
    const p95 = percentile(values, 95);
    return {
      metric,
      count,
      min: count ? Math.min(...values) : 0,
      max: count ? Math.max(...values) : 0,
      avg: count ? values.reduce((a, b) => a + b, 0) / count : 0,
      p95,
      budget: budget.max,
      unit: budget.unit,
      status: count === 0 ? 'no-data' : p95 <= budget.max ? 'ok' : 'exceeded',
      deviceMeasured: budget.deviceMeasured,
    };
  }

  report(now = Date.now()): Record<string, unknown> {
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    return {
      generatedAt: now,
      budgets: PERFORMANCE_BUDGETS,
      summaries: PERFORMANCE_BUDGETS.map((b) => this.summary(b.metric, now)),
      samples: this.samples.length,
      windowMs: this.windowMs,
      maxSamples: this.maxSamples,
      process: {
        heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(2)),
        rssMb: Number((mem.rss / 1024 / 1024).toFixed(2)),
        cpuUserMicros: cpu.user,
        cpuSystemMicros: cpu.system,
        node: process.version,
      },
      deviceMetrics: null,
      deviceVerified: false,
      honestNote: 'Only process-level memory/CPU and explicitly recorded timings are available. Startup, battery, voice, Compose, DB and network budgets need device/real-provider measurement.',
    };
  }

  reset(): void { this.samples = []; }
}

export const auraPerformance = new AuraPerformanceTracker();

/** Times a bounded async operation; records even if it fails. */
export async function measureAsync<T>(
  metric: PerformanceMetric,
  fn: () => Promise<T>,
  now = Date.now,
): Promise<{ result: T; durationMs: number }> {
  const started = now();
  try {
    const result = await fn();
    return { result, durationMs: now() - started };
  } finally {
    auraPerformance.record(metric, now() - started, now());
  }
}

export class AuraBoundedCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();
  constructor(private readonly maxEntries = 128, private readonly ttlMs = 60_000) {}

  set(key: string, value: T, now = Date.now()): void {
    this.prune(now);
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key.slice(0, 160), { value, expiresAt: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  get(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key.slice(0, 160));
    if (!entry) return undefined;
    if (entry.expiresAt <= now) { this.entries.delete(key.slice(0, 160)); return undefined; }
    return entry.value;
  }

  prune(now = Date.now()): void {
    for (const [key, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(key);
  }

  stats(): { entries: number; maxEntries: number; ttlMs: number } {
    return { entries: this.entries.size, maxEntries: this.maxEntries, ttlMs: this.ttlMs };
  }

  clear(): void { this.entries.clear(); }
}

export const auraResponseCache = new AuraBoundedCache<unknown>(128, 30_000);

export const PERFORMANCE_POLICY = Object.freeze({
  boundedSamples: 500,
  slidingWindowMs: 15 * 60_000,
  boundedCacheEntries: 128,
  cacheTtlMs: 30_000,
  noUnmeasuredClaims: true,
  deviceVerified: false,
});
