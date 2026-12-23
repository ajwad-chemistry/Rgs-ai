# Phase 2 — Phase 3 Implementation Blueprint

## 1. Execution Sequence (In-Place Upgrade, Reversible Checkpoints)

1. **Preconditions & Checkpoint:**
   - Verify Phase 1 & Phase 2 reports exist and read live source (`android/`, `nayra-ai/`, `aura-engine/`).
   - Commit/tag checkpoint before Phase 3 edits.
2. **Backend Parity & Trusted UID Provisioning (`nayra-ai/server.ts`, `src/localBackend.ts`, `server/lib/aura/supabaseBridge.ts`):**
   - Fix **BUG-02** (add `/api/conversations*`, `/api/assistant/regenerate`, `/api/maya/export` to `server.ts`) and **BUG-03** (align Gemini default model strings to `gemini-2.5-flash`).
   - Implement trusted backend UID generation (`AURA-XXXX-XXXX` immutable `aura_uid` / server-generated canonical UID in `POST /api/account/sync` persisted in Supabase `profiles` + server store; never trust client-supplied fake UIDs; surface retry/recovery on backend failure).
   - Add privacy consent version/timestamp persistence & age/role/aboutMe profile fields (`POST /api/maya/privacy-consent`, `PATCH /api/maya/profile`).
3. **Restore Three Personalities (`Zoya` + `Ayesha`, `Abubakkar`, `Rasheed`):**
   - Inspect existing `nayra-ai/server/lib/personalities.ts` and `aura-engine/` configs; restore **Ayesha**, **Abubakkar**, and **Rasheed** alongside **Zoya** with per-personality prompts, voice/language defaults, greetings, and Settings enable/disable toggles (disabled personalities never selectable as active).
4. **Native Android Jetpack Compose Core Foundation + Onboarding + Light Red UI (`android/`):**
   - Upgrade `android/app/build.gradle.kts` cleanly with Jetpack Compose (`compose = true`), Material 3, Navigation, and `DataStore`/Preferences while preserving `applicationId = "ai.nayra.app"` and `MainActivity` WebView Orb runtime!
   - Build native Compose screens using exact **Light Red** tokens (`#FCEBEC` background, `#F5C8CB` cards, `#EFA0A6` accent, `#C93645` primary, `#292929` text — zero pink):
     1. Mandatory Google Login (`Firebase Auth` / Credential Manager + WebView fallback)
     2. Backend UID Loading Screen (5 stages: *Authenticating → Checking account → Generating UID → Synchronizing → Preparing profile* + retry/recovery)
     3. Versioned Privacy Policy & Explicit Consent Gate (with optional location disclosure)
     4. Native Profile Setup (`Name`, `Age`, `About Me`, `Role`)
     5. Personality Selection (Zoya, Ayesha, Abubakkar, Rasheed)
     6. Android Permission Center (9 permissions with real OS checks, purpose, enable action, System Settings shortcut, recheck — fixing **BUG-01** manifest declarations for Accessibility/NotificationListener/Overlay!)
     7. Organized 15-Section Light Red Settings Architecture mapped 1:1 to real app & backend state.
5. **Sync Light Red UI & Fixes in `nayra-ai/index.html`:**
   - Replace residual pink/amber accents in Settings/Onboarding with exact Light Red tokens while preserving the black/crimson Reactor Orb main screen.
   - Fix **BUG-04** (`refreshAgentJobs`), **BUG-05** (`#admin-shortcut-card` visibility for verified admins), **BUG-06** (`usage` in `getPublicState`), **BUG-08** (`.env.example`).
6. **Verification & Regression Testing:**
   - Run `tsc --noEmit`, `npm test`, `npm run build`, `verify-aura-config.mjs`, `check-aura-native.sh`, `verify-aura-regression.mjs`, and Android Gradle unit/UI tests where tooling is available (honestly reporting any environment limits if Android SDK/device is absent).
   - Generate all 10 Phase 3 reports and stop before Phase 4.
