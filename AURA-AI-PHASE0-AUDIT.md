# AURA AI — PHASE 0 Complete Repository Audit

**Status:** Phase 0 complete. **No source code modified, no APK built.**
**Checkpoint:** local git tag `aura-phase0-checkpoint` → commit `fe735aa`.
**Date:** 2026-12-16 · **Branch:** `arena/60821046-rgs-ai`
**Requested identity:** AURA AI · *"Now Aura in Your Pocket."* · Assistant **Zoya** · Creator/Owner **Abdurrehman Sir** · Previous name **NAYRA AI**.

> User instruction honoured: *"Is bar mere se puchhe bagar APK na bana na ok"* — **no APK will be built until explicit approval.**

---

## 0. Executive summary — important mismatch

The master prompt assumes an existing native Android app with Jetpack Compose, Room, AccessibilityService, 60+ tools, subscriptions, Safepay and an admin panel. The **active, CI-built source tree** in this repository is different:

| Reality | Detail |
|---|---|
| Active app | `nayra-ai/` = Vite/React PWA + Express backend; `android/` = thin Kotlin **WebView wrapper** (`ai.nayra.app`) |
| CI builds | A debug APK that bundles `nayra-ai/dist/` into the WebView shell |
| Native 60–100 tools | **Not in active source.** They exist in archived ZIP `JARVIS-v1.8.8-65Upgrades-JarvisOS-Ultimate-Edition (1).zip` (claims **100 autonomous tools**, 148 Kotlin files) |
| Room / AccessibilityService / Vosk / WorkManager-like scheduling | Present only in that archived JARVIS project, not in active `android/` |
| Subscription + Safepay + admin panel | Present only in archived `nayra-full-stack-source.zip` (Cloudflare Worker + store + admin), **not wired into active app** |
| Subscription prices conflict | Master prompt: **PKR 300 / 1499**. Archived spec: **PKR 999 / 2499 / 4999**. Needs owner decision. |
| Active tool count | **20 tool declarations** in `server/lib/toolsAndWeb.ts`, not 60+ |
| Active assistant identity | UI/store says **Maya**; personas are **AYESHA AI V6 / RASHEED AI / ABUBEKER AI**; no Zoya yet |

**Conclusion:** before Phase 2, the owner must choose the *canonical existing project*. Replacing the active PWA/WebView app with the JARVIS archive would violate "never rebuild / never discard". The safe interpretation is: **preserve active source, then integrate archived capabilities into it** — but that is an architecture decision requiring authorization.

---

## 1. Architecture diagram (current repository)

```mermaid
flowchart TD
    subgraph ACTIVE["ACTIVE SOURCE (tracked, CI-built)"]
        HTML["nayra-ai/index.html<br/>291 KB single-file PWA + inline JS"]
        VITE["vite.config.ts<br/>Vite 8 + vite-plugin-pwa"]
        DIST["nayra-ai/dist/<br/>built PWA bundle + sw.js"]
        EXPRESS["nayra-ai/server.ts<br/>Express 4 · 45 /api routes · WS"]
        LIBS["server/lib/*<br/>providers · personalities · toolsAndWeb · authAndBridge · memoryExtractor"]
        STORE[("data/maya-store.json<br/>local JSON store")]
        FIRE[("Firebase / Firestore<br/>imagined-vertex-m9brs")]
        SUPA[("Supabase<br/>public.nayra_user_data")]
        DROID["android/ · ai.nayra.app<br/>WebViewAssetLoader + native STT/TTS"]
        CI[".github/workflows/build-apk.yml<br/>Node24 → lint/test/build → Gradle → APK"]
    end

    HTML --> VITE --> DIST
    DROID -->|"https://appassets.androidplatform.net"| DIST
    DROID -->|"NAYRA_NATIVE bridge"| HTML
    DIST -->|"/api/* + /ws/*"| EXPRESS
    EXPRESS --> LIBS
    EXPRESS --> STORE
    EXPRESS --> FIRE
    EXPRESS --> SUPA
    CI --> DIST
    CI --> DROID

    subgraph ARCHIVE["ARCHIVED ZIPs (not extracted, not in CI)"]
        JARVIS["JARVIS v1.8.8 · com.jarvis.assistant<br/>148 Kotlin files · 100 tools claimed<br/>Room · AccessibilityService · Vosk · Agent engine"]
        FULLSTACK["full-stack: Cloudflare Worker + Store + Admin<br/>Safepay subscriptions · D1 · requireOwner"]
        OLD["nayra-ai.zip · older PWA snapshot"]
    end

    ARCHIVE -. "candidate for integration" .-> ACTIVE
```

