# AURA AI — Database Schema (Supabase & Super Admin Firestore)

## 1. Live Supabase Schema (`NAYRA Cloud Monitoring` · `bxmofvjkaimwcbgnhuxk`)

### Existing Preserved Tables
- `public.profiles` (`id uuid PK -> auth.users(id)`, `email`, `display_name`, `created_at`, `updated_at`)
- `public.admin_roles` (`uid uuid PK`, `role`, `assigned_by`, `assigned_at`)
- `public.admin_audit_logs` (`id uuid PK`, `actor_uid`, `actor_role`, `action`, `target_uid`, `target_resource`, `metadata`, `ip`, `created_at`)
- `public.nayra_user_data` (`uid`, `collection`, `item_id`, `data jsonb`, `updated_at`) — strict owner RLS
- `public.backup_metadata`, `public.cloud_events`, `public.cloud_requests`, `public.privacy_consents`, `public.storage_usage`

### Additive Migration Applied (`202612160001_aura_firebase_bridge_and_moderation.sql`)
- **`public.profiles` extensions:**
  - `firebase_uid text` + unique partial index `profiles_firebase_uid_uq`
  - `photo_url text`
  - `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'banned'))`
  - `ban_reason text`, `suspend_reason text`, `suspend_expires_at timestamptz`
  - `ai_usage_count bigint NOT NULL DEFAULT 0`, `tool_execution_count bigint NOT NULL DEFAULT 0`
  - `last_login_at timestamptz`, `last_activity_at timestamptz`
- **Functions:** `public.aura_effective_status(p_status text, p_suspend_expires_at timestamptz)` (automatically resolves expired suspensions to `'active'`).
- **New RLS-Protected Tables:**
  - `public.aura_user_messages` (owner select + mark-read update, staff insert)
  - `public.aura_announcements` (`active = true` authenticated select, staff all)
  - `public.aura_ai_usage_logs` (owner/staff select)
  - `public.aura_tool_execution_logs` (owner/staff select)

## 2. Super Admin Firestore Schema (`imagined-vertex-m9brs` / `ai-studio-auraaisuperadmin-d275b47a-65f1-4866-b9a9-88b3fa7c6303`)

- **`/users/{uid}`:** Strict create fields (`uid`, `email`, `displayName`, `status`, `aiUsageCount`, `toolExecutionCount`, `createdAt`, `lastLoginAt`, `lastActivityAt`, `updatedAt`, optional `photoURL`); client updates restricted to `displayName`, `photoURL`, `lastLoginAt`, `lastActivityAt`, `updatedAt`.
- **`/users/{uid}/messages/{messageId}`:** Direct Super Admin inbox messages; client updates restricted to `deliveryStatus: 'read'` and `readAt`.
- **`/announcements/{announcementId}`:** Always queried with explicit `where('active', '==', true)`.
