# AURA AI — Authentication, Firebase-Supabase Bridge & Moderation

## 1. Mandatory Verified Google Sign-In

- Primary identity is **Firebase Authentication (Google Sign-In)** with `emailVerified === true` enforced both client-side (`src/firebase.ts`, `src/superAdminSync.ts`, `#aura-auth-gate`) and server-side (`verifyFirebaseIdToken` in `nayra-ai/server/lib/authAndBridge.ts`).
- WebView OAuth popup support in `MainActivity.kt` (`onCreateWindow`) enables Google Sign-In inside the Android APK.
- Closing Settings without signing in re-engages the Auth Gate (`closeMayaDrawer()` in `nayra-ai/index.html`).

## 2. Firebase UID ↔ Supabase Mapping

- Handled exclusively server-side by `syncFirebaseActorToSupabase()` in `nayra-ai/server/lib/aura/supabaseBridge.ts` and exposed at `POST /api/account/sync`.
- Existing Supabase `auth.users(id)` UUIDs and `public.profiles(id)` foreign keys are preserved; Firebase UIDs map cleanly via `public.profiles.firebase_uid`.

## 3. Moderation Enforcement & Auto-Expiry

- **Client Real-Time Gate:** `SuperAdminSyncManager` subscribes to `/users/{uid}` via Firestore `onSnapshot` and immediately halts voice/chat and locks the UI on `banned` or active `suspended`, scheduling an exact timer to auto-restore access when `suspendExpiresAt` passes.
- **Server Hard Enforcement:** `nayra-ai/server.ts` `/api/*` middleware runs `checkCombinedServerModeration(actor.uid)` across Firestore and Supabase (`checkFirestoreModeration` + `checkSupabaseModeration`). Blocked actors receive HTTP `403` (`ACCOUNT_BANNED` / `ACCOUNT_SUSPENDED`) on `/api/assistant/*`, `/api/aura/*`, `/api/agent/*`, and write endpoints. Expired suspensions automatically restore `status = 'active'` in both stores.
- **Super Admin Endpoints:** `/admin/users/:uid/moderate`, `/admin/messages`, `/admin/announcements`, `/admin/ai/metrics`, `/admin/tools`, `/admin/health` (Bearer `AURA_BACKEND_ADMIN_TOKEN`).