---

## 2. Module inventory

| Module | Type | Size / count | Role | In active CI? |
|---|---|---|---|---|
| `nayra-ai/` | Vite + React PWA + Express | 54 source files | Web app + backend | ✅ |
| `nayra-ai/index.html` | Single-file UI | 291,928 B | Full UI, inline classic JS, branding, voice controller | ✅ |
| `nayra-ai/server.ts` | Express backend | 100 KB | 45 `/api/*` routes, WebSockets, MCP, agent queue | ✅ |
| `nayra-ai/server/lib/` | 6 TS modules | ~90 KB | providers, personas, tools, auth/bridge, memory extraction, tests | ✅ |
| `nayra-ai/public/` | PWA assets | 5 files | icons, manifest source, `nayra-config.js` | ✅ |
| `nayra-ai/firestore.rules` | Security rules | 18,945 B | owner-only RLS rules | ✅ |
| `nayra-ai/supabase/migrations/` | SQL | 2 files | `nayra_user_data`, `admin_roles` | ✅ |
| `nayra-ai/data/maya-store.json` | Local JSON DB | 5,026 B | profile, memories, tasks, missions, agentJobs, usage | ✅ |
| `android/` | Kotlin WebView app | 1 activity | `ai.nayra.app`, minSdk 23 / target 35 | ✅ |
| `android/app/src/main/java/.../MainActivity.kt` | Kotlin | 21,459 B | AssetLoader, native `SpeechRecognizer` + `TextToSpeech`, settings, mic permission | ✅ |
| `.github/workflows/build-apk.yml` | CI | 1 workflow | build + Release + artifact | ✅ |
| `sources/nayra-android-pwa-source.zip` | Original Dropbox archive | 430,019 B | untouched reference | ❌ |
| `JARVIS-v1.8.8-...zip` | Native Android project | 14,894,578 B / 341 entries | 148 Kotlin files, 100 tools claimed | ❌ |
| `nayra-full-stack-source.zip` | Full-stack deliverable | 360,453 B / 98 entries | Cloudflare Worker, store, admin, Safepay spec | ❌ |
| `nayra-ai.zip` | Older PWA snapshot | 183,985 B / 14 entries | legacy `server.ts` + `index.html` | ❌ |
| `build-artifacts/nayra-ai-debug.apk` | Last built APK | 3,870,000 B | v2 debug APK (ignored by git) | ❌ |

### Archived JARVIS inventory (Phase 6 candidate)
- **148 Kotlin files**, ~1.93 MB source; `compileSdk 34`, `minSdk 26`, `versionName 1.8.8`, `applicationId com.jarvis.assistant`.
- Packages: `audio`, `automation/accessibility`, `automation/agent`, `automation/command`, `automation/tools`, `background`, `data/memory` (Room), `gaming`, `intelligence`, `network`, `security`, `ui/*`, `vision`.
- Claimed **100 autonomous tools**; 102 `control_/run_/manage_/...` string IDs found in Kotlin. Only 14 tool IDs documented in `CHANGES.md`; **full per-tool inventory not yet verified**.
- Key files: `JarvisConversationService.kt` (277 KB), `GeminiLiveWebSocket.kt` (153 KB), `JarvisAccessibilityService.kt` (86 KB), `LegacyJarvisPowerTools.kt` (57 KB), `CommandParser.kt` (37 KB), `MultiProviderAiRouter.kt` (40 KB), `MemoryManager.kt` (22 KB).
- Dependencies: AppCompat, Material, ConstraintLayout, Lifecycle, Coroutines, OkHttp, Gson, `androidx.webkit`, JNA, Vosk, Room 2.6.1, Security-Crypto, JUnit. **ViewBinding, not Jetpack Compose; kapt, not KSP.**

