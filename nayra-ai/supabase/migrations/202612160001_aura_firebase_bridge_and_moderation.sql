-- AURA AI Phase: Additive Firebase UID <-> Supabase bridge, moderation enforcement,
-- inbox messages, global announcements, AI usage logs, and tool execution logs.
-- Preserves all existing tables, triggers, foreign keys, and RLS policies.

-- 1. Extend existing public.profiles with Firebase UID mapping, status & counters
alter table public.profiles
  add column if not exists firebase_uid text,
  add column if not exists photo_url text,
  add column if not exists status text not null default 'active',
  add column if not exists ban_reason text,
  add column if not exists suspend_reason text,
  add column if not exists suspend_expires_at timestamptz,
  add column if not exists ai_usage_count bigint not null default 0,
  add column if not exists tool_execution_count bigint not null default 0,
  add column if not exists last_login_at timestamptz,
  add column if not exists last_activity_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_status_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_status_check check (status in ('active', 'suspended', 'banned'));
  end if;
end $$;

create unique index if not exists profiles_firebase_uid_uq
  on public.profiles (firebase_uid)
  where firebase_uid is not null;

-- Helper: automatic suspension expiry check
create or replace function public.aura_effective_status(
  p_status text,
  p_suspend_expires_at timestamptz
)
returns text
language sql
stable
as $$
  select case
    when p_status = 'banned' then 'banned'
    when p_status = 'suspended' and (p_suspend_expires_at is null or p_suspend_expires_at > now()) then 'suspended'
    else 'active'
  end;
$$;

-- 2. Direct Inbox Messages (per-user, linked to profiles / firebase_uid)
create table if not exists public.aura_user_messages (
  id uuid primary key default gen_random_uuid(),
  supabase_uid uuid references public.profiles(id) on delete cascade,
  firebase_uid text not null,
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  sender_email text not null default 'superadmin@aura.ai',
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  delivery_status text not null default 'sent' check (delivery_status in ('sent', 'read')),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists aura_user_messages_fuid_idx
  on public.aura_user_messages (firebase_uid, created_at desc);

alter table public.aura_user_messages enable row level security;
alter table public.aura_user_messages force row level security;

drop policy if exists aura_messages_owner_select on public.aura_user_messages;
create policy aura_messages_owner_select
  on public.aura_user_messages for select to authenticated
  using (supabase_uid = (select auth.uid()) or public.is_staff());

drop policy if exists aura_messages_owner_mark_read on public.aura_user_messages;
create policy aura_messages_owner_mark_read
  on public.aura_user_messages for update to authenticated
  using (supabase_uid = (select auth.uid()))
  with check (supabase_uid = (select auth.uid()) and delivery_status = 'read');

drop policy if exists aura_messages_staff_insert on public.aura_user_messages;
create policy aura_messages_staff_insert
  on public.aura_user_messages for insert to authenticated
  with check (public.is_staff());

-- 3. Global Announcements (explicit active = true read policy)
create table if not exists public.aura_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists aura_announcements_active_idx
  on public.aura_announcements (active, created_at desc);

alter table public.aura_announcements enable row level security;
alter table public.aura_announcements force row level security;

drop policy if exists aura_announcements_active_read on public.aura_announcements;
create policy aura_announcements_active_read
  on public.aura_announcements for select to authenticated
  using (active = true or public.is_staff());

drop policy if exists aura_announcements_staff_write on public.aura_announcements;
create policy aura_announcements_staff_write
  on public.aura_announcements for all to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- 4. AI Usage Records
create table if not exists public.aura_ai_usage_logs (
  id uuid primary key default gen_random_uuid(),
  supabase_uid uuid references public.profiles(id) on delete set null,
  firebase_uid text not null,
  provider_id text not null,
  model_id text not null default '',
  estimated_tokens integer not null default 0,
  status text not null default 'ok',
  created_at timestamptz not null default now()
);

create index if not exists aura_ai_usage_fuid_idx
  on public.aura_ai_usage_logs (firebase_uid, created_at desc);

alter table public.aura_ai_usage_logs enable row level security;
alter table public.aura_ai_usage_logs force row level security;

drop policy if exists aura_ai_usage_owner_select on public.aura_ai_usage_logs;
create policy aura_ai_usage_owner_select
  on public.aura_ai_usage_logs for select to authenticated
  using (supabase_uid = (select auth.uid()) or public.is_staff());

-- 5. Tool Execution Records
create table if not exists public.aura_tool_execution_logs (
  id uuid primary key default gen_random_uuid(),
  supabase_uid uuid references public.profiles(id) on delete set null,
  firebase_uid text not null,
  tool_id text not null,
  outcome text not null default 'ok',
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists aura_tool_exec_fuid_idx
  on public.aura_tool_execution_logs (firebase_uid, created_at desc);

alter table public.aura_tool_execution_logs enable row level security;
alter table public.aura_tool_execution_logs force row level security;

drop policy if exists aura_tool_exec_owner_select on public.aura_tool_execution_logs;
create policy aura_tool_exec_owner_select
  on public.aura_tool_execution_logs for select to authenticated
  using (supabase_uid = (select auth.uid()) or public.is_staff());

revoke all on public.aura_user_messages from anon;
revoke all on public.aura_announcements from anon;
revoke all on public.aura_ai_usage_logs from anon;
revoke all on public.aura_tool_execution_logs from anon;
grant select, update on public.aura_user_messages to authenticated;
grant select on public.aura_announcements to authenticated;
grant select on public.aura_ai_usage_logs to authenticated;
grant select on public.aura_tool_execution_logs to authenticated;
