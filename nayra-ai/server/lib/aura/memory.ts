/**
 * Yaaddasht — AURA AI memory engine (Phase 4).
 *
 * Design rule: UPGRADE, DO NOT REPLACE. Every function works on the existing
 * `store.memories` array from `data/maya-store.json`. AURA fields are optional
 * and additive, so legacy records load byte-for-byte unchanged.
 *
 * Pure functions only (no I/O, no crypto secrets, no admin privilege).
 * Routes and persistence live in `http.ts` / `server.ts`.
 */
import crypto from 'node:crypto';
import { containsSensitiveSecret } from '../memoryExtractor';
import { AURA_CONFIG, AURA_LIMITS } from './config';

export type MemoryTerm = 'short' | 'long';
export type MemoryCategory = 'person' | 'preference' | 'routine' | 'note' | 'personal' | 'contacts';

export interface YaaddashtItem {
  id: string;
  title: string;
  detail: string;
  category: MemoryCategory | string;
  source?: 'manual' | 'auto_regex' | 'tool' | 'restore';
  key?: string;
  createdAt: number;
  /* ---- additive AURA fields (optional => backward compatible) ---- */
  term?: MemoryTerm;
  importance?: number;
  expiresAt?: number | null;
  accessCount?: number;
  lastAccessedAt?: number;
  updatedAt?: number;
  archived?: boolean;
  tags?: string[];
  history?: Array<{ at: number; title: string; detail: string }>;
}

export interface RememberInput {
  id: string;
  title: string;
  detail: string;
  category?: string;
  term?: MemoryTerm;
  importance?: number;
  ttlMs?: number | null;
  tags?: string[];
  source?: YaaddashtItem['source'];
}

export interface RankedMemory {
  item: YaaddashtItem;
  score: number;
  reasons: string[];
}

const CATEGORIES: MemoryCategory[] = ['person', 'preference', 'routine', 'note', 'personal', 'contacts'];
const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'to', 'of', 'and', 'in', 'on', 'for',
  'my', 'me', 'i', 'you', 'it', 'this', 'that', 'with', 'about', 'ka', 'ki', 'ke',
  'hai', 'hain', 'ka', 'ek', 'aur', 'se', 'ko', 'main', 'aap', 'kya', 'ho',
]);

/** Stronger than the legacy regex: also blocks tokens, API keys, long cards. */
export function isSensitiveMemoryText(text: string): boolean {
  const value = String(text || '');
  if (containsSensitiveSecret(value)) return true;
  if (/\b(?:sk|pk|api)[-_][a-z0-9]{12,}\b/i.test(value)) return true;
  if (/\b(?:token|bearer|authorization)\s*[:=]?\s+[A-Za-z0-9_-]{8,}\b/i.test(value)) return true;
  if (/\b\d{13,19}\b/.test(value.replace(/[\s-]/g, ''))) return true;
  return false;
}

export function normalizeMemoryKey(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\u0600-\u06ff\u0900-\u097f]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
}

export function normalizeCategory(value: unknown): MemoryCategory {
  const v = typeof value === 'string' ? value.toLowerCase() : 'note';
  return (CATEGORIES as string[]).includes(v) ? (v as MemoryCategory) : 'note';
}

function clamp01(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback;
}