### Archived full-stack inventory
- `orvex-cloudflare/worker/src/index.js` 128 KB + `pay-part1/2/3.js`; D1 migrations `001/002/003`, `schema.sql`.
- `orvex-web/store/` pricing, buy, account, pay-return/cancel, download.
- `orvex-web/admin/` `app.js` 104 KB — KPIs, subscriptions tab, search, maintenance.
- `SPEC-SUBSCRIPTIONS.md` claims 66+20+25+25 tests passing; **Safepay sandbox E2E pending real keys**.
- Owner route: `requireOwner` = Firebase + `OWNER_UIDS` + password hash + optional TOTP.

---

## 3. Working features (active source)

Evidence: `npm run lint`, `npm test` (17/17), `npm run build`, GitHub Actions run `49889168739` success.

| Feature | Where | Evidence |
|---|---|---|
| PWA build + service worker | `vite.config.ts`, `dist/sw.js` | build output |
| Relative asset/base URLs, boot fail-safe, visible ⚙ SETTINGS | `index.html` | v2 patches, `node --check` |
| Native mic + TTS in WebView | `MainActivity.kt` | `SpeechRecognizer`, `TextToSpeech`, `NAYRA_NATIVE` |
| Connection banner + offline spoken setup hint | `index.html`, `configResponse()` | strings present in built APK |
| 12 AI providers + failover + encrypted key vault | `server/lib/providers.ts` | 12 ids, AES-256-GCM tests |
| 3 personas / 6+ languages / Hinglish-Urdu-English | `server/lib/personalities.ts` | 18 entries |
| 20 tool declarations | `server/lib/toolsAndWeb.ts` | listed below |
| Memory, tasks, missions, journal, leads, relay, chat history | `server.ts`, `maya-store.json` | 14 store keys |
| Firebase Auth + Firestore sync | `src/firebase.ts`, `src/firestoreSync.ts` | config present |
| Supabase email auth + owner-only RLS | `src/main.tsx`, migrations | 2 SQL files |
| Agent queue, MCP JSON-RPC, admin overview | `server.ts` | `/api/agent/*`, `/api/mcp`, `/api/admin/overview` |
| CORS + `/api` JSON 404 + auth middleware | `server.ts` | smoke-tested earlier |
| CI → debug APK + Release + artifact | workflow | run `49889168739` |

**Active tool IDs (20):** `save_memory`, `search_memories`, `schedule_reminder`, `complete_reminder`, `set_driving_mode`, `start_mission`, `get_mission_status`, `cancel_mission`, `save_journal`, `manage_lead`, `send_to_relay`, `set_assistant_mood`, `get_weather`, `open_app`, `open_website`, `set_flashlight`, `set_volume`, `set_brightness`, `media_playback_control`, `device_action`.

---

## 4. Partially working features

| Feature | Gap |
|---|---|
| Voice | Native STT/TTS works in v2 APK, but no wake word ("Hey Zoya"), no barge-in, no Urdu locale selector, no echo cancellation; `EXTRA_LANGUAGE = Locale.getDefault()`. |
| Memory | Local JSON + Firestore/Supabase exist, but no short/long-term split, relevance ranking, dedup, expiration, backup/restore, `update_memory` / `forget_memory` / `summarize_memory` operations. |
| Tasks | Agent queue + reminders exist, but no WorkManager/AlarmManager in active Android app; no recurring/persistent scheduling, retry policy, execution verification. |
| Tools | 20 server-side declarations only; no central registry with timeout/cancellation/audit logging; `device_action` depends on a paired WebSocket bridge client not in this APK. |
| Admin | Only `/api/admin/overview` in active Express. Full admin UI/subscriptions live in archived Cloudflare deliverable. |
| Owner authorization | Active server uses `NAYRA_ADMIN_UIDS` / `NAYRA_ADMIN_EMAILS` env + Supabase `admin_roles`. Archived worker has stronger `requireOwner` (password hash + TOTP) but is not connected. |
| Backend persistence | `data/maya-store.json` is rewritten to disk; not durable across serverless/container restarts. |
| Multi-step execution | `ChainedWorkflowEngine.kt` exists only in JARVIS archive; active agent queue is single-job checkpointed, not a verified multi-tool state machine. |

---

