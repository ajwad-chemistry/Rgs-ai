-- AURA AI Phase 3: Trusted immutable AURA UID, privacy consent tracking,
-- onboarding profile fields, optional location policy, and personality enablement.
-- Strictly additive migration preserving all existing columns, triggers, and RLS.

alter table public.profiles
  add column if not exists aura_uid text,
  add column if not exists age integer,
  add column if not exists about_me text,
  add column if not exists user_role text,
  add column if not exists share_profile_with_ai boolean not null default true,
  add column if not exists privacy_policy_version text,
  add column if not exists privacy_consent_at timestamptz,
  add column if not exists location_mode text not null default 'none',
  add column if not exists enabled_personalities jsonb not null default '{"girlfriend":true,"jarvis_pro":true,"boyfriend":true}'::jsonb,
  add column if not exists personality_configs jsonb not null default '{}'::jsonb;

create unique index if not exists profiles_aura_uid_uq
  on public.profiles (aura_uid)
  where aura_uid is not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_age_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_age_check check (age is null or (age >= 13 and age <= 120));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_user_role_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_user_role_check check (user_role is null or user_role in ('student', 'developer', 'creator', 'professional', 'other'));
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_location_mode_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_location_mode_check check (location_mode in ('none', 'approximate', 'precise'));
  end if;
end $$;

create or replace function public.enforce_immutable_aura_uid()
returns trigger
language plpgsql
as $$
begin
  if old.aura_uid is not null and new.aura_uid is distinct from old.aura_uid then
    raise exception 'aura_uid is immutable once provisioned';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_aura_uid_immutable_tg on public.profiles;
create trigger profiles_aura_uid_immutable_tg
  before update on public.profiles
  for each row
  execute function public.enforce_immutable_aura_uid();
