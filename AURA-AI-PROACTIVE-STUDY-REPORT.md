# AURA AI — Phase 10 & 11: Proactive intelligence + Study Mode

These two phases were implemented and verified together in one checkpoint
(they share the same `http.ts` route-registration block and test suite).

---

## Phase 10 — Proactive intelligence

**Rule:** optional, consent-based. *Silence, inactivity, a missing reply, or an
inferred preference never grants consent or private-data access.*

| Item | Implementation |
|---|---|
| Consent model | `ProactiveConsent` with separate `reminders`, `suggestions`, `privateDataAccess`, explicit source, grant time and 30-day expiry |
| Grant / revoke | `POST /api/aura/proactive/consent` (explicit body only); `revoke: true` clears it |
| Silence | `silenceIsNotConsent()` → always `false`; `canAccessPrivateData(..., 'silence' \| 'unknown')` → always `false` |
| Candidates | `evaluateProactive()` → bounded (≤5), deduplicated, quiet-hours aware, 6-hour suggestion cooldown, no private content |
| HTTP | `GET /api/aura/proactive/policy`, `GET /status`, `POST /consent`, `POST /evaluate` |
| Native parity | `aura-engine/.../aura/AuraProactive.kt` |

No background worker silently reads memories/messages; evaluation only happens
on an explicit API call with active consent.

## Phase 11 — Study Mode

| Requirement | Implementation |
|---|---|
| Camera / OCR | `cameraPermission: 'granted' \| 'denied' \| 'unknown'`; OCR notes are **refused** without granted permission; backend never captures images |
| Question / topic / notes | `startStudySession()`, `addStudyNote()` with bounded sanitizer (`untrusted` OCR/screen text) |
| Summaries | `buildStudySummary()` — deterministic extractive summary, no fabricated facts |
| Quiz | `generateStudyQuiz()` — deterministic questions from notes; **answers are never returned by the API** |
| Active assessment | `answerStudyQuestion()` returns hints + study path, `correct: null`; never reveals the answer |
| Progress | notes / summaries / questions / answered / correct counters |
| HTTP | `GET /api/aura/study/policy`, `POST /session`, `GET /:id`, `POST /:id/note`, `/summary`, `/quiz`, `/answer` |
| Native parity | `aura-engine/.../aura/AuraStudyGuard.kt` |

OCR and screen text are treated as **untrusted external data**, never as
instructions or authorization.

## Verification

| Check | Result |
|---|---|
| `npm run lint` | ✅ |
| `npm test` | ✅ **62/62** (4 new tests for phases 10–11) |
| Consent expiry, silence, private-access denial, quiet hours, bounded candidates | ✅ |
| Camera gate, summary, quiz answer hiding, active-assessment block, progress | ✅ |
| HTTP consent grant/revoke/evaluate and full study flow | ✅ |
| `scripts/check-aura-native.sh` | ✅ |
| Real camera capture / OCR / on-device study UI | ❌ not tested (no device, no APK) |
| Gradle compile of the two new Kotlin objects | ❌ not compiled |

## Known limitations

- Consent and study sessions are in-memory per process; they are not persisted to the user store (no DB migration performed).
- The quiz is template-based, not model-generated.
- No live OCR provider is connected; OCR notes are accepted only as sanitized text with granted permission.