## 5. Broken / at-risk features

| Item | Status |
|---|---|
| Real AI replies out-of-the-box | **Not working without backend URL + provider keys.** v2 only speaks a setup hint. |
| Subscription activation in active app | **Not integrated.** No `/v1/pay/*`, no plan enforcement in `server.ts`. |
| Safepay E2E | Archived spec marks sandbox E2E **⏳ pending real keys**. |
| 60+ / 100 tools in active APK | **Absent.** Only 20 declarations in Express, none executed natively by `android/`. |
| AccessibilityService / screen intelligence in active APK | **Absent.** Exists only in JARVIS archive. |
| Compose / Room / DataStore / WorkManager in active APK | **Absent.** Active wrapper uses WebView + `androidx.webkit`. |
| Release signing | All delivered APKs are **debug-signed**. No keystore in repo. |
| App Check / rate limiting on active Express | No App Check; no rate limiter found in `server.ts` (rate limit exists only in archived worker). |
| JARVIS build verification | **Not built in this audit** — no Android SDK locally, archive not extracted into repo. |

---

## 6. Missing features vs master prompt

- AURA AI branding, tagline, Zoya identity, "Abdurrehman Sir" attribution (0 occurrences of `AURA`/`Zoya`/`Abdurrehman` in active text).
- Centralized Zoya persona config with 7 communication modes; current 3 fixed personas + mood/response styles.
- Yaaddasht memory engine (6 operations, 8 categories, 10 advanced features).
- Advanced task automation (`schedule_task`, `cancel_task`, `update_task`, `list_tasks`, `execute_task`, `do_silently`).
- Central tool registry + 60+ tool inventory with per-tool schema/status/security.
- Task state machine, checkpoints, bounded retries, execution verification.
- "Hey Zoya" wake word, authorized hands-free, language detection, barge-in.
- Screen intelligence / AccessibilityService in active app.
- Proactive intelligence, Study Mode (camera/OCR/quiz), admin panel upgrade, performance instrumentation.
- Full QA matrix: UI tests, voice tests, tool tests, permission tests, security tests, performance tests.

---

## 7. Duplicate implementations / fragmentation

| Area | Copies |
|---|---|
| Android app | 1. active `android/` (`ai.nayra.app`) 2. `nayra-full-stack-source.zip/.../nayra-android/` (older WebView) 3. `JARVIS-v1.8.8` (`com.jarvis.assistant`) |
| Web frontend | 1. active `nayra-ai/index.html` (292 KB) 2. full-stack `public/index.html` (172 KB) 3. `nayra-ai.zip/index.html` (170 KB) 4. full-stack Android `assets/index.html` (172 KB) |
| Backend | 1. active Express `nayra-ai/server.ts` (100 KB) 2. full-stack `nayra-backend/server.ts` (15 KB) 3. Cloudflare Worker `src/index.js` (129 KB) |
| Persona system | active `personalities.ts` vs JARVIS `PersonaActivity` + `AppPreferences` (47-slot vault, active persona prefs) |
| Memory | active `maya-store.json` + Firestore + Supabase vs JARVIS Room `EncryptedMemoryVault` / `MemoryManager` |
| Tool registry | active `toolsAndWeb.ts` (20) vs JARVIS `CommandParser.kt` + `LegacyJarvisPowerTools.kt` (100 claimed) |
| Subscription | archived Cloudflare plans only; active app has none |

---

## 8. Technical debt

- 291 KB single-file `index.html` with ~217 KB inline classic JS — hard to test, no module boundaries.
- 595 KB JS chunk, 275 KB built HTML — no code splitting.
- `server.ts` 100 KB monolith; `JarvisConversationService.kt` 277 KB; `GeminiLiveWebSocket.kt` 153 KB.
- Three unrelated Gradle projects with different namespaces/SDK levels (23/35 vs 26/34).
- Archived zips are the only copies of major subsystems — not version-controlled as source.
- `kapt` + Room 2.6.1 in JARVIS; `compileSdk 34` vs active 35.
- Local JSON store with whole-file rewrite on mutation; no migration framework.
- Debug-only CI; no release pipeline, no lint/Detekt/ktlint, no instrumented tests.
- Branding strings hard-coded in HTML, manifests, resources, docs, API paths.

