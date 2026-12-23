-- Non-escalating self-read: users can see only their own assigned role; existing admin policies alone can write.
create policy admin_roles_self_read on public.admin_roles for select to authenticated using (uid = (select auth.uid()));
