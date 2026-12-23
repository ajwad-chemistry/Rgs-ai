-- AURA AI: Ayesha V4 Personality Studio → V7 Outsmart Assistant, PIN gate, admin personality tag.
-- Strictly additive migration preserving all existing columns, triggers, and RLS.

alter table public.profiles
  add column if not exists personality_unlocked boolean not null default false,
  add column if not exists personality_studio jsonb not null default '{"personalityVersion":"7.0","personalityName":"Ayesha","language":"auto","defaultLanguage":"Roman Urdu","humorIntensity":65,"dramaIntensity":45,"explanationDetail":55,"emojiFrequency":"frequent","defaultMode":"normal","memoryEnabled":true,"personalityEnabled":true,"creativity":65,"sarcasmIntelligence":60,"socialAwareness":75,"conversationEnergy":70,"culturalIntelligence":85,"responseLength":"BALANCED"}'::jsonb,
  add column if not exists active_personality text;

create index if not exists profiles_active_personality_idx
  on public.profiles (active_personality);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'profiles_active_personality_check' and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_active_personality_check check (active_personality is null or active_personality in ('girlfriend', 'jarvis_pro', 'boyfriend'));
  end if;
end $$;
