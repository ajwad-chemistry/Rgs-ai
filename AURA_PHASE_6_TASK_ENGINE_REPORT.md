# AURA AI — Phase 6 Autonomous Task Engine Report

- **Modules:** `nayra-ai/server/lib/aura/tasks.ts`, `nayra-ai/index.html` (`checkDueTasks` gated on `!document.hidden`), `nayra-ai/src/localBackend.ts` (`/api/aura/tasks`)
- **State Machine (`tasks.ts` — `BUG-P6-03`):**
  - Canonical 12-state mapping (`toCanonicalTaskState`): `CREATED`, `WAITING_FOR_AUTHORIZATION`, `SCHEDULED`, `QUEUED`, `RUNNING`, `WAITING_FOR_INPUT`, `WAITING_FOR_CONFIRMATION`, `PARTIALLY_COMPLETED`, `COMPLETED`, `FAILED`, `CANCELLED`, `EXPIRED`.
  - Enforces terminal-state protection (`completed`, `cancelled`, `expired` cannot be edited, re-cancelled, or re-executed).
  - `expireOverdueTasks()` transitions stale one-shot tasks past their overdue grace window cleanly to `EXPIRED`.
- **Execution & Safety (`tests #21–#25`, `#92`):**
  - `do_silently` strictly refuses sensitive, unauthorized, or externally side-effecting `tool` tasks.
  - Recurring tasks (`interval`, `daily`, `weekly`) reschedule **only** after a verified `{ ok: true }` executor result.
- **Android Scheduling Limitation (Honest Disclosure):**
  - Exact-second background execution via `WorkManager` / `AlarmManager` is **not** wired into `android/` (`MainActivity.kt` / `AuraServices.kt`) yet; tasks persist in backend/local storage and trigger reminders when the app is active (`checkDueTasks` skips when `document.hidden`). Preserved `JarvisRoutineManager` remains in `aura-engine/` (`com.jarvis.assistant`).
