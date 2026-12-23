# AURA AI — Phase 1: Security & Privacy Audit

## 1. Verified Security Controls

| Control | Scope | Verified Implementation |
|---|---|---|
| **Verified Google Auth** | Firebase Auth + Express | Client enforces `user.emailVerified`; `verifyFirebaseIdToken()` checks RS256 signature via Google SecureToken certs, `aud`, `iss`, `exp`, `iat`, `sub`, and `email_verified === true`. |
| **Strict Firestore Field Boundaries** | `src/superAdminContract.ts` + `firestore.rules` | Client `/users/{uid}` updates cannot modify locked fields (`uid`, `email`, `status`, `aiUsageCount`, `toolExecutionCount`, `banReason`, `suspendReason`, `suspendExpiresAt`, `createdAt`). `firestore.rules` uses global default-deny + owner scoping. |
| **Named Firestore Isolation** | `src/firebase.ts`, `superAdminRoutes.ts` | Locked to `ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303`; never touches `(default)`. |
| **Supabase RLS (`bxmofvjkaimwcbgnhuxk`)** | Live Postgres (`13` tables) | All `13` `public` tables have `rowsecurity = true` (`FORCE ROW LEVEL SECURITY` on `nayra_user_data`, `admin_roles`, `aura_*`). |
| **Server Moderation Gate** | `server.ts`, `supabaseBridge.ts`, `superAdminRoutes.ts` | Returns `403` for `banned` or active `suspended` actors; auto-restores expired suspensions. |
| **Admin Token Guard** | `superAdminRoutes.ts` | Constant-time `crypto.timingSafeEqual` against `AURA_BACKEND_ADMIN_TOKEN`; returns `503` if unset, `401` if invalid. |
| **Secret Protection & Vault** | `providers.ts`, `memoryExtractor.ts`, `localBackend.ts`, `security.ts` | Server provider keys AES-256-GCM encrypted (`ProviderKeyVault`); password/OTP/PIN/key patterns blocked from memory; `/api/maya/export` excludes user API keys; SSRF guard validates external URLs. |
| **WebView Origin & Traffic Policy** | `MainActivity.kt`, `AndroidManifest.xml` | `usesCleartextTraffic="false"`, `MIXED_CONTENT_NEVER_ALLOW`, `allowFileAccess=false`, `NAYRA_NATIVE` TTS/STT methods gated by `isAssetOrigin()` (`https://appassets.androidplatform.net`). |

## 2. Security Risks & Hardening Items Identified

1. **Public Web Config vs Server Secrets:** `firebase-applet-config.json` contains public Firebase Web SDK identifiers (safe/intended for client apps). No `SUPABASE_SERVICE_ROLE_KEY` or `FIREBASE_SERVICE_ACCOUNT_JSON` was found in client assets or git. Ensure production deployments set `NODE_ENV=production` so `resolveActorFromRequest` never falls back to `local-preview`.
2. **Client-Side Key Storage in Embedded Mode:** In standalone APK mode (`localBackend.ts`), user-provided AI keys are stored in WebView `localStorage['aura_embedded_store_v1']` (unencrypted on device disk outside Android Keystore, though scoped to app sandbox with `allowBackup="false"`).
3. **Express `resolveServerRole` Admin Allowlist:** `server.ts` `/api/admin/overview` checks `NAYRA_ADMIN_UIDS` / `NAYRA_ADMIN_EMAILS` env or Supabase `admin_roles` when `authMode === 'supabase'`; Firebase-authenticated owners also need `NAYRA_ADMIN_UIDS` / `NAYRA_ADMIN_EMAILS` configured to access `/api/aura/admin/overview`.
4. **OAuth Popup WebView:** `MainActivity.kt` enables `setSupportMultipleWindows(true)` for Google Sign-In; its popup `shouldOverrideUrlLoading` permits `http` and `https` schemes inside the popup — restricting popup schemes to `https` only is recommended for stricter hardening.
