# AURA AI — Phase 6 Tool & Brain Repair Report

| Bug ID | Severity | File(s) | Repair Summary |
|---|---|---|---|
| `BUG-P6-01` | HIGH | `nayra-ai/src/localBackend.ts`, `nayra-ai/index.html` | Replaced decorative 10-tool list in `localBackend.ts` `/api/aura/tools` with real 20 active + 5 policy-disabled tools & exact `91`-tool classification counts; updated `renderAuraHub()` UI with `ACTIVE` / `DISABLED` / `ARCHIVED` badges |
| `BUG-P6-02` | HIGH | `nayra-ai/server/lib/aura/brain.ts` | Replaced alphabetical `.find()` tool matching with weighted `scoreToolMatch()` (`open_website` vs `open_app`), added `missingParams` detection (`awaiting_input`), added `partially_completed` multi-step state, added per-step `durationMs` timing, and bounded plan retention to 200 entries |
| `BUG-P6-03` | HIGH | `nayra-ai/server/lib/aura/tasks.ts` | Added canonical 12-state task model (`toCanonicalTaskState`), `expireOverdueTasks()`, and terminal state transition guards (`completed`/`cancelled`/`expired`) |
| `BUG-P6-04` | MEDIUM | `nayra-ai/src/localBackend.ts` | Added `/api/aura/skills` endpoint exposing the 6 canonical AURA skill macros aligned with `server.ts` |