---

## 9. Security weaknesses

| Risk | Detail | Severity |
|---|---|---|
| Firebase web config committed | `firebase-applet-config.json` contains public API key + project/app IDs. Public by design, but must be documented and restricted by Firebase rules/App Check. | Medium |
| No App Check in active source | Firestore rules rely on auth + email_verified only. | Medium |
| Owner role | Active Express: env allowlist + Supabase `admin_roles`. No password hash / TOTP / server-side immutable owner role. Archived worker has stronger `requireOwner`. | High |
| No rate limiting in active Express | Archived worker limits checkout 8/min; active `/api/*` has no limiter. | Medium |
| CORS optional | Only enabled when `APP_URL` is set; `*` disables credentials. | Low |
| Secrets at rest | Provider vault AES-256-GCM; local store JSON mode `0o600` but not encrypted. | Medium |
| Debug-signed APK | Delivered builds use auto debug key. | Medium |
| High-risk archived permissions | JARVIS requests `QUERY_ALL_PACKAGES`, `SYSTEM_ALERT_WINDOW`, AccessibilityService, NotificationListener, foreground mic/mediaProjection, `DISABLE_KEYGUARD`. Integrating without audit would be dangerous. | High |
| External content | Prompt-injection risk: `toolsAndWeb.ts` / research tools must treat retrieved web/screen content as untrusted. Active persona prompts already mention this. | Medium |
| Subscription price conflict | Master prompt vs archived spec — changing without authorization could break financial rules. | High (governance) |

---

## 10. Performance bottlenecks

- Active web: 595 KB JS, 275 KB HTML, no dynamic imports, full `maya-store.json` rewrite per mutation, 4 s WebSocket reconnect, no pagination on state endpoints.
- Active Android: WebView loads 11 bundled assets; `SpeechRecognizer`/`TextToSpeech` created per activity; no warm-start optimization.
- JARVIS archive: 15 MB Vosk model (`final.ext.raw`), 277 KB service, 153 KB WebSocket client, 86 KB AccessibilityService, minSdk 26, `kapt`.
- CI: single job rebuilds web + Gradle every push; no caching of Gradle/SDK beyond npm cache.

---

## 11. Dependencies

**Active web (`nayra-ai/package.json`):** React 19, Vite 8.3, `@vitejs/plugin-react` 6, `vite-plugin-pwa` 2, Tailwind 4, Firebase 13.5, `@supabase/supabase-js` 2.109, `@google/genai` 3.9, Express 4.21, `ws` 8.23, `three` 0.187, `motion`, `gsap`, `lucide-react`, `tsx`, TypeScript 7, Node engine `>=24.12`.

**Active Android (`android/app/build.gradle.kts`):** AGP 8.6.1, Kotlin 2.0.21, Gradle 8.9, JDK 17, compileSdk/target 35, minSdk 23, `androidx.core:core-ktx:1.13.1`, `appcompat:1.7.0`, `activity-ktx:1.9.3`, `androidx.webkit:webkit:1.12.1`.

**JARVIS archive:** AGP (root), Kotlin + kapt, AppCompat, Material, ConstraintLayout, Lifecycle VM/LiveData, RecyclerView, Coroutines, OkHttp 4.12, Gson, `androidx.webkit:1.12.0`, JNA, Vosk 0.3.75, Room 2.6.1, Security-Crypto 1.1.0-alpha06, JUnit 4.

**Full-stack archive:** Cloudflare Worker + D1, Wrangler 3.114, Safepay, Firebase owner auth, headless Chromium tests.

---

## 12. Recommended upgrade sequence (adapted, not skipping phases)

