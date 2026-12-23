# AURA AI — Phase 5: Task automation report

**Operations:** `schedule_task` · `cancel_task` · `update_task` · `list_tasks` · `execute_task` · `do_silently`

---

## 1. Preserved vs additive

| Item | Status |
|---|---|
| `store.tasks` (legacy reminders / alarms / missions) | ✅ untouched, all original `/api/maya/tasks/*` routes still work |
| `store.agentJobs` (existing checkpointed queue) | ✅ untouched |
| JARVIS `JarvisRoutineReceiver`, `ScheduledMessageReceiver`, AlarmManager routines | ✅ preserved in `aura-engine/`, unchanged |
| NEW `store.auraTasks` | ✅ added to `MayaStore`, `DEFAULT_STORE`, and `loadStore()` so it survives restart; legacy files load with `[]` (no migration, no data loss) |

## 2. Capabilities

| Requirement | Implementation |
|---|---|
| Recurring | `once / interval / daily / weekly` with `maxRuns`; rescheduled **only after verified success** |
| Persistent | `auraTasks` saved by existing `saveStore()` into per-UID JSON (`mode 0o600`) |
| History | per-task bounded `history[]` (20 entries) + capped task log (500) |
| Retry / failure reporting | bounded `maxAttempts` (default 2, max 5); failed execution stores `lastError`, returns HTTP 502, logs `error` in audit; never reports success on failure |
| Verification | `executeTask()` only marks `completed`/reschedules when executor returns `ok: true`; a thrown error or a missing verification result becomes a failure |
| `do_silently` | `assertSilentAllowed()` refuses unauthorized, sensitive, and externally side-effecting (`kind: 'tool'`) work; denial is audit-logged with outcome `denied` |
| Cancellation | `cancelTask()` preserves history, refuses completed tasks, returns 409 on conflict |
| Update | `updateTask()` refuses running/completed tasks, bounded fields only |

## 3. HTTP surface (additive, all under existing `/api` auth middleware)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/aura/tasks` | filter by status/kind/limit + summary |
| GET | `/api/aura/tasks/summary` | counts, due, recurring, silent, next run |
| POST | `/api/aura/tasks/schedule` | `schedule_task` |
| PATCH | `/api/aura/tasks/:id` | `update_task` |
| DELETE | `/api/aura/tasks/:id` | `cancel_task` |
| POST | `/api/aura/tasks/:id/execute` | `execute_task` (200 verified / 502 failed) |
| POST | `/api/aura/tasks/:id/do-silently` | minimal ack only |

## 4. Native scheduling (WorkManager / AlarmManager)

The preserved engine already contains `JarvisRoutineReceiver` and
`ScheduledMessageReceiver` declared in `AndroidManifest.xml` for
`BOOT_COMPLETED` / `ACTION_FIRE_ROUTINE` / `ACTION_FIRE_SCHEDULED_MSG`, i.e.
AlarmManager-style scheduling. **It was not modified or rebuilt.** The AURA
task engine currently persists and advances task state on the backend; wiring
`runAt` to a real Android alarm requires the `AuraBridge` (Phase 8) and a real
Gradle build to verify. This is stated plainly rather than claimed working.

The default HTTP executor returns `verified: true` **only** for advancing the
task's own persisted state, with the explicit result text:
> "no external or system side effect performed (native alarm bridge not connected)"

Phase 7 injects real tool executors through `ctx.taskExecutor`.

## 5. Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **38/38** (6 new task tests) |
| Unit: validation, silent guards, history, update/cancel, retry, recurrence, verified success, thrown executor | ✅ |
| Integration: fake Express app (schedule → list → execute → silent denial → cancel, persisted to store) | ✅ |
| Real Android alarm fired on device | ❌ not tested (no device / no APK) |

## 6. Known limitations

- No background worker process polls `dueTasks()` yet; execution is triggered by an explicit API call (or Phase 7 brain).
- No timezone/DST handling beyond epoch timestamps.
- `do_silently` has no server-side role escalation; authorization is an explicit per-task flag supplied at scheduling time.
