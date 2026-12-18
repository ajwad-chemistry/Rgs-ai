# AURA AI — Full Repository & Infrastructure Audit Report

- **Product:** AURA AI — *"Now Aura in Your Pocket."*
- **Assistant Persona:** Zoya
- **Creator / Owner:** Abdurrehman Sir
- **Subscription Policy:** 100% Free (`policy: "free"`)
- **Audit Baseline Commit:** `a3222f6` (checkpoint tag `aura-master-pre-audit`)

## 1. Audited Codebase & Architecture Surfaces

| Surface | Location | Purpose | Status at Audit |
|---|---|---|---|
| Android WebView Shell | `android/app/src/main/java/ai/nayra/app/MainActivity.kt` | Bundles built PWA via `WebViewAssetLoader` (`appassets.androidplatform.net`), OAuth popup handling, native `TextToSpeech` + `SpeechRecognizer`, Android Permissions Hub | Active; upgraded with `AudioManager` audio focus, TTS barge-in, and duplicate STT transcript debounce |
| Native Engine Tree | `aura-engine/app/src/main/java/com/jarvis/assistant/` | Preserved native JARVIS/AURA Kotlin services, `AuraConfig.kt`, `AuraSuperAdminContract.kt`, `AuraVoice.kt`, accessibility & automation modules | Active & preserved |
| Web Frontend / PWA | `nayra-ai/index.html`, `nayra-ai/src/` | Reactor Orb UI (black/crimson theme), light settings drawer, Firebase Google Auth, Super Admin Firestore sync, embedded in-app `LocalEmbeddedBackend` | Active; upgraded with home quick composer, multi-conversation management, Aura Hub tab, and full Profile/Privacy view |
| Express Backend | `nayra-ai/server.ts`, `nayra-ai/server/lib/` | Unified AI router (12 providers), Gemini Search + Function Calling, `/api/aura/*` subsystems, `/admin/*` Super Admin routes, WebSocket bridge | Active; upgraded with server-side Supabase UID sync + combined Firestore/Supabase moderation enforcement |
| Firebase Super Admin | Project `imagined-vertex-m9brs`, named DB `ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303` | Mandatory verified Google Sign-In, `/users/{uid}` status (`active`/`suspended`/`banned`), `/users/{uid}/messages`, `/announcements` (`active == true`) | Active & strictly bound |
| Supabase Cloud Monitoring | Project `bxmofvjkaimwcbgnhuxk` (`ap-southeast-1`, Postgres `17.12.0.002`) | Existing 9 tables (`profiles`, `admin_roles`, `admin_audit_logs`, `backup_metadata`, `cloud_events`, `cloud_requests`, `nayra_user_data`, `privacy_consents`, `storage_usage`) + 3 existing migrations | Audited live; extended safely with migration `202612160001_aura_firebase_bridge_and_moderation.sql` |

## 2. Gaps Identified & Resolved

1. **Firebase UID ↔ Supabase Mapping:** Added `profiles.firebase_uid` unique partial index and `server/lib/aura/supabaseBridge.ts` (`POST /api/account/sync`) using `SUPABASE_SERVICE_ROLE_KEY` strictly on the server while keeping existing `profiles.id` (`auth.users.id`) UUID FKs intact.
2. **Server-Side Moderation Enforcement:** Express `/api/*` middleware now calls `checkCombinedServerModeration(actor.uid)` across Firestore and Supabase, automatically restoring expired suspensions and returning HTTP `403` (`ACCOUNT_BANNED` / `ACCOUNT_SUSPENDED`) on blocked actors.
3. **Complete Profile & Privacy Controls:** Added copyable Firebase UID, created/last-login timestamps, real AI & tool usage counters, privacy & notification toggles, and JSON data export (`/api/maya/export`).
4. **Home Composer & Conversation Management:** Added persistent home quick-chat bar, Stop generation button, multi-conversation create/search/rename/switch/delete, message timestamps, Share, Regenerate, and error Retry.
5. **Discoverable Aura Hub:** Added the `Aura Hub` tab surfacing Yaaddasht memories, tasks/reminders, `/api/aura/tools`, and live system diagnostics.
6. **Android Voice Focus & Debounce:** Added `AudioManager` transient focus lifecycle and 1.8s duplicate STT transcript suppression in `MainActivity.kt`.
