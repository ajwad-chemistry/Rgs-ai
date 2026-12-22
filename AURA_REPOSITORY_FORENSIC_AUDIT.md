# AURA / Rgs-ai — Read-Only Forensic Repository Audit

- **Audit date:** 2026-12-16 (UTC; Arena session date)
- **Repository:** `ajwad-chemistry/Rgs-ai`
- **Branch:** `arena/60821046-rgs-ai`
- **HEAD inspected:** `8a15ae0f55584e9b638f63cdccfd41d11da5721d`
- **Branch base noted for this session:** `4b20cf9a38b32daec7d4cf4733e47570567a6e03`
- **Review mode:** Read-only static/source review. Findings are design/code-path candidates, not exploit demonstrations or production-environment verification.

## Executive summary

The repository is a multi-surface assistant product: a Kotlin/Room `aura-engine`, an Android WebView/Compose shell, and a Vite PWA with an Express API, Firebase/Firestore and Supabase paths. Several good foundations are present: verified Firebase/Supabase authentication, Firestore default-deny and owner-scoped rules, Supabase owner RLS in checked-in migrations, per-UID server-side JSON files, explicit device permissions/confirmations, and a manual-only APK workflow.

The most important static concern is moderation reliability. API middleware consults moderation state, but both readers map missing configuration and backend errors to `active`; the admin moderation endpoint can also return `ok: true` with `mode: "audit-only"` and `supabasePersisted: false`. In that condition a ban/suspension can appear successful without durable enforcement. The production configuration and live data stores were not inspected, so the deployed impact is conditional.

Other material candidates are cross-user access to process-global Brain/Study data, an unthrottled six-digit pairing redemption endpoint combined with long-lived query-string device tokens, an idempotency cache that is not scoped to actor/tool/arguments, and timeout handling that does not cancel a running executor. Local PWA credentials and histories are JSON in `localStorage`; the separate native engine also has plaintext fallbacks and destructive Room migration behavior. Finally, Android screen-frame and PCM events are emitted and forwarded into the WebView hook, but no first-party PWA consumer for those payloads was found in the searched source.

**No P0 issue was demonstrated. One conditional P1 and multiple P2/P3 candidates are recorded below.** No code fixes were made; this report and its ZIP are the only audit deliverables created in this turn. Do not treat this as a release/security sign-off until the conditional findings are checked against deployment configuration and the P1/P2 items are resolved or accepted.

## Scope, method, and limitations

Reviewed source and configuration across `nayra-ai/`, `android/`, `aura-engine/`, `aura-core/`, Supabase migrations, Firestore rules, package/build/CI files, and the current worktree. The review used bounded source reads, searches, static inventories, hashes, and a Python HTML parser. It included pre-existing uncommitted source files where relevant; it did not assume those files are part of the current commit.

**Not performed:** tests, lint, type-check, web/Android build, APK build, browser/device execution, emulator checks, live Firebase/Firestore/Supabase inspection, provider calls, load/performance testing, exploit attempts, or external upload. The local Node version observed earlier in this audit was `v22.22.3`, below `nayra-ai/package.json`'s `>=24.12.0`; Java/Gradle/ADB were unavailable. CI workflows specify Node 24, but no CI result was fetched or run. Historical report files in the repository describe earlier checkpoints and are not evidence that the current worktree passes validation.

The tracked `AURA_AUDIT_REPORT.md` identifies a different baseline (`a3222f6`). `AURA_DATABASE_MAP.md` and other historical docs make claims about live database state and applied migrations; those claims were not independently verified during this read-only audit. No remote service credentials were used.

## Severity guide

- **P0 — Critical:** broad, immediate compromise or severe data loss with a clear, low-friction path.
- **P1 — High:** a security or safety control can fail in a production-relevant condition; impact depends on deployment/policy.
- **P2 — Moderate:** meaningful tenant privacy, credential, data-integrity, or core-feature risk with a concrete precondition.
- **P3 — Low:** bounded reliability, accessibility, deployment, or validation weakness.
- **P4 — Informational:** maintainability/design debt or an observation without a demonstrated security impact.

