# Backend & Admin Parity Integration Report

## 1. Live Supabase Migration (`bxmofvjkaimwcbgnhuxk`)
Applied `nayra-ai/supabase/migrations/202612160002_aura_uid_privacy_and_profile.sql`:
- Added 10 columns to `public.profiles`: `aura_uid`, `age`, `about_me`, `user_role`, `share_profile_with_ai`, `privacy_policy_version`, `privacy_consent_at`, `location_mode`, `enabled_personalities`, `personality_configs`.
- Enforced uniqueness (`profiles_aura_uid_uq`), value checks (`age`, `user_role`, `location_mode`), and immutability trigger (`profiles_aura_uid_immutable_tg`).

## 2. Express Backend & Embedded LocalBackend Parity
- **`nayra-ai/server/lib/providers.ts` & `nayra-ai/server.ts`:** Updated default Gemini model from legacy `gemini-4-hydrogen` / `gemini-3.5-transcribe` to `gemini-2.5-flash`.
- **`nayra-ai/server/lib/aura/supabaseBridge.ts` & `superAdminRoutes.ts`:**
  - `POST /api/account/sync` generates/persists immutable `auraUid` (`AURA-XXXX-XXXX`) when authenticated and returns `uidProvisioningStatus` (`verified` / `unauthenticated`), never trusting or returning fake client UIDs.
- **`nayra-ai/server.ts` & `nayra-ai/src/localBackend.ts`:**
  - Added `POST /api/maya/privacy-consent` (validates explicit `accepted === true`, records version + timestamp, syncs to Supabase when configured).
  - Extended `PATCH /api/maya/profile` (age 13–120 check, userRole allowlist, `shareProfileWithAi`, `locationMode`, `enabledPersonalities`, `personalityConfigs`, disabled-personality guard).
  - Synced multi-conversation `/api/conversations*`, `/api/assistant/regenerate`, and `GET /api/maya/export` (without leaking API keys).
- **`nayra-ai/.env.example`:** Documented server-only `SUPABASE_SERVICE_ROLE_KEY`, `FIREBASE_SERVICE_ACCOUNT_JSON`, and `AURA_BACKEND_ADMIN_TOKEN`.
- **Admin Surface Protection:** Client-side `#admin-shortcut-card` in `nayra-ai/index.html` now checks `/api/aura/admin/overview` and only reveals diagnostics for server-verified admins (`BUG-05` fixed).