function tokenize(text: string): string[] {
  return String(text || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export function isExpired(item: YaaddashtItem, now: number): boolean {
  return typeof item.expiresAt === 'number' && item.expiresAt > 0 && item.expiresAt <= now;
}

export function isActive(item: YaaddashtItem, now: number): boolean {
  return !item.archived && !isExpired(item, now);
}

/**
 * `remember`: validate, reject secrets, deduplicate by normalized key,
 * apply correction semantics, and cap the collection. Never mutates the input.
 */
export function remember(
  items: YaaddashtItem[],
  input: RememberInput,
  now = Date.now(),
): { items: YaaddashtItem[]; item: YaaddashtItem; deduped: boolean; error?: string } {
  const title = String(input.title || '').trim().slice(0, 80) || 'Memory';
  const detail = String(input.detail || '').trim().slice(0, 400);
  if (!detail) return { items, item: {} as YaaddashtItem, deduped: false, error: 'Memory detail cannot be empty.' };
  if (isSensitiveMemoryText(`${title} ${detail}`)) {
    return { items, item: {} as YaaddashtItem, deduped: false, error: 'Passwords, PINs, OTPs, tokens and card numbers cannot be remembered.' };
  }
  const key = normalizeMemoryKey(title);
  const term: MemoryTerm = input.term === 'long' ? 'long' : 'short';
  const importance = clamp01(input.importance, term === 'long' ? 0.7 : 0.4);
  const ttl = typeof input.ttlMs === 'number' && input.ttlMs > 0 ? input.ttlMs : null;
  const existing = items.find((m) => !m.archived && (normalizeMemoryKey(m.title) === key || m.key === key));

  if (existing) {
    // Correction / dedupe: update in place, keep bounded history, never duplicate.
    const updated: YaaddashtItem = {
      ...existing,
      detail,
      category: normalizeCategory(input.category ?? existing.category),
      term: input.term ?? existing.term ?? 'short',
      importance: Math.max(importance, existing.importance ?? 0),
      expiresAt: ttl ? now + ttl : existing.expiresAt ?? null,
      updatedAt: now,
      tags: input.tags ?? existing.tags,
      history: [...(existing.history ?? []), { at: existing.updatedAt ?? existing.createdAt, title: existing.title, detail: existing.detail }].slice(-5),
    };
    return { items: items.map((m) => (m.id === existing.id ? updated : m)), item: updated, deduped: true };
  }

  const item: YaaddashtItem = {
    id: input.id,
    title,
    detail,
    category: normalizeCategory(input.category),
    source: input.source ?? 'manual',
    key,
    createdAt: now,
    term,
    importance,
    expiresAt: ttl ? now + ttl : null,
    accessCount: 0,
    archived: false,
    tags: input.tags ?? [],
  };
  const next = [item, ...items].slice(0, AURA_LIMITS.maxMemoryItems);
  return { items: next, item, deduped: false };
}

/**
 * `recall` / `search_memory`: deterministic relevance ranking.
 * Score = token overlap + importance + recency + frequency + exact-key bonus.
 */
export function recall(
  items: YaaddashtItem[],
  query: string,
  opts: { now?: number; limit?: number; category?: string; term?: MemoryTerm; includeExpired?: boolean } = {},
): RankedMemory[] {
  const now = opts.now ?? Date.now();
  const qTokens = tokenize(query);
  const qKey = normalizeMemoryKey(query);
  const maxAge = 1000 * 60 * 60 * 24 * 90;
  return items
    .filter((item) => (opts.includeExpired ? true : isActive(item, now)))
    .filter((item) => !opts.category || item.category === opts.category)
    .filter((item) => !opts.term || (item.term ?? 'short') === opts.term)
    .map((item) => {
      const hay = tokenize(`${item.title} ${item.detail} ${(item.tags ?? []).join(' ')}`);
      const overlap = qTokens.length ? qTokens.filter((t) => hay.includes(t)).length / qTokens.length : 0;
      const reasons: string[] = [];
      let score = overlap * 4;
      if (overlap > 0) reasons.push('text match');
      if (qKey && (item.key === qKey || normalizeMemoryKey(item.title) === qKey)) { score += 3; reasons.push('exact key'); }
      score += (item.importance ?? 0.4) * 2;
      const age = Math.max(0, now - item.createdAt);
      score += Math.max(0, 1 - age / maxAge);
      score += Math.min(1, (item.accessCount ?? 0) / 5);
      if ((item.term ?? 'short') === 'long') { score += 0.5; reasons.push('long-term'); }
      if (reasons.length === 0) reasons.push('base relevance');
      return { item, score: Number(score.toFixed(4)), reasons };
    })
    .sort((a, b) => b.score - a.score || b.item.createdAt - a.item.createdAt)
    .slice(0, Math.max(1, Math.min(50, opts.limit ?? 10)));
}

/** `update_memory`: bounded correction with history; never changes the id. */
export function updateMemory(
  items: YaaddashtItem[],
  id: string,
  patch: Partial<Pick<YaaddashtItem, 'title' | 'detail' | 'category' | 'term' | 'importance' | 'expiresAt' | 'tags'>>,
  now = Date.now(),
): { items: YaaddashtItem[]; item?: YaaddashtItem; error?: string } {
  const target = items.find((m) => m.id === id);
  if (!target) return { items, error: 'Memory not found.' };
  if (patch.detail !== undefined && isSensitiveMemoryText(String(patch.detail))) {
    return { items, error: 'Sensitive values cannot be stored.' };
  }
  if (patch.title !== undefined && isSensitiveMemoryText(String(patch.title))) {
    return { items, error: 'Sensitive values cannot be stored.' };
  }
  const updated: YaaddashtItem = {
    ...target,
    ...(patch.title !== undefined ? { title: String(patch.title).trim().slice(0, 80) } : {}),
    ...(patch.detail !== undefined ? { detail: String(patch.detail).trim().slice(0, 400) } : {}),
    ...(patch.category !== undefined ? { category: normalizeCategory(patch.category) } : {}),
    ...(patch.term !== undefined ? { term: patch.term } : {}),
    ...(patch.importance !== undefined ? { importance: clamp01(patch.importance, target.importance ?? 0.4) } : {}),
    ...(patch.expiresAt !== undefined ? { expiresAt: patch.expiresAt } : {}),
    ...(patch.tags !== undefined ? { tags: patch.tags.slice(0, 12) } : {}),
    updatedAt: now,
    history: [...(target.history ?? []), { at: target.updatedAt ?? target.createdAt, title: target.title, detail: target.detail }].slice(-5),
  };
  return { items: items.map((m) => (m.id === id ? updated : m)), item: updated };
}

/**
 * `forget_memory`: soft-archive by default (user control + reversible).
 * `permanent: true` removes the record — the HTTP layer requires explicit
 * confirmation for that branch.
 */
export function forgetMemory(
  items: YaaddashtItem[],
  id: string,
  opts: { permanent?: boolean } = {},
): { items: YaaddashtItem[]; removed: boolean; archived: boolean } {
  const exists = items.some((m) => m.id === id);
  if (!exists) return { items, removed: false, archived: false };
  if (opts.permanent) return { items: items.filter((m) => m.id !== id), removed: true, archived: false };
  return { items: items.map((m) => (m.id === id ? { ...m, archived: true } : m)), removed: false, archived: true };
}

/** Short-term memories graduate to long-term after repeated useful recall. */
export function promoteOnAccess(items: YaaddashtItem[], ids: string[], now = Date.now()): YaaddashtItem[] {
  return items.map((m) => {
    const hits = ids.reduce((n, id) => n + (id === m.id ? 1 : 0), 0);
    if (!hits || m.archived) return m;
    const accessCount = (m.accessCount ?? 0) + hits;
    const term: MemoryTerm = accessCount >= 3 || (m.importance ?? 0) >= 0.7 ? 'long' : (m.term ?? 'short');
    return { ...m, accessCount, lastAccessedAt: now, term };
  });
}

export function pruneExpired(items: YaaddashtItem[], now = Date.now()): { items: YaaddashtItem[]; expiredIds: string[] } {
  const expiredIds = items.filter((m) => !m.archived && isExpired(m, now)).map((m) => m.id);
  if (!expiredIds.length) return { items, expiredIds };
  return { items: items.map((m) => (expiredIds.includes(m.id) ? { ...m, archived: true } : m)), expiredIds };
}

/** `summarize_memory`: deterministic, model-free summary. */
export function summarizeMemory(items: YaaddashtItem[], now = Date.now()): {
  total: number;
  active: number;
  archived: number;
  expired: number;
  shortTerm: number;
  longTerm: number;
  byCategory: Record<string, number>;
  top: Array<{ id: string; title: string; category: string; importance: number }>;
  oldestAt: number | null;
  newestAt: number | null;
} {
  const active = items.filter((m) => isActive(m, now));
  const byCategory: Record<string, number> = {};
  for (const m of active) byCategory[m.category] = (byCategory[m.category] ?? 0) + 1;
  const top = [...active].sort((a, b) => (b.importance ?? 0.4) - (a.importance ?? 0.4)).slice(0, 5)
    .map((m) => ({ id: m.id, title: m.title, category: m.category, importance: m.importance ?? 0.4 }));
  return {
    total: items.length,
    active: active.length,
    archived: items.filter((m) => m.archived).length,
    expired: items.filter((m) => isExpired(m, now)).length,
    shortTerm: active.filter((m) => (m.term ?? 'short') === 'short').length,
    longTerm: active.filter((m) => m.term === 'long').length,
    byCategory,
    top,
    oldestAt: items.length ? Math.min(...items.map((m) => m.createdAt)) : null,
    newestAt: items.length ? Math.max(...items.map((m) => m.createdAt)) : null,
  };
}

export interface MemoryBackup {
  format: 'aura-yaaddasht-backup';
  version: 1;
  exportedAt: number;
  count: number;
  checksum: string;
  items: YaaddashtItem[];
}

/** Export is user-controlled and contains no server secrets or admin data. */
export function backupMemory(items: YaaddashtItem[], now = Date.now()): MemoryBackup {
  const safe = items.map((m) => ({ ...m }));
  const payload = JSON.stringify(safe);
  return {
    format: 'aura-yaaddasht-backup',
    version: 1,
    exportedAt: now,
    count: safe.length,
    checksum: crypto.createHash('sha256').update(payload).digest('hex'),
    items: safe,
  };
}

/** Restore MERGES by id (never replaces existing data, never loses records). */
export function restoreMemory(
  items: YaaddashtItem[],
  backup: unknown,
): { items: YaaddashtItem[]; added: number; skipped: number; error?: string } {
  if (!backup || typeof backup !== 'object') return { items, added: 0, skipped: 0, error: 'Invalid backup.' };
  const b = backup as Partial<MemoryBackup>;
  if (b.format !== 'aura-yaaddasht-backup' || b.version !== 1 || !Array.isArray(b.items)) {
    return { items, added: 0, skipped: 0, error: 'Unsupported backup format.' };
  }
  const payload = JSON.stringify(b.items);
  const checksum = crypto.createHash('sha256').update(payload).digest('hex');
  if (b.checksum && b.checksum !== checksum) return { items, added: 0, skipped: 0, error: 'Backup checksum mismatch.' };
  const known = new Set(items.map((m) => m.id));
  const clean = b.items
    .filter((m): m is YaaddashtItem => Boolean(m && typeof m.id === 'string' && typeof m.title === 'string' && typeof m.detail === 'string'))
    .filter((m) => !isSensitiveMemoryText(`${m.title} ${m.detail}`))
    .map((m) => ({ ...m, source: 'restore' as const }));
  const additions = clean.filter((m) => !known.has(m.id));
  return {
    items: [...items, ...additions].slice(0, AURA_LIMITS.maxMemoryItems),
    added: additions.length,
    skipped: clean.length - additions.length,
  };
}

export const YAADDASHT_OPERATIONS = Object.freeze([...AURA_CONFIG.memory.operations]);