Confidence describes the static code evidence, not certainty about production deployment or exploitability.

## Findings

### F-01 — P1 (conditional): Moderation checks fail open, and moderation writes can report success without persistence

**Confidence:** High for the code path; production impact conditional on configuration and backend availability.  
**Evidence:** `nayra-ai/server.ts:1291–1311` invokes combined moderation for authenticated `/api/*` requests (except account-sync and the own-state read). `server/lib/aura/superAdminRoutes.ts:175–229` returns `active` when Firestore service-account credentials are absent, a read is non-OK, or an exception occurs. `server/lib/aura/supabaseBridge.ts:430–463` likewise returns `active` when Supabase is unconfigured, no profile is found, or a request fails. The moderation write route initializes `mode` to `audit-only`, changes it only after a successful Firestore write, and then returns `ok: true` regardless of `mode` or `supabasePersisted` (`superAdminRoutes.ts:407–475`); it also records the action as `outcome: 'ok'`.

**Impact:** If both moderation sources are missing/unavailable, the middleware treats the account as active. Separately, an administrator can receive a success-shaped response even when neither store durably accepted the action. This can undermine account restrictions while giving operators a misleading result. It is not known whether production currently has both backing stores configured and healthy.

**Recommended action:** Represent moderation lookup as `active | blocked | unknown`, not “active” on infrastructure failure. Pick and document an explicit outage policy for protected routes; at minimum, moderation-sensitive operations should surface an unavailable/indeterminate result rather than silently treating it as active. Return success only when a durable store confirms the write, and test missing-config, timeout, non-2xx, partial-write, and recovery cases.

### F-02 — P2: Brain plans and Study sessions are not bound to their creating user

**Confidence:** High.  
**Evidence:** `server/lib/aura/brain.ts:178–194,309` stores plans in one module-level `Map`; a plan has no owner field. In `server/lib/aura/http.ts:531–576`, authenticated routes call `auraBrain.list/get/run/cancel` without checking a plan owner; `GET /api/aura/brain` returns the shared plan list and aggregate stats. Study routes create a closure-level map at `http.ts:732`; session creation and all ID-based read/update operations at `740–806` authenticate the current actor but do not associate or compare that actor with a session owner.

**Impact:** Any authenticated account can read the shared Brain plan list, including another user's goals/results, and can read or alter a Study session if it has its ID. Brain run/cancel operations are also ID-based rather than owner-based. This is a cross-account isolation defect in the checked-in route design; no live request was made.

**Recommended action:** Persist `ownerUid` with each plan/session; scope every list/get/update/run/cancel operation to the authenticated UID; return not-found for other owners. Add multi-user route tests that create as user A and attempt every read/mutation as user B.

### F-03 — P2: Pairing redemption has no in-app attempt throttle; device tokens have no verifier-enforced expiry

**Confidence:** High for the inspected code; an upstream proxy may add controls not visible here.  
**Evidence:** `/api/bridge/redeem` is explicitly exempted from the `/api` auth middleware (`server.ts:1291–1293`) and accepts a six-digit code without a route-level attempt budget (`server.ts:1669–1687`). The pairing manager creates codes with a five-minute TTL and consumes them once (`authAndBridge.ts:244–338`), but no failed-attempt counter is present in the redemption path. The AURA limiter is mounted only on `/api/aura` (`server/lib/aura/http.ts:193–214`), not `/api/bridge/redeem`. Device token payloads include `issuedAt`, but `verifyDeviceToken` checks the signature and required identity fields without validating age/expiry or a revocation record (`authAndBridge.ts:159–194`). The redemption response puts the signed token in a WebSocket query string (`server.ts:1700–1705`); `resolveActorFromRequest` also accepts a query-string `token` (`authAndBridge.ts:196–211`).

**Impact:** Without an external rate limit, an attacker can make online guesses during an active pairing window. If a token is disclosed, the inspected verifier has no built-in expiry check; query-string bearer tokens are also more likely to appear in access logs than authorization headers. The route is unauthenticated by design for new-device pairing, and no brute-force or token-reuse test was performed. The bridge signing secret can fall back to process-random bytes when no stable secret is configured (`authAndBridge.ts:50–58`), which can also invalidate paired devices after restart.

