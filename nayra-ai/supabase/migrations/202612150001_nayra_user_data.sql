-- Additive user-scoped cloud sync table. Existing monitoring tables/policies are untouched.
create table if not exists public.nayra_user_data (
  uid uuid not null references auth.users(id) on delete cascade,
  collection text not null check (collection in ('profile','memories','tasks','macros','missions','journal','leads','relay','chatHistory','devices','providers')),
  item_id text not null check (char_length(item_id) between 1 and 128),
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (uid, collection, item_id)
);
create index if not exists nayra_user_data_owner_updated_idx on public.nayra_user_data (uid, updated_at desc);
alter table public.nayra_user_data enable row level security;
alter table public.nayra_user_data force row level security;
drop policy if exists nayra_data_owner_select on public.nayra_user_data;
drop policy if exists nayra_data_owner_insert on public.nayra_user_data;
drop policy if exists nayra_data_owner_update on public.nayra_user_data;
drop policy if exists nayra_data_owner_delete on public.nayra_user_data;
create policy nayra_data_owner_select on public.nayra_user_data for select to authenticated using (uid = (select auth.uid()));
create policy nayra_data_owner_insert on public.nayra_user_data for insert to authenticated with check (uid = (select auth.uid()));
create policy nayra_data_owner_update on public.nayra_user_data for update to authenticated using (uid = (select auth.uid())) with check (uid = (select auth.uid()));
create policy nayra_data_owner_delete on public.nayra_user_data for delete to authenticated using (uid = (select auth.uid()));
revoke all on public.nayra_user_data from anon;
grant select, insert, update, delete on public.nayra_user_data to authenticated;
