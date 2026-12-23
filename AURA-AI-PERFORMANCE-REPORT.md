# AURA AI — Phase 14: Performance & reliability report

**Policy:** measure first, never claim an unmeasured improvement.

---

## 1. Budgets (11 areas)

| Area | Budget | Device-measured? |
|---|---|---|
| Startup (cold start) | ≤ 3000 ms | ❌ |
| Memory (heap growth) | ≤ 96 MB | ❌ process heap only |
| CPU (sustained) | ≤ 80 % | ❌ |
| Battery (background drain) | ≤ 2 %/h | ❌ |
| Voice (wake→reply) | ≤ 1800 ms | ❌ |
| AI (plan/reply) | ≤ 8000 ms | ❌ |
| DB (read/write) | ≤ 250 ms | ❌ |
| Network (external API) | ≤ 5000 ms | ❌ |
| Background task | ≤ 10000 ms | ❌ |
| Compose frame | ≤ 16 ms | ❌ |
| Tool execution | ≤ 15000 ms | ✅ timed in-process |

The `/api/aura/performance/budgets` response marks `deviceMeasured` per item.
Only tool execution is currently instrumented end-to-end in the backend.

## 2. Implementation

| Item | File |
|---|---|
| Budgets, bounded tracker, p95, prune, report | `server/lib/aura/performance.ts` |
| `measureAsync()` timing helper | same |
| Bounded TTL cache (128 entries / 30 s) | same |
| Tool execution timing | `http.ts` wraps `auraToolRegistry.execute()` and returns `durationMs` |
| Native parity | `aura-engine/.../aura/AuraPerformance.kt` with bounded samples, p95, battery-saver defer advice |
| HTTP | `GET /budgets`, `GET /report`, `POST /record`, `GET /cache` |

`AuraPerformanceTracker` keeps at most 500 samples over a 15-minute sliding
window; `AuraBoundedCache` evicts expired entries and never exceeds 128 keys.
The report includes process heap/RSS/CPU counters and explicitly sets
`deviceMetrics: null`, `deviceVerified: false`.

## 3. Reliability / compatibility

- No existing provider, tool, database, UI or native service was replaced.
- No unbounded in-memory growth: tracker, cache, audit, Brain, tasks and memory all have explicit caps.
- Tool execution keeps the Phase 6 verified-only success contract; timing does not convert a failure into success.
- No background worker or wake-word loop was enabled by default (battery policy).

## 4. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **73/73** (4 new performance tests) |
| `npm run build` | ✅ |
| 11 budgets, p95/exceeded status, pruning, bounded samples | ✅ |
| TTL cache expiry/eviction, `measureAsync` success + failure timing | ✅ |
| HTTP budgets/report/record/cache, `durationMs` on tool execution | ✅ |
| `scripts/check-aura-native.sh` | ✅ |
| Real Android startup, battery, CPU, Compose, Room DB, voice latency | ❌ not measured |
| Gradle compile / on-device profiler | ❌ not run |

## 5. Known limitations

- No performance improvement is claimed. These are budgets and measurement hooks.
- Process CPU/memory are not device-level measurements.
- No APK/AAB was built, so no cold-start or frame trace exists.
- Multi-process deployments would need a shared metrics store.
