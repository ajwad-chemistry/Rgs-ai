# Privacy Policy & Explicit Consent Report

## 1. Versioned Privacy Policy
- **Canonical Policy Version Constant:** `CURRENT_PRIVACY_POLICY_VERSION = '2026.12.1'` in `nayra-ai/server/lib/personalities.ts`, mirrored in `nayra-ai/index.html`, `nayra-ai/src/localBackend.ts`, and `AuraOnboardingModels.kt`.
- **Disclosures Covered:**
  1. Local-first storage of provider API keys, Yaaddasht memories, tasks, and local conversation logs.
  2. Google account verification + immutable backend `AURA UID` (`AURA-XXXX-XXXX`) and moderation status sync.
  3. Optional profile fields (`Name`, `Age`, `About Me`, `Role`) with `shareProfileWithAi` opt-out and strict `<13` age gate.
  4. Data export (`GET /api/maya/export`) and local chat history clearing (`DELETE /api/maya/history`).

## 2. Explicit Consent Flow & Persistence
- **UI Gates:**
  - WebView modal `#aura-privacy-gate` with unchecked-by-default checkbox `#aura-privacy-checkbox`; clicking Accept without checking displays an explicit validation error.
  - Native Jetpack Compose `PrivacyPolicyStep` with unchecked `Checkbox` and error validation before `callbacks.onAcceptPrivacyPolicy()`.
- **Backend Endpoints:**
  - `POST /api/maya/privacy-consent` (implemented in both `nayra-ai/server.ts` and `nayra-ai/src/localBackend.ts`):
    - Rejects `{ accepted !== true }` with `HTTP 400`.
    - Records `privacyPolicyVersion` and `privacyConsentAt` timestamp.
    - In `server.ts`, when `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` are configured and Firebase UID is verified, also calls `persistSupabasePrivacyConsent()` in `supabaseBridge.ts` to write both `public.profiles` (`privacy_policy_version`, `privacy_consent_at`) and `public.privacy_consents` (`uid`, `consent_version`, `consent_type`, `consented_at`).
- **Tests Verified:**
  - `superAdminAndLocalBackend.test.ts` test #89 confirms `400` on `accepted: false` and `200` with `policyVersion === '2026.12.1'` on `accepted: true`.