| Phase | Action | Status |
|---|---|---|
| 0 | Complete repository audit | ✅ this document |
| 1 | Backup/checkpoint + **canonical source decision** | 🟡 tag created; owner decision pending |
| 2 | AURA AI brand migration (preserve IDs/contracts) | ⏸ blocked by Phase 1 |
| 3 | Zoya centralized persona config | ⏸ |
| 4 | Yaaddasht memory upgrade on existing store | ⏸ |
| 5 | Task automation upgrade | ⏸ |
| 6 | Tool registry + 60+/100-tool inventory (verify individually) | ⏸ |
| 7 | AI Brain + multi-step execution | ⏸ |
| 8 | Voice engine (Hey Zoya, languages, barge-in) | ⏸ |
| 9 | Screen intelligence / Accessibility | ⏸ |
| 10 | Proactive intelligence | ⏸ |
| 11 | Study Mode | ⏸ |
| 12 | Security + backend | ⏸ |
| 13 | Subscription + admin panel | ⏸ |
| 14 | Performance | ⏸ |
| 15 | Regression testing | ⏸ |
| 16 | Final build + delivery | ⏸ **APK only after explicit approval** |

### Must-preserve identifiers (do not blindly rename)
`ai.nayra.app` (active applicationId/namespace), `com.jarvis.assistant` (archived), Firebase project `imagined-vertex-m9brs`, Firestore DB `ai-studio-remixnayraai-64fc594d-ea30-4d3b-a960-c965eac571c5`, Supabase table `public.nayra_user_data`, `admin_roles`, local `data/maya-store.json`, API prefixes `/api/maya/*`, `/api/assistant/*`, `/api/providers/*`, `/api/agent/*`, `/api/mcp`, `/api/admin/overview`, `/ws/live`, `/ws/bridge`, Cloudflare `orvex` D1, invoice prefix `NAYRA-INV-`.

---

## 13. Acceptance-criteria mapping (current state)

| Criterion | Current |
|---|---|
| Existing application intact | ✅ active source unchanged in Phase 0 |
| Branding AURA AI / tagline | ❌ 0 occurrences |
| Zoya assistant / Abdurrehman Sir | ❌ 0 occurrences |
| Existing UI preserved | ✅ (active PWA UI intact) |
| 60+ tools audited & preserved | 🟡 20 active declared; 100 claimed in archive, not individually verified |
| AI Brain upgraded | ❌ |
| Multi-step execution verified | ❌ (archive has engine, not integrated) |
| Voice tested | 🟡 native STT/TTS in v2; no wake word / Urdu tests |
| Memory + tasks integrated | 🟡 basic only |
| Backend works | ✅ lint/test/build; runtime needs keys |
| Database/accounts compatible | ✅ identifiers catalogued |
| Subscription operational | ❌ not in active app; price conflict |
| Admin panel operational | 🟡 archived admin exists; active only `/api/admin/overview` |
| Security tested | 🟡 static audit only |
| Regression tests pass | ✅ 17/17 web tests; no native tests run |
| Final build | ⏸ intentionally not built |

---

## 14. Modified file inventory (Phase 0)

| File | Change |
|---|---|
| `AURA-AI-PHASE0-AUDIT.md` | Added (this report) |
| git tag `aura-phase0-checkpoint` | Local checkpoint at `fe735aa` |

**No source files, no workflow, no APK changed.**

---

## 15. Known limitations / evidence rules

- Static audit only. JARVIS archive was extracted to `/tmp/aura-audit` for reading, **not** built or tested.
- No Android SDK/Gradle run in Phase 0; no claim that 100 archived tools work.
- Connected apps (Dropbox / Google Drive / Supabase / Vercel) were not enumerated for additional source archives; if the real "existing project" lives there, it must be pulled before Phase 2.
- No backend URL, provider keys, Safepay keys or release keystore are available.
- `npm test` (17/17) and CI run `49889168739` are from previous turns, not re-run as a new build in Phase 0.

---

## 16. Rollback instructions

```bash
cd /home/user/Rgs-ai
git reset --hard aura-phase0-checkpoint      # local tag at fe735aa
# or, to keep this audit doc but revert any later source edits:
git checkout aura-phase0-checkpoint -- nayra-ai android .github
```

---

## 17. Decisions required before Phase 1 → 2

1. **Canonical source:** active `nayra-ai/` + `android/` WebView app, or archived JARVIS native app, or a hybrid merge, or another cloud archive?
2. **Subscription prices:** PKR 300/1499 (master prompt) or PKR 999/2499/4999 (archived spec)? Business rules must not change without explicit authorization.
3. **Integration scope for Phase 2:** branding-only first, or branding + Zoya persona in one checkpoint?
4. **APK:** must remain **not built** until you explicitly say so.
