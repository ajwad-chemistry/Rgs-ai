# AURA AI — Phase 1: Preservation Checklist (Must Never Be Broken)

Before any Phase 2 edits, every item below MUST remain intact:

1. **Identifiers & Namespaces**
   - `android/app/build.gradle.kts`: `applicationId = "ai.nayra.app"`, `namespace = "ai.nayra.app"`
   - `aura-engine/app/build.gradle.kts`: `applicationId = "com.jarvis.assistant"`, `namespace = "com.jarvis.assistant"`
   - Preserved JS globals: `window.NAYRA_CLOUD`, `window.NAYRA_NATIVE`, `window.NAYRA_NATIVE_HOOKS`, `window.NAYRA_API_BASE`, `window.NAYRA_WS_BASE`, `window.NAYRA_BACKEND_READY`, `window.NAYRA_RESOLVE_URL`, `window.NAYRA_HYPNOSIS`, `window.AURA_BRAND`, `window.AURA_VOICE`
2. **Firebase Super Admin Contract (`imagined-vertex-m9brs`)**
   - Named Firestore DB ID: `ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303` (NEVER `(default)`)
   - `/users/{uid}` strict create/update payload boundaries (`hasOnly` rule compliance; never write locked fields from client)
   - `/announcements` always queried with `where('active', '==', true)`
   - `/users/{uid}/messages` read receipts update ONLY `deliveryStatus` and `readAt`
3. **Live Supabase Project (`bxmofvjkaimwcbgnhuxk`)**
   - Preserve all 13 `public` tables, foreign keys (`profiles.id -> auth.users(id)`), triggers (`handle_new_user`), RPCs (`is_staff()`, `is_super_admin()`, `aura_effective_status()`), and RLS policies.
4. **Product & Branding Identity**
   - App: **AURA AI** · Tagline: **Now Aura in Your Pocket.** · Assistant: **Zoya** · Owner: **Abdurrehman Sir**
   - Subscription policy: **100% Free** (`policy: "free"`, `enforcePayment: false`)
   - Visual identity: Black/Crimson interactive Reactor Orb home theme (`#050507`, `#FF1E42`) + Light Settings Drawer
5. **Synced Config & Catalog Contracts**
   - Byte-identical across `aura-core/`, `nayra-ai/server/lib/aura/`, and `aura-engine/app/src/main/assets/`: `aura-config.json`, `tool-catalog.json`, `droidpod-tools.json`.
6. **Existing APIs, Data & Regression Gates**
   - All 45 legacy `/api/*` routes, 62 `/api/aura/*` routes, 6 `/admin/*` routes, `data/maya-store.json` + per-UID files, and `sources/` reference archives.
   - All `12` checks in `scripts/verify-aura-regression.mjs` and `scripts/check-aura-native.sh`.
   - Manual-only APK policy: `.github/workflows/build-apk.yml` must only dispatch upon explicit `BUILD` confirmation.
