# AURA AI — Master Bug Register (`BUG-M01` – `BUG-M10`)

- **Audit & Repair Branch:** `arena/60821046-rgs-ai`
- **Pre-Repair Checkpoint Tag:** `aura-pre-repair-checkpoint` (`3f4b2a2`)
- **Date:** 2026-12-16
- **Scope:** Full 16-subsystem audit (A–P: Startup/Lifecycle, UI/Navigation, Google Auth/UID, Privacy/Consent, Permissions, Voice Engine, Floating Orb & HUD, AI Brain & Orchestration, Tools Registry, Skills & Workflows, Task Engine & Scheduling, Memory & Database, Backend & API, Admin & Subscription Backend, Performance & Stability, Security)

## Summary Table

| ID | Severity | Subsystem(s) | Summary | Status | Evidence |
|---|---|---|---|---|---|
| `BUG-M01` | CRITICAL | C. Auth, L. Storage, B. UI | Cross-account `localStorage` & DOM leak on Google sign-out / account switch | FIXED & VERIFIED (Unit Test) | `nayra-ai/src/localBackend.ts`, `nayra-ai/src/main.tsx`, `nayra-ai/index.html`, `superAdminAndLocalBackend.test.ts` (#90) |
| `BUG-M02` | CRITICAL | C. Google Auth & UID | `#aura-uid-loading-gate` unreachable dead UI & remote `/api/account/sync` `auraUid` ignored by UI | FIXED & VERIFIED (TS/Static) | `nayra-ai/src/main.tsx` (`runTrustedUidSync`, `onUidProvisioningChange`), `nayra-ai/index.html` (`syncUidProvisioningGateUI`, retry/sign-out handlers) |
| `BUG-M03` | CRITICAL | D. Privacy & Consent, I. Tools | Missing `privacyPolicyVersion === '2026.12.1'` re-consent gate & `get_location` bypassed `locationMode === 'none'` | FIXED & VERIFIED (TS/Static) | `nayra-ai/index.html` (`syncAuthGateAndAccountUI`, `deviceActionCtrl.get_location`) |
| `BUG-M04` | HIGH | C. Auth, A. Android WebView | OAuth popup `WebView` lacked Cancel header bar, `databaseEnabled = true`, and main-frame error recovery toast | FIXED (Kotlin Static Checked; Device `NOT PERFORMED`) | `android/app/src/main/java/ai/nayra/app/MainActivity.kt` |
| `BUG-M05` | HIGH | F. Voice Engine | Missing 15s native STT timeout, silent `wakeCtrl` no-op in Android WebView, `onPause()` recognizer/audio-focus leak | FIXED (TS/Kotlin Static Checked; Device `NOT PERFORMED`) | `nayra-ai/index.html` (`nativeListenTimer`, `wakeCtrl.start`), `MainActivity.kt` (`onPause` -> `stopListeningInternal`) |
| `BUG-M06` | HIGH | G. Floating Orb & HUD, E. Permissions | `AuraOverlayService` empty shell, missing `onNewIntent` for `ACTION_AURA_VOICE_TAP`, missing `location` row & Floating Bubble toggle in `renderPermissionsHub()`, missing `#hero-wrap` 600ms long-press | FIXED (TS/Kotlin Static Checked; Device `NOT PERFORMED`) | `AuraServices.kt` (`WindowManager` orb bubble), `MainActivity.kt` (`onNewIntent`, `startFloatingOrb`, `stopFloatingOrb`, `requestLocationPermission`), `nayra-ai/index.html` |
| `BUG-M07` | HIGH | M. Backend & API, N. Admin | Embedded offline backend returned 404 for `/api/aura/admin/overview`, `/api/aura/voice/config`, `/api/aura/memory/status`, and `/api/aura/tasks` | FIXED & VERIFIED (Unit Test) | `nayra-ai/src/localBackend.ts`, `superAdminAndLocalBackend.test.ts` (#90) |
| `BUG-M08` | MEDIUM | B. UI/Navigation, L. Conversations | `'New Chat with Zoya'` conversations were not auto-titled by `/api/assistant/chat` (only `'Zoya Chat'`), and gate visibility precedence needed stabilization | FIXED & VERIFIED (TS/Static) | `nayra-ai/server.ts`, `nayra-ai/index.html` |
| `BUG-M09` | MEDIUM | O. Performance & Stability | Uncancelled `pendingTtsTimer` in `voiceCtrl`, `checkDueTasks()` firing while `document.hidden`, missing `onPause()` voice cleanup | FIXED & VERIFIED (TS/Kotlin Static) | `nayra-ai/index.html`, `MainActivity.kt` |
| `BUG-M10` | LOW/MEDIUM | A. Android Compatibility (`targetSdk 35`) | Verified `onNewIntent(intent: Intent)` non-null Kotlin signature, `TYPE_APPLICATION_OVERLAY` / `TYPE_PHONE` SDK branching, and `Settings.canDrawOverlays` enforcement | FIXED & VERIFIED (Kotlin Static Checked) | `MainActivity.kt`, `AuraServices.kt` |

---

## Detailed Defect Notes

### `BUG-M01` [CRITICAL] — Cross-Account Local Storage & DOM Leak
- **Root Cause:** `LocalEmbeddedBackend` used a fixed `nayra_embedded_backend_v1` `localStorage` key regardless of active user, and `mayaCtrl.bindCloudHooks()` did not clear DOM chat messages, active conversation ID, or pending attachments when switching accounts.
- **Fix:** Added `setActiveUserScope(uid)` / `getActiveUserScope()` in `nayra-ai/src/localBackend.ts` with scoped key `nayra_embedded_backend_v1::${uid}` and one-time safe `legacy_claimed` migration (`nayra_embedded_backend_legacy_claimed_v1`) so existing single-user data is preserved without leaking across subsequent accounts. Connected `onAuthStateChanged` / `signOut` / Supabase auth events in `nayra-ai/src/main.tsx` to `localBackend.setActiveUserScope(...)`. Reset `#chat-messages`, `activeConversationId`, and `pendingAttachment` on account transition in `nayra-ai/index.html`.
- **Verification:** `superAdminAndLocalBackend.test.ts` test #90 confirms memories created under `user_alpha` are isolated (`0` returned) when scoped to `user_beta`.

### `BUG-M02` [CRITICAL] — `#aura-uid-loading-gate` Dead Code & Trusted UID Provisioning
- **Root Cause:** `#aura-uid-loading-gate` and `#aura-uid-retry-btn` / `#aura-uid-signout-btn` existed in `nayra-ai/index.html` but had no state listener or handlers; `NAYRA_CLOUD` never synchronized `/api/account/sync` `auraUid` into UI state.
- **Fix:** Implemented `UidProvisioningSnapshot` (`idle` / `checking` / `creating` / `ready` / `error`), `runTrustedUidSync`, `onUidProvisioningChange`, `getUidProvisioningState`, and `retryUidProvisioning` in `nayra-ai/src/main.tsx`, plus `syncUidProvisioningGateUI` and button bindings in `nayra-ai/index.html`. Never generates fake client UIDs (`AURA-XXXX-XXXX` remains strictly server/DB-generated).

### `BUG-M03` [CRITICAL] — Privacy Version Re-Consent & Location Policy Enforcement
- **Root Cause:** `syncAuthGateAndAccountUI()` only checked `privacyPolicyAccepted === true` without comparing `privacyPolicyVersion === '2026.12.1'`. `deviceActionCtrl.get_location` invoked geolocation even when `profile.locationMode === 'none'`.
- **Fix:** Required `privacyPolicyAccepted === true && privacyPolicyVersion === '2026.12.1'` in `syncAuthGateAndAccountUI()`, re-evaluated gates inside `mayaCtrl.applyServerState()`, and enforced `locationMode !== 'none'` in `deviceActionCtrl.get_location`.

### `BUG-M04` [HIGH] — Android WebView OAuth Popup Usability & Error Recovery
- **Root Cause:** `onCreateWindow` popup `WebView` had no toolbar/Cancel action, lacked `databaseEnabled = true`, and did not report main-frame network failures.
- **Fix:** Wrapped popup `WebView` in a Light Red (`#FCEBEC` / `#F5C8CB` / `#C93645`) header with a **Cancel** button, enabled `databaseEnabled = true`, and added `onReceivedError` user feedback.

### `BUG-M05` [HIGH] — Voice Engine Watchdogs, Lifecycle Cleanup & Honest Wake-Word Status
- **Root Cause:** Native speech capture could hang indefinitely if Android callback didn't fire; `pendingTtsTimer` accumulated across rapid taps; `wakeCtrl.start` failed silently inside WebView; `MainActivity.onPause()` left recognizer/audio focus active.
- **Fix:** Added 15s `nativeListenTimer` watchdog and `clearTimeout(pendingTtsTimer)` in `voiceCtrl`; updated `wakeCtrl.start` to display an honest WebView fallback ticker; added `stopListeningInternal()` inside `MainActivity.onPause()`.

### `BUG-M06` [HIGH] — Floating Orb Service (`AuraOverlayService`), `onNewIntent`, Permissions Row, Long-Press
- **Root Cause:** `AuraOverlayService` returned `START_NOT_STICKY` with no `WindowManager` view; `MainActivity` did not handle `onNewIntent` for `ACTION_AURA_VOICE_TAP`; `renderPermissionsHub()` omitted the optional `location` row and Floating Bubble toggle; `#hero-wrap` lacked a 600ms long-press gesture to open the Chat Drawer.
- **Fix:** Implemented single-instance draggable `WindowManager` `AURA` Floating Orb bubble in `AuraOverlayService` (strictly gated on `Settings.canDrawOverlays`), added `onNewIntent` & `NAYRA_NATIVE_HOOKS.onNativeVoiceTap`, exposed `startFloatingOrb()` / `stopFloatingOrb()` / `requestLocationPermission()` on `NativeBridge`, updated `renderPermissionsHub()`, and added `600ms` long-press on `#hero-wrap`.

### `BUG-M07` [HIGH] — Embedded `/api/aura/*` Parity
- **Fix:** Added embedded handlers in `nayra-ai/src/localBackend.ts` for `/api/aura/admin/overview` (403 non-admin denial), `/api/aura/voice/config` (200 with `verifiedOnDevice: false`), `/api/aura/memory/status`, and `/api/aura/tasks`, verified in test #90.

### `BUG-M08`, `BUG-M09`, `BUG-M10` [MEDIUM / LOW]
- Fixed `'New Chat with Zoya'` auto-titling in `nayra-ai/server.ts`, `document.hidden` guard in `checkDueTasks()`, `pendingTtsTimer` cancellation, and `targetSdk 35` `onNewIntent(intent: Intent)` + overlay compatibility in Kotlin.
