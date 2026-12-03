-- Stores one AI-generated summary per room run. Summaries are produced by the
-- Next.js server with a local LLM (see src/app/api/summarize/route.ts) using the
-- host's own token, so all access goes through these owner-only policies.

create table public.room_run_summaries (
  room_run_id uuid primary key
    references public.activity_room_runs(id) on delete cascade,
  status text not null check (status in ('pending', 'ready', 'failed')),
  summary_json jsonb,
  error_message text,
  model text,
  response_count integer not null default 0,
  participant_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.room_run_summaries enable row level security;

grant select, insert, update on public.room_run_summaries to authenticated;

create policy "Hosts read summaries for their runs"
  on public.room_run_summaries
  for select to authenticated
  using (
    exists (
      select 1
      from public.activity_room_runs as room_run
      join public.sessions on sessions.id = room_run.session_id
      where room_run.id = room_run_summaries.room_run_id
        and sessions.owner_id = (select auth.uid())
    )
  );

create policy "Hosts create summaries for their runs"
  on public.room_run_summaries
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.activity_room_runs as room_run
      join public.sessions on sessions.id = room_run.session_id
      where room_run.id = room_run_summaries.room_run_id
        and sessions.owner_id = (select auth.uid())
    )
  );

create policy "Hosts update summaries for their runs"
  on public.room_run_summaries
  for update to authenticated
  using (
    exists (
      select 1
      from public.activity_room_runs as room_run
      join public.sessions on sessions.id = room_run.session_id
      where room_run.id = room_run_summaries.room_run_id
        and sessions.owner_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1
      from public.activity_room_runs as room_run
      join public.sessions on sessions.id = room_run.session_id
      where room_run.id = room_run_summaries.room_run_id
        and sessions.owner_id = (select auth.uid())
    )
  );

notify pgrst, 'reload schema';
