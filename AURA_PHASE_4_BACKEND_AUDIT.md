# AURA AI — Phase 4 Backend Audit

- **Server Entry:** `nayra-ai/server.ts` + `nayra-ai/server/lib/aura/http.ts` + `superAdminRoutes.ts` + `supabaseBridge.ts`
- **Embedded Parity:** `nayra-ai/src/localBackend.ts`

## Route & Middleware Verification

1. **Authentication:**
   - Firebase ID tokens verified cryptographically via Google x509 public certs (`verifyFirebaseIdToken` in `authAndBridge.ts`), requiring RS256, matching `aud`/`iss`, valid `exp`/`iat`, and `email_verified === true`.
   - Local preview anonymous fallback allowed only in local preview mode; production rejects unauthenticated requests (`test #70` verified).
   - Super Admin `/admin/*` endpoints require `timingSafeEqual` Bearer check against `AURA_BACKEND_ADMIN_TOKEN` (`test #86`).
2. **Moderation Enforcement:**
   - `checkCombinedServerModeration` checks both Firestore (`users/{uid}`) and Supabase (`public.profiles`) and auto-restores expired suspensions (`test #83`, `test #87`).
3. **UID Authority:**
   - `/api/account/sync` triggers `syncFirebaseActorToSupabase`, issuing `AURA-XXXX-XXXX` via `crypto.randomBytes` and persisting `profiles.aura_uid` (immutable DB trigger).
   - Guarded `findProfileByEmail` fallback in `supabaseBridge.ts` so it never overwrites a different `firebase_uid` (`BUG-P4-04`).
4. **Embedded Backend (`localBackend.ts`):**
   - Scopes storage per verified UID (`nayra_embedded_backend_v1::${uid}`) with one-time `legacy_claimed` migration.
   - Implements `/api/maya/*`, `/api/providers/*`, `/api/gemini/*`, `/api/assistant/chat`, and `/api/aura/*` parity (`admin/overview` 403, `voice/config`, `memory/status`, `tasks`).