**Recommended action:** Add per-IP and per-code throttling/lockout at the application edge, plus an explicit user approval step for redemption. Add short-lived credentials and server-side revocation/device allow-list checks. Avoid returning reusable bearer credentials in URLs; use a one-time exchange or authenticated header, and redact token values from proxy/application logs. Require a stable production signing secret at startup.

### F-04 — P2: Tool idempotency results are globally keyed only by a caller-provided key

**Confidence:** High for the implementation; data exposure requires key reuse/guessing/collision.  
**Evidence:** `server/lib/aura/tools.ts:91–95` defines one registry-wide idempotency map. `tools.ts:160–165` looks up solely by `opts.idempotencyKey` and returns the cached `ToolResult` before considering the current actor, tool ID, or arguments. Successful results are stored under that same key at `197–206`. The route accepts the key from request JSON (`server/lib/aura/http.ts:516–526`).

**Impact:** Two users or different tools that reuse the same key can receive a prior caller's cached result, and the second operation may be silently suppressed. Result payloads can contain tool output. The condition is caller-selected key reuse; no key collision was attempted.

**Recommended action:** Scope the idempotency namespace to authenticated actor + tool + canonical argument hash, reject a key reused with a different request fingerprint, and enforce a bounded TTL. Add cross-user and cross-tool tests.

### F-05 — P2: A timed-out tool executor can continue after the API reports failure

**Confidence:** High for timeout behavior; consequences depend on the executor's side effects.  
**Evidence:** `server/lib/aura/tools.ts:168–194` races the executor against a timer that returns a timeout outcome, but the timer does not abort the executor. The route-level adapter in `server/lib/aura/http.ts:216–222` calls the injected executor with only tool ID, arguments, and actor, not the supplied signal. The execute endpoint permits client-selected timeout values within the registry's cap (`http.ts:516–526`).

**Impact:** The caller can receive a timeout/failure while the underlying operation is still running. A subsequent user retry can duplicate a side effect or produce a result after the UI has reported failure. The current behavior was not exercised; it is not claimed that every active tool performs an irreversible side effect.

**Recommended action:** Propagate a real abort signal through the executor contract and cancel work where supported. For non-cancellable external operations, use durable operation IDs/idempotency and report an “outcome unknown” state rather than encouraging blind retries.

### F-06 — P2: Sensitive client data is stored without consistent at-rest protection

**Confidence:** High for the PWA code; the separate native engine's release wiring is unverified.  
**Evidence:** `nayra-ai/src/localBackend.ts:26,362–397,428–488` uses `window.localStorage` and serializes the local store as JSON. The store includes Gemini slots and provider keys (`localBackend.ts:470–472`) alongside conversations/profile/memory. UID scoping separates accounts but does not encrypt the values. In the separate `aura-engine`, voice-profile vectors are written to ordinary preferences (`AppPreferences.kt:190–200`), chat history is also in ordinary preferences (`628–640`), and secret reads/writes fall back to ordinary preferences when encrypted storage is unavailable or throws (`222–238`).

**Impact:** Same-origin script execution (including XSS) or access to the browser profile can read local provider credentials and conversation data. On the native engine path, an encryption initialization/write failure silently downgrades secret storage. The native engine is a separate module; whether it is bundled in the active APK was not checked.

**Recommended action:** Keep high-value provider credentials in a server-side vault where possible. If local storage is a product requirement, document its threat model and offer clear/delete/export controls; do not describe it as encrypted. On native storage, fail closed or explicitly warn when encrypted storage is unavailable and migrate/erase any legacy plaintext values deliberately.

### F-07 — P2 (conditional): Room's destructive migration fallback can erase native memory on schema upgrades

**Confidence:** High for `aura-engine`; shipping/use of this module is unverified.  
**Evidence:** `aura-engine/app/src/main/java/com/jarvis/assistant/data/memory/MemoryDatabase.kt:8–27` declares Room schema version 1 and calls `.fallbackToDestructiveMigration()` with no registered migration in this file.

