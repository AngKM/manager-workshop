create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  room_code text not null unique,
  title text not null,
  status text not null default 'draft'
    check (status in ('draft', 'live', 'ended')),
  current_activity_id uuid,
  created_at timestamptz not null default now()
);

create table public.activities (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  order_index integer not null check (order_index > 0),
  type text not null check (type in ('rating', 'poll', 'ranking', 'open_text')),
  prompt_text text not null,
  category text not null check (category in ('strength', 'weakness', 'blocker')),
  is_revealed boolean not null default false,
  options_json jsonb not null default '[]'::jsonb,
  unique (session_id, order_index)
);

alter table public.sessions
  add constraint sessions_current_activity_id_fkey
  foreign key (current_activity_id)
  references public.activities(id)
  on delete set null;

create table public.participants (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  anon_token text not null,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (session_id, anon_token)
);

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.activities(id) on delete cascade,
  participant_id uuid not null references public.participants(id) on delete cascade,
  payload_json jsonb not null,
  submitted_at timestamptz not null default now(),
  unique (activity_id, participant_id)
);

alter table public.sessions enable row level security;
alter table public.activities enable row level security;
alter table public.participants enable row level security;
alter table public.responses enable row level security;

-- Prototype only: unauthenticated clients can read and change all workshop data.
-- Use fabricated data until per-session authorization is implemented.
create policy "Prototype anon access" on public.sessions
  for all to anon using (true) with check (true);
create policy "Prototype anon access" on public.activities
  for all to anon using (true) with check (true);
create policy "Prototype anon access" on public.participants
  for all to anon using (true) with check (true);
create policy "Prototype anon access" on public.responses
  for all to anon using (true) with check (true);

grant select, insert, update, delete
  on public.sessions, public.activities, public.participants, public.responses
  to anon;
grant usage on schema public to anon;

do $$
declare
  table_name text;
  publication_is_all_tables boolean;
begin
  select puballtables into publication_is_all_tables
  from pg_publication
  where pubname = 'supabase_realtime';

  if found and not publication_is_all_tables then
    foreach table_name in array array['sessions', 'activities', 'participants', 'responses']
    loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = table_name
      ) then
        execute format('alter publication supabase_realtime add table public.%I', table_name);
      end if;
    end loop;
  end if;
end
$$;