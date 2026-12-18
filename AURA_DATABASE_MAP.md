# AURA AI — Phase 1: Database & Persistence Map

## 1. Live Supabase PostgreSQL (`NAYRA Cloud Monitoring` · `bxmofvjkaimwcbgnhuxk`)

Verified live via Supabase SQL inspection (`ap-southeast-1`, Postgres `17.12.0.002`). **All 13 `public` tables have `rowsecurity = true`.**

| Table | Role | Key Columns / Relationships | Migrations |
|---|---|---|---|
| `public.profiles` | Canonical user profile & moderation record | `id uuid PK -> auth.users(id)`, `firebase_uid text` (unique partial index), `email`, `display_name`, `photo_url`, `status` (`active`/`suspended`/`banned`), `ban_reason`, `suspend_reason`, `suspend_expires_at`, `ai_usage_count`, `tool_execution_count`, `last_login_at`, `last_activity_at` | `init_cloud_monitoring_schema` + `202612160001_aura_firebase_bridge_and_moderation` |
| `public.nayra_user_data` | Owner-RLS app sync collections | `uid`, `collection` (`profile`, `memories`, `tasks`, `macros`, `missions`, `journal`, `leads`, `relay`, `chatHistory`, `devices`, `providers`), `item_id`, `data jsonb` | `20261215084127` |
| `public.admin_roles` | Server-verified admin roles | `uid PK`, `role` (`super_admin`, `admin`, `support`, `analyst`) | `20261215084144` |
| `public.admin_audit_logs` | Admin moderation & audit trail | `id`, `actor_uid`, `actor_role`, `action`, `target_uid`, `target_resource`, `metadata` | `init_cloud_monitoring_schema` |
| `public.aura_user_messages` | Direct Super Admin inbox | `id`, `supabase_uid -> profiles(id)`, `firebase_uid`, `title`, `body`, `severity`, `delivery_status`, `read_at` | `20261218024422` |
| `public.aura_announcements` | Global announcements (`active = true` read policy) | `id`, `title`, `body`, `severity`, `active`, `created_by` | `20261218024422` |
| `public.aura_ai_usage_logs` | AI call logs | `id`, `supabase_uid`, `firebase_uid`, `provider_id`, `model_id`, `estimated_tokens`, `status` | `20261218024422` |
| `public.aura_tool_execution_logs` | Tool run logs | `id`, `supabase_uid`, `firebase_uid`, `tool_id`, `outcome`, `duration_ms` | `20261218024422` |
| `public.backup_metadata`, `cloud_events`, `cloud_requests`, `privacy_consents`, `storage_usage` | Cloud monitoring / backup tables | Existing schema preserved intact | `init_cloud_monitoring_schema` |

## 2. Super Admin Firestore (`imagined-vertex-m9brs`)

- **Database ID:** `ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303` (never `(default)`).
- `/users/{uid}`: User identity, `status`, moderation reasons/expiry, `aiUsageCount`, `toolExecutionCount`, `createdAt`, `lastLoginAt`, `lastActivityAt`, `updatedAt`.
- `/users/{uid}/messages/{messageId}`: Super Admin direct inbox messages & read receipts.
- `/announcements/{announcementId}`: Active announcements (`where('active', '==', true)`).
- Legacy user sync subcollections (`nayra-ai/firestore.rules` + `src/firestoreSync.ts`): `profile`, `memories`, `tasks`, `macros`, `missions`, `journal`, `leads`, `relay`, `chatHistory`, `devices`, `providers`.

## 3. Local & Device Persistence

- **Browser / WebView (`localBackend.ts`):** `localStorage['aura_embedded_store_v1']` (profile, 5 Gemini slots, provider keys/prefs, memories, tasks, `conversations`, `activeConversationId`, `chatHistory`, `agentJobs`, `usage`).
- **Express Server (`server.ts`):** `nayra-ai/data/maya-store.json` (`local-preview`) + per-UID SHA-256 JSON files in `nayra-ai/data/users/` + AES-256-GCM encrypted key vault (`ProviderKeyVault`).
- **Android Shell (`android/`):** `SharedPreferences` (`nayra_settings`: `app_url`, `api_base`).
- **Native Engine (`aura-engine/`, unbuilt):** Room v1 (`jarvis_memory.db` via `MemoryDatabase.kt`), `EncryptedSharedPreferences` (`EncryptedMemoryVault.kt`), `AppPreferences.kt`.