**Impact:** When a later schema version is introduced without an explicit path, Room may drop/recreate the database and delete stored memory. This is data loss rather than a proven issue on the current v1 schema.

**Recommended action:** Add and test explicit migrations before changing the schema version; export/back up user data before upgrading, and reserve destructive fallback for disposable databases only.

### F-08 — P2: Screen-frame and PCM events have no first-party PWA consumer in the searched source

**Confidence:** High for the static source search; end-to-end behavior is unverified.  
**Evidence:** `AuraScreenCaptureService.kt:173–221` emits `screen_capture_frame` with a base64 JPEG; `AuraServices.kt:143–177` emits `audio_pcm` chunks. `MainActivity.kt:656–662` forwards Iris events to `window.NAYRA_NATIVE_HOOKS.onIrisEvent`. The PWA handler at `nayra-ai/index.html:5288–5363` updates status for screen capture/errors and dispatches a generic `aura:iris-event`; the other dispatch path is at `5831–5833`. The searched PWA source contains no `screen_capture_frame`/`audio_pcm` consumer and no first-party listener that reads the generic event data. It does handle the capture status and audio errors, which is not the same as consuming frame/audio payloads.

**Impact:** The native producers can report capture/streaming active while the current PWA source does not pass the frame into screen analysis or the PCM into the live voice path. Treat screen understanding and PCM streaming as integration-incomplete until verified.

**Recommended action:** Either connect the payloads to a bounded, consented PWA/backend consumer and test the complete Android → WebView → feature path, or disable/label the data-producing controls as unavailable. Confirm that large frames/chunks are handled without unbounded memory or logging.

### F-09 — P2: Mobile viewport disables user zoom

**Confidence:** High.  
**Evidence:** `nayra-ai/index.html:5` sets `maximum-scale=1.0, user-scalable=no`. The static HTML parse found 602 tags, 203 unique IDs (no duplicates), 29 `aria-label` attributes, two `aria-live` attributes, and one `<h1>`.

**Impact:** Users who rely on pinch zoom or browser zoom cannot enlarge the interface. This is a direct accessibility/usability barrier; static element counts do not establish WCAG conformance or nonconformance elsewhere.

**Recommended action:** Remove the zoom restriction, preserve responsive layout at larger text scales, and perform keyboard/screen-reader/large-text testing on representative browsers and devices.

### F-10 — P3: AURA task records are not backed by an automatic scheduler in the active path

**Confidence:** High for the AURA task module; broader legacy engine schedulers are separate.  
**Evidence:** `server/lib/aura/tasks.ts:8–10` states that native WorkManager/AlarmManager scheduling is pending. `server/lib/aura/http.ts:147–171` documents the default executor as state-only for ordinary non-tool tasks; tasks carrying a `toolId` may take the separate tool-registry path. Schedule and execute routes are request-driven (`http.ts:405–487`). No active AURA due-task worker call site was found in the searched server/Android paths.

**Impact:** A persisted task with a future `runAt` does not, by this module alone, wake and execute at that time. Manually executing an ordinary reminder through the default path advances its state but does not create an Android alarm/reminder. The README's scheduled-task wording should not be read as proof of background delivery.

**Recommended action:** Implement and test a durable scheduler/WorkManager bridge before advertising background reminders, or make the manual/state-only limitation explicit in UI and documentation.

### F-11 — P3: Production deployment depends on operator-provided persistent hosting and secrets

**Confidence:** Medium; no hosting environment was inspected.  
**Evidence:** `nayra-ai/README.md:19,40,45–50` requires Node 24.12+, a stable `PROVIDER_VAULT_SECRET`, a configured production Supabase redirect origin, and a persistent Node host for local JSON files/WebSockets. The targeted inventory found no Firebase CLI config or common Node-host manifest (Dockerfile/compose, Render/Fly/Railway/Vercel/Netlify manifest, or Procfile). GitHub Actions does provide Node 24 validation and a manual APK workflow; the APK workflow requires `confirm_build == 'BUILD'`.

