# Google Login & Trusted Backend UID Report

## 1. Google Login & Session Lifecycle
- **Web / WebView Layer (`nayra-ai/src/main.tsx`, `nayra-ai/index.html`):**
  - Mandatory verified Google Sign-In gate (`#aura-auth-gate`) backed by Firebase Auth (`browserLocalPersistence`) with popup handling inside `MainActivity.kt` (`onCreateWindow` OAuth WebView dialog).
  - Supports session persistence, clean sign-out (`NAYRA_CLOUD.signOut()`), duplicate sign-in guard, and unauthorized-domain error recovery hints.
- **Native Jetpack Compose Layer (`android/app/src/main/java/ai/nayra/app/AuraComposeScreens.kt`):**
  - `GoogleLoginStep` provides native entry for Google Sign-In (`callbacks::onTriggerGoogleSignIn`) bridged to `window.NAYRA_NATIVE_HOOKS.onNativeTriggerSignIn`.
  - Settings Section 1 exposes active account email, display name, trusted `auraUid`, and sign-out controls.

## 2. Trusted Backend UID Generation (No Fake UIDs)
- **Format:** `AURA-XXXX-XXXX` generated exclusively server-side via `crypto.randomBytes(8)` in `generateTrustedAuraUid()` (`nayra-ai/server/lib/aura/supabaseBridge.ts`), omitting ambiguous glyphs (`0, 1, I, O`).
- **Database Enforcement (`nayra-ai/supabase/migrations/202612160002_aura_uid_privacy_and_profile.sql`):**
  - Applied live to Supabase project `bxmofvjkaimwcbgnhuxk`:
    - `public.profiles.aura_uid` (`text`)
    - Unique partial index `profiles_aura_uid_uq` (`WHERE aura_uid IS NOT NULL`)
    - Trigger `profiles_aura_uid_immutable_tg` (`enforce_immutable_aura_uid()`) preventing post-creation modification of `aura_uid`.
- **5-Stage UID Provisioning UI & Retry Handling:**
  - WebView `#aura-uid-loading-gate` and Compose `UidProvisioningStep` track stages 1–5 (`Verify Google session` -> `Authenticate Firebase token` -> `Reach backend authority` -> `Provision immutable AURA UID` -> `Finalize onboarding state`) with explicit retry (`Retry UID Setup`) and sign-out options on failure.
  - Standalone `nayra-ai/src/localBackend.ts` `POST /api/account/sync` returns `auraUid: null`, `synced: false`, `uidProvisioningStatus: 'unavailable'` when unauthenticated — **never** fabricating a local UID.
- **Server Route (`POST /api/account/sync` in `nayra-ai/server/lib/aura/superAdminRoutes.ts`):**
  - Requires verified Firebase ID token (when auth configured), rejects unverified callers with `uidProvisioningStatus: 'unauthenticated'`, persists generated `auraUid` once into `store.profile.auraUid`, and returns `uidProvisioningStatus: 'verified'`.
