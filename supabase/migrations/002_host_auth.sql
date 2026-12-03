alter table public.sessions
  add column if not exists owner_id uuid references auth.users(id) on delete cascade;

alter table public.sessions
  alter column owner_id set default auth.uid();

drop policy if exists "Prototype anon access" on public.sessions;
drop policy if exists "Prototype anon access" on public.activities;
drop policy if exists "Prototype anon access" on public.participants;
drop policy if exists "Prototype anon access" on public.responses;

revoke all on public.sessions, public.activities, public.participants, public.responses
  from anon, authenticated;
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.sessions, public.activities
  to authenticated;
grant select on public.participants, public.responses to authenticated;

create policy "Hosts manage their own sessions" on public.sessions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create policy "Hosts manage activities in their sessions" on public.activities
  for all to authenticated
  using (
    exists (
      select 1
      from public.sessions
      where sessions.id = activities.session_id
        and sessions.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.sessions
      where sessions.id = activities.session_id
        and sessions.owner_id = (select auth.uid())
    )
  );

create policy "Hosts read participants in their sessions" on public.participants
  for select to authenticated
  using (
    exists (
      select 1
      from public.sessions
      where sessions.id = participants.session_id
        and sessions.owner_id = (select auth.uid())
    )
  );

create policy "Hosts read responses in their sessions" on public.responses
  for select to authenticated
  using (
    exists (
      select 1
      from public.activities
      join public.sessions on sessions.id = activities.session_id
      where activities.id = responses.activity_id
        and sessions.owner_id = (select auth.uid())
    )
  );