**Impact:** A serverless/ephemeral or multi-instance deployment can lose local state, disconnect WebSocket bridge sessions, or fail to decrypt provider-vault entries if secrets/storage are not stable. The README already calls out important caveats; the issue is that the repository does not specify or verify a complete production target in the inspected manifests.

**Recommended action:** Document one supported production topology, persistent storage/backups, secret rotation policy, TLS/proxy rate limits, auth redirect origins, and migration/health checks. Add startup validation for required production secrets and deployment smoke tests. Live deployment state was not checked.

### F-12 — P3: Firestore list validation checks only the first element

**Confidence:** High for the checked-in rules.  
**Evidence:** `nayra-ai/firestore.rules:37–39` defines `isBoundedStringList` by validating list size and only `arr[0]`. The helper is used for macro `steps` (`firestore.rules:117–126`) and paired-device `capabilities` (`184–194`). The checked-in rule test (`firestore.rules.test.ts:8–53`) uses source regex/text assertions; it does not invoke the Firestore emulator.

**Impact:** Later entries can be non-strings or exceed the intended per-entry bound even though the document passes the helper. This does not bypass the owner check, but weakens schema validation and may permit malformed/oversized values within Firestore's overall document limit. No live rule evaluation was run.

**Recommended action:** Validate every array element (or replace open-ended lists with bounded typed fields) and test allow/deny cases using the Firestore emulator, including malformed later entries.

### F-13 — P4: Identical configuration/catalog copies and likely unused UI dependencies increase drift/build surface

**Confidence:** High for current hashes and searched source; dependency removal still requires a full build graph review.  
**Evidence:** `aura-config.json` is byte-identical across `aura-core/`, `nayra-ai/server/lib/aura/`, and `aura-engine` assets (SHA-256 `f46f7f1c4567df39bdf8f3914d651984b0739594eb6e57fdad917d682776b2a6`). `tool-catalog.json` is byte-identical across the same three paths (SHA-256 `474593f1a1ccae24219b808d4d1be33e985eff9acc87989df013e1cf36498abe`). The catalog contains 91 entries: 20 `active-backend`, 66 `native-archived`, and 5 `disabled-by-policy`; catalog visibility is not proof of working integration. `index.html` loads `/src/main.tsx` (`index.html:901`), `main.tsx` is the imperative bootstrap, while `src/App.tsx` only returns an empty `<div>` and no React mount/import was found. `package.json` lists React, React DOM, lucide-react, GSAP, and Motion; no corresponding direct source imports/usages were found in the searched UI sources. The UI HTML is 8,722 lines / 401,641 bytes; `MainActivity.kt` is 2,739 lines; `server.ts` is 3,181 lines.

**Impact:** Three source copies can drift unless all are generated/checked consistently; packages and an unused React shell may increase maintenance and dependency surface. This is maintainability/build hygiene, not a demonstrated runtime vulnerability. `three` is used by the Ayesha character module and should not be classified as unused.

**Recommended action:** Establish one canonical generated config/catalog source with CI hash checks for every copy. Confirm module/dependency usage with build/bundle analysis before removing packages. Split oversized route/UI/native files over time and keep feature claims aligned with the catalog status.

## Positive controls observed

- Firebase ID-token verification checks RS256 signature, project audience/issuer, expiry, issued-at ceiling, subject, and verified email (`nayra-ai/server/lib/authAndBridge.ts:91–140`). Supabase tokens are checked through the Auth user endpoint (`143–157`). Production API middleware resolves actors before routing, with pairing redemption explicitly separated.
- Firestore rules have a global default-deny block, require a verified email, bind records to the authenticated UID, restrict fields/types/lengths, and limit mutable fields (`nayra-ai/firestore.rules:1–76` and per-collection blocks). Checked-in Supabase migrations enable/force RLS and define owner policies for `nayra_user_data` (`supabase/migrations/202612150001_nayra_user_data.sql:11–22`) and AURA tables (`202612160001_aura_firebase_bridge_and_moderation.sql:65–164`). These are repository controls; live deployment was not verified.
- Server-side per-user JSON state uses SHA-256-derived filenames (`nayra-ai/server.ts:420–434`); the bounded review found files written with mode `0600` (`server.ts:451–463`). The server provider vault uses AES-256-GCM (`nayra-ai/server/lib/providers.ts:214–249`), although its fallback-key behavior is recorded above.
- Session-only device context is bounded/allow-listed; the chat path disables write tools, Google Search, and auto-memory for that context in the searched code. This is a static path review, not an end-to-end persistence test.
- Android lifecycle code stops listening/audio/capture on pause and clears relevant session/TTS/audio state on destroy. Screen capture requires in-app and Android confirmation and is capped at two frames per second. Notification data is bounded and in-memory in the reviewed path.
- AURA route middleware adds a rate limiter and API-version check for `/api/aura` (`server/lib/aura/http.ts:193–214`); tool catalog validation prevents archived/disabled tools from receiving active executors (`tools.ts:128–145`).
- `validate-aura.yml` runs Node 24 lint/tests/build/static checks in CI. `build-apk.yml` is manual-only and requires the literal `BUILD` confirmation; no APK was built in this audit.

