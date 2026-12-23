# AURA AI — Phase 4: Yaaddasht memory report

**Name:** Yaaddasht · **Policy:** upgrade-in-place, zero data loss, zero migration

---

## 1. Preserved data

| Item | Status |
|---|---|
| `data/maya-store.json` filename | ✅ unchanged |
| `store.memories` array + existing `id/title/detail/category/source/key/createdAt` | ✅ unchanged |
| Existing `POST /api/maya/memories`, `DELETE /api/maya/memories/:id` | ✅ untouched (still work) |
| Firestore / Supabase sync mutations for memories | ✅ untouched |
| JARVIS engine Room `EncryptedMemoryVault` / `MemoryManager` | ✅ unchanged (no migration) |

All AURA fields are **optional and additive**: `term`, `importance`, `expiresAt`,
`accessCount`, `lastAccessedAt`, `updatedAt`, `archived`, `tags`, `history`.
Legacy records load without conversion.

## 2. Six operations

| Operation | Implementation | HTTP |
|---|---|---|
| `remember` | `remember()` — validate, secret-block, normalize key, dedupe/correct, cap at 500 | `POST /api/aura/memory/remember` |
| `recall` | `recall()` — ranked by token overlap, exact key, importance, recency, access frequency, long-term bonus; promotes short→long on repeated access | `POST /api/aura/memory/recall` |
| `update_memory` | `updateMemory()` — in-place correction with bounded 5-entry history; id never changes; secrets blocked | `PATCH /api/aura/memory/:id` |
| `forget_memory` | `forgetMemory()` — **soft archive by default**; permanent delete requires `confirm: "DELETE"` | `DELETE /api/aura/memory/:id` |
| `search_memory` | `recall()` with category / term / limit filters | `POST /api/aura/memory/search` |
| `summarize_memory` | `summarizeMemory()` — deterministic, model-free counts, category split, top-5 | `GET /api/aura/memory/summary` |

Supporting: `GET /api/aura/memory` (list + auto-prune), `GET /api/aura/memory/backup`,
`POST /api/aura/memory/restore` (merge-only), `POST /api/aura/memory/prune`.

## 3. Required capabilities

| Requirement | Implementation |
|---|---|
| Short-term / long-term | `term: 'short' \| 'long'`; automatic promotion after 3 accesses or importance ≥ 0.7 |
| Relevance ranking | deterministic weighted score, exposed with `reasons[]` for auditability |
| Deduplication | normalized key (Unicode-aware); same key updates in place instead of duplicating |
| Correction | `history[]` bounded to 5 previous values; importance never lowered silently |
| User control | view, edit, archive, permanent delete (confirmed), export, restore |
| Expiry | `expiresAt` + TTL on remember; `pruneExpired()` archives expired items |
| Backup / restore | SHA-256 checksummed JSON; restore **merges by id**, never replaces, filters secrets |
| Secure storage | inherits existing per-UID store files (`mode 0o600`); no new DB, no new secret field |
| No admin privilege | memory endpoints are user-scoped by the existing `/api` auth middleware; no role logic |
| No passwords/PINs/tokens | `isSensitiveMemoryText()` blocks OTP/password/passcode/PIN/CVV/secret key, API-key patterns, bearer tokens, 13–19 digit cards (in addition to the legacy regex) |

## 4. Audit

Every remember / recall / update / forget / backup / restore is recorded in the
bounded append-only `auraAudit` log with an anonymized actor hash. A permanent
deletion attempted without confirmation is logged as `denied` and returns 428.

## 5. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **33/33** (7 new memory tests) |
| Unit: secrets, dedupe, correction history, ranking, promotion, expiry, summary, backup/restore | ✅ |
| Integration: fake Express app exercises all memory routes including 428 gate | ✅ |
| Real HTTP server smoke with real auth token | ❌ not run (no credentials in this environment) |
| Device / native Room integration | ❌ not compiled or device-tested |

## 6. Known limitations

- Ranking is lexical, not embedding-based; no vector DB was added (no data migration performed).
- Backup is user-scoped and returned as JSON; it is not written to disk by the server.
- The UI does not yet expose the 6 operations; they are available via `/api/aura/*`.
- `pruneExpired` archives rather than deletes, so expired data remains recoverable until a confirmed permanent forget.
