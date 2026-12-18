# AURA AI — Phase 6 Tool Security Report

1. **Pre-Execution Validation (`AuraToolRegistry.validate` in `tools.ts`):**
   - Rejects unknown tool IDs, `disabled-by-policy` tools (`403`), and `native-archived` tools before any executor runs.
   - Validates JSON-object arguments (`<= 64 KB`).
   - Enforces explicit confirmation (`requiresConfirmation && opts.confirmed !== true`).
2. **Execution Guardrails (`AuraToolRegistry.execute`):**
   - Bounded timeouts (`100ms`–`120,000ms`, default `15,000ms`) with timer cleanup on completion.
   - `AbortSignal` cancellation before and during execution.
   - Bounded retries (`maxRetries`, only when `outcome.retryable === true`).
   - Idempotency key deduplication (`this.idempotency` capped at 500 entries) preventing duplicate side effects (`test #30`).
3. **Boundary Enforcement:**
   - Untrusted external/screen content (`droidpod.ts`, `screen.ts`, `persona.ts`) never authorizes tools or bypasses auth/payment/Protected Apps (`tests #41–#45`, `#62–#66`).
   - `auraAudit.record(...)` logs sanitized actor, action, outcome, and timing without secrets or PII.