## Static design scorecard

Scores are subjective static design/readiness judgments (0–10), not test coverage, a security certification, runtime performance, or a claim that undocumented systems fail.

| Dimension | Score | Rationale |
|---|---:|---|
| Architecture and separation | 6.5 | Clear native/web/backend surfaces and configuration contracts; substantial monoliths and duplicated packaged JSON remain. |
| Security and tenant isolation | 5.0 | Strong token verification and data-store rules, offset by moderation fail-open, global AURA maps, pairing/token lifecycle, and cache scoping. |
| Persistence and data protection | 5.0 | Per-UID server files and encrypted server vault are useful; browser secrets are plaintext, native fallback is weak, and Room migration is destructive. |
| Feature/integration completeness | 4.5 | Many explicit policy boundaries, but 66 catalog entries are archived and screen/audio payloads have no first-party PWA consumer in the searched source. |
| Accessibility and UX resilience | 4.5 | Some labels/live regions/reduced-motion support; zoom is disabled and no runtime assistive-technology review was performed. |
| Maintainability and testability | 5.0 | CI and unit/regression tests exist; large files, duplicate copies, an empty React shell, and source-text-only Firestore rule tests reduce assurance. |
| Deployment readiness | 5.0 | CI and setup docs exist, but production hosting/persistent storage/origin/secret configuration remains operator-dependent and was not tested. |
| **Overall static design readiness** | **5.1** | Rounded mean of the seven dimensions above; static evidence only. |

## Prioritized follow-up

1. **Before production sign-off:** resolve F-01 (moderation read/write semantics) and test both backend-down and partial-write cases.
2. **Tenant isolation:** scope Brain/Study state and tool idempotency to actor identity; add user-A/user-B route tests (F-02, F-04).
3. **Pairing:** add redemption throttling, token expiry/revocation, and safer token transport (F-03).
4. **Data safety:** decide local credential-storage policy, remove silent plaintext fallback, and add explicit Room migrations (F-06, F-07).
5. **Integration and product truth:** complete or disable the PCM/frame consumers and background scheduler, then verify on an Android device (F-08, F-10).
6. **Database/UI/deployment assurance:** fix array validation, run emulator rule tests, restore browser zoom, and publish a supported persistent deployment recipe (F-09, F-11, F-12).
7. **Hygiene:** centralize generated JSON, audit unused packages after an approved build, and reduce monolith size (F-13).

## Worktree preservation and artifact notes

The worktree was already modified before report creation. Pre-existing changes include Android manifest/services/MainActivity and README files; PWA `index.html`, server, bootstrap, local backend, voice bridge, CSS and tests; and untracked Iris/screen-capture Kotlin files, session-context/usage modules, `src/ayeshaCharacter.ts`, and `ayesha-chat-preview.png`. They were not reset, staged, committed, or edited by this audit. The source review reflects the current checked-out worktree at the HEAD above plus those pre-existing changes.

The companion `AURA_REPOSITORY_FORENSIC_AUDIT.zip` contains **only this report**. It intentionally excludes the repository, user source files, and older report archives. No GitHub upload, commit, push, PR, APK build, or implementation change was made. The audit stops here pending implementation approval.
