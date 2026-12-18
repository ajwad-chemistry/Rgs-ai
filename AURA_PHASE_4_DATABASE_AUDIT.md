# AURA AI — Phase 4 Database Audit

## 1. Supabase (`bxmofvjkaimwcbgnhuxk`)

- **Schema Migration Preserved:** `nayra-ai/supabase/migrations/202612160002_aura_uid_privacy_and_profile.sql` applied on live database (`public.profiles`: `aura_uid`, `age`, `about_me`, `user_role`, `share_profile_with_ai`, `privacy_policy_version`, `privacy_consent_at`, `location_mode`, `enabled_personalities`, `personality_configs`, immutable `aura_uid` trigger, unique index).
- **Data Integrity:** Zero destructive migrations or resets performed. Existing rows preserved.
- **Email-Lookup Safety (`BUG-P4-04`):** `syncFirebaseActorToSupabase` now refuses to link an email-matched row if it is already bound to a different `firebase_uid`.

## 2. Firebase Firestore (`imagined-vertex-m9brs` / `ai-studio-auraaisuperadmin-...`)

- **Rules Verification (`firestore.rules.test.ts` #1–#4):**
  - Default-deny safety net verified.
  - Verified email auth required.
  - Immutable `ownerId`/`createdAt`, terminal mission lock, no blanket list queries, all subcollection queries scoped to `ownerId == uid`.
  - Super Admin `/users/{uid}` schema & locked moderation/usage field invariants verified (`tests #81–#84`).

## 3. Client Local Storage (`LocalEmbeddedBackend`)

- **User Isolation:** Scoped by active user UID (`nayra_embedded_backend_v1::${uid}`), verified by `superAdminAndLocalBackend.test.ts` test #90 (`user_alpha` vs `user_beta` isolation).
- **Backup & Export:** JSON export via `/api/maya/export` and memory backup/restore via `/api/aura/memory/backup` & `/restore` preserve existing records (`test #18`, `test #88`).
