# AURA AI — Phase 6 AI Brain Architecture

## Pipeline: `CAPTURE -> UNDERSTAND -> PLAN -> AUTHORIZE -> EXECUTE -> VERIFY -> REPORT`

1. **Intent Recognition (`nayra-ai/server/lib/aura/brain.ts` -> `detectIntent`):**
   - Classifies `study`, `memory`, `task`, `multi_step`, `tool`, `question`, `unknown` across Urdu/Roman Urdu/Hinglish/English inputs.
2. **Weighted Planner (`createPlan`):**
   - Splits multi-step prompts on sequence markers (`then`, `aur phir`, `uske baad`, `after that`, `;`) capped at `AURA_LIMITS.brainMaxSteps` (`8`).
   - Scores every `active-backend` tool using `scoreToolMatch()` (token overlap + domain/URL cues for `open_website` vs `open_app`) — never invents unregistered tools.
   - Detects missing required parameters (`detectMissingParams`) and transitions directly to `awaiting_input` instead of guessing.
   - Marks consequential plans as `awaiting_confirmation` until `confirmed === true`.
3. **Verification & Recovery (`auraBrain.run`):**
   - Never fabricates reasoning results (`defaultReasoner` returns `{ ok: false }` unless a real model-backed `BrainReasoner` is supplied).
   - Executes sequentially with per-step `durationMs` timing, bounded 1-step retry (`retryable === true`), `AbortSignal` cancellation, and wall-clock budget (`brainMaxWallMs`).
   - Tracks `partially_completed` cleanly when `>= 1` step completes and a subsequent step fails in a multi-step plan (never falsely reporting full completion).
4. **Context Compression (`compressPlan`):**
   - Deterministic, bounded to 1200 chars.
