# AURA AI — Phase 7: AI Brain & multi-step execution

**Files:** `nayra-ai/server/lib/aura/brain.ts`, `aura-engine/.../aura/AuraBrain.kt`, 5 additive `/api/aura/brain/*` routes

---

## 1. Capabilities

| Requirement | Implementation |
|---|---|
| Intent detection | `detectIntent()` → `question / tool / multi_step / memory / task / study / unknown`, deterministic keyword model |
| Context | `BrainPlan` holds goal, intent, bounded steps, state, currentStep, error, recoverySuggestion |
| Planning | `createPlan()` splits on `then / aur phir / uske baad / after that / ;`, caps at `brainMaxSteps = 8`, and **only maps to tool IDs that are actually registered as `active-backend`** |
| Tool chaining | each step with a `toolId` is dispatched through `AuraToolRegistry.execute()` (Phase 6), inheriting validation, timeout, cancellation, retries, idempotency and audit |
| Verification | a step becomes `completed` **only** when the executor/reasoner returns `{ok:true}`; a missing verification result is treated as failure |
| Recovery | one bounded retry for explicitly `retryable` failures; otherwise `failed` with an actionable `recoverySuggestion` |
| Bounded execution | max 8 steps, max 120 s wall clock, `AbortSignal` cancellation, no uncontrolled loops |
| Compression | `compressPlan()` produces ≤1200 chars of deterministic step status for context reuse |
| Honesty | default reasoner **refuses** to fabricate a reasoning result: "No model-backed reasoner is configured…" |

## 2. State machine

```
planning ──▶ awaiting_confirmation ──(confirmed)──▶ executing
                                                       │
                        ┌────────────── verified ──────┤
                        ▼                              ▼
                   recovering ──▶ (retry once) ──▶ executing ──▶ completed
                        │                              │
                        └────── failed / cancelled ◀───┘ (unverified / timeout / budget)
```

## 3. Integration with preserved systems

- Uses the **existing** 20-tool dispatcher via `AuraToolRegistry` (Phase 6); no tool was rewritten.
- Exposes `/api/aura/brain/plan`, `/api/aura/brain`, `/api/aura/brain/:id`, `/api/aura/brain/:id/run`, `/api/aura/brain/:id/cancel`.
- Phase 5 tasks can carry `payload.toolId`; execution goes through the same verified registry.
- The native `AuraBrain.kt` mirrors the same bounds and "verified-only advance" rule; it does **not** execute archived tools.

## 4. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **48/48** (4 new Brain tests) |
| Intent detection, bounded planning, compression cap | ✅ |
| Verified completion vs. failed step with recovery advice | ✅ |
| Default reasoner refuses fabrication; injected reasoner completes | ✅ |
| Cancellation via AbortSignal | ✅ |
| HTTP plan → run → stats → detail | ✅ |
| Live multi-step AI with a real provider | ❌ not run (no provider keys / backend URL) |
| Native Kotlin compiled | ❌ static checks only |

## 5. Known limitations

- Planning is lexical, not model-generated. A provider-backed planner is a future upgrade.
- Steps without a matching registered tool require an injected `brainReasoner`; by default they fail honestly rather than pretending.
- Wall-clock bound uses `Date.now()`; a plan whose executor ignores the signal could still exceed it in a real deployment (the registry timeout is 15 s per tool).
- Native `AuraBrain.kt` is a state model, not a compiler-verified runtime.
