create table public.activity_room_runs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  room_code text not null unique
    check (room_code ~ '^[A-Z0-9]{6}$'),
  status text not null check (status in ('live', 'ended')),
  current_activity_id uuid references public.activities(id) on delete set null,
  opened_at timestamptz not null default now(),
  ended_at timestamptz
);

alter table public.sessions
  add column current_room_run_id uuid
  references public.activity_room_runs(id) on delete set null;

alter table public.participants
  add column room_run_id uuid
  references public.activity_room_runs(id) on delete cascade;

alter table public.responses
  add column room_run_id uuid
  references public.activity_room_runs(id) on delete cascade;

insert into public.activity_room_runs (
  session_id,
  room_code,
  status,
  current_activity_id,
  opened_at,
  ended_at
)
select
  session_row.id,
  session_row.room_code,
  case when session_row.status = 'live' then 'live' else 'ended' end,
  case when session_row.status = 'live'
    then session_row.current_activity_id
    else null
  end,
  session_row.created_at,
  case when session_row.status = 'live' then null else session_row.created_at end
from public.sessions as session_row
where session_row.status in ('live', 'ended')
   or exists (
     select 1
     from public.participants as participant
     where participant.session_id = session_row.id
   );

update public.participants as participant
set room_run_id = room_run.id
from public.activity_room_runs as room_run
where room_run.session_id = participant.session_id;

update public.responses as response
set room_run_id = participant.room_run_id
from public.participants as participant
where participant.id = response.participant_id;

update public.sessions as session_row
set current_room_run_id = room_run.id
from public.activity_room_runs as room_run
where room_run.session_id = session_row.id;

alter table public.participants
  alter column room_run_id set not null;

alter table public.responses
  alter column room_run_id set not null;

alter table public.participants
  drop constraint if exists participants_session_id_anon_token_key;

alter table public.participants
  add constraint participants_room_run_id_anon_token_key
  unique (room_run_id, anon_token);

create index participants_room_run_id_idx
  on public.participants (room_run_id);

create index responses_room_run_id_idx
  on public.responses (room_run_id);

alter table public.activity_room_runs enable row level security;

grant select on public.activity_room_runs to authenticated;

create policy "Hosts read runs in their sessions"
  on public.activity_room_runs
  for select to authenticated
  using (
    exists (
      select 1
      from public.sessions
      where sessions.id = activity_room_runs.session_id
        and sessions.owner_id = (select auth.uid())
    )
  );

create or replace function public.generate_room_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  candidate text;
begin
  perform pg_catalog.pg_advisory_xact_lock(4072156335123456789);

  loop
    candidate := pg_catalog.upper(
      pg_catalog.substr(
        pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
        1,
        6
      )
    );
    if not exists (
      select 1
      from public.sessions
      where room_code = candidate
    ) and not exists (
      select 1
      from public.activity_room_runs
      where room_code = candidate
    ) then
      return candidate;
    end if;
  end loop;
end
$$;

create or replace function public.get_activity_room_state(
  p_room_code text,
  p_anon_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_run public.activity_room_runs%rowtype;
  room public.sessions%rowtype;
  participant public.participants%rowtype;
  activity public.activities%rowtype;
begin
  select *
    into room_run
  from public.activity_room_runs
  where room_code = upper(trim(p_room_code));

  if not found then
    raise exception 'Room not found';
  end if;

  select *
    into participant
  from public.participants
  where room_run_id = room_run.id
    and anon_token = p_anon_token::text;

  if not found then
    raise exception 'Participant has not joined this room';
  end if;

  select *
    into room
  from public.sessions
  where id = room_run.session_id;

  update public.participants
  set last_seen_at = now()
  where id = participant.id
    and last_seen_at < now() - interval '30 seconds';

  if room_run.current_activity_id is not null then
    select *
      into activity
    from public.activities
    where id = room_run.current_activity_id
      and session_id = room_run.session_id;
  end if;

  return jsonb_build_object(
    'session_id', room_run.session_id,
    'title', room.title,
    'status', room_run.status,
    'activity',
      case
        when activity.id is null then null
        else jsonb_build_object(
          'id', activity.id,
          'order_index', activity.order_index,
          'type', activity.type,
          'prompt_text', activity.prompt_text,
          'category', activity.category,
          'options_json', activity.options_json
        )
      end,
    'response', (
      select response.payload_json
      from public.responses as response
      where response.room_run_id = room_run.id
        and response.activity_id = activity.id
        and response.participant_id = participant.id
    )
  );
end
$$;

create or replace function public.join_activity_room(
  p_room_code text,
  p_anon_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_run public.activity_room_runs%rowtype;
begin
  if upper(trim(coalesce(p_room_code, ''))) !~ '^[A-Z0-9]{6}$' then
    raise exception 'Enter a valid six-character room code'
      using errcode = '22023';
  end if;

  select *
    into room_run
  from public.activity_room_runs
  where room_code = upper(trim(p_room_code))
  for update;

  if not found or room_run.status <> 'live' then
    raise exception 'Room not found or is not open';
  end if;

  insert into public.participants (session_id, room_run_id, anon_token)
  values (room_run.session_id, room_run.id, p_anon_token::text)
  on conflict (room_run_id, anon_token)
  do update set last_seen_at = now();

  return public.get_activity_room_state(room_run.room_code, p_anon_token);
end
$$;

create or replace function public.submit_activity_response(
  p_room_code text,
  p_anon_token uuid,
  p_activity_id uuid,
  p_payload_json jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room_run public.activity_room_runs%rowtype;
  activity public.activities%rowtype;
  v_participant_id uuid;
  answer_text text;
  valid_count bigint;
  distinct_count bigint;
begin
  select *
    into room_run
  from public.activity_room_runs
  where room_code = upper(trim(p_room_code))
  for update;

  if not found then
    raise exception 'Room not found';
  end if;

  if room_run.status <> 'live'
    or room_run.current_activity_id is distinct from p_activity_id then
    raise exception 'This activity is no longer accepting responses';
  end if;

  select id
    into v_participant_id
  from public.participants
  where room_run_id = room_run.id
    and anon_token = p_anon_token::text;

  if not found then
    raise exception 'Participant has not joined this room';
  end if;

  select *
    into activity
  from public.activities
  where id = p_activity_id
    and session_id = room_run.session_id;

  if not found or jsonb_typeof(p_payload_json) is distinct from 'object' then
    raise exception 'Invalid response';
  end if;

  if activity.type = 'rating' then
    if jsonb_typeof(p_payload_json -> 'value') is distinct from 'number' then
      raise exception 'Choose a rating from 1 to 5';
    end if;

    answer_text := p_payload_json ->> 'value';
    if answer_text !~ '^[1-5]$' then
      raise exception 'Choose a rating from 1 to 5';
    end if;
  elsif activity.type = 'poll' then
    if jsonb_typeof(p_payload_json -> 'choice') is distinct from 'string' then
      raise exception 'Choose one of the listed options';
    end if;

    answer_text := p_payload_json ->> 'choice';
    if not exists (
      select 1
      from jsonb_array_elements_text(activity.options_json) as option_value(value)
      where option_value.value = answer_text
    ) then
      raise exception 'Choose one of the listed options';
    end if;
  elsif activity.type = 'ranking' then
    if jsonb_typeof(p_payload_json -> 'order') is distinct from 'array' then
      raise exception 'Rank every listed option';
    end if;

    if exists (
      select 1
      from jsonb_array_elements(p_payload_json -> 'order') as answer(value)
      where jsonb_typeof(answer.value) is distinct from 'string'
    ) then
      raise exception 'Rank every listed option';
    end if;

    select count(*), count(distinct answer_value.value)
      into valid_count, distinct_count
    from jsonb_array_elements_text(p_payload_json -> 'order') as answer_value(value);

    if valid_count <> jsonb_array_length(activity.options_json)
      or distinct_count <> valid_count
      or exists (
        select 1
        from jsonb_array_elements_text(p_payload_json -> 'order') as answer_value(value)
        where not exists (
          select 1
          from jsonb_array_elements_text(activity.options_json) as option_value(value)
          where option_value.value = answer_value.value
        )
      ) then
      raise exception 'Rank every listed option exactly once';
    end if;
  elsif activity.type = 'open_text' then
    if jsonb_typeof(p_payload_json -> 'text') is distinct from 'string' then
      raise exception 'Enter a response of up to 1000 characters';
    end if;

    if length(p_payload_json ->> 'text') > 1000 then
      raise exception 'Enter a response of up to 1000 characters';
    end if;
  end if;

  insert into public.responses (
    activity_id,
    participant_id,
    room_run_id,
    payload_json
  )
  values (
    activity.id,
    v_participant_id,
    room_run.id,
    p_payload_json
  )
  on conflict (activity_id, participant_id)
  do update set
    room_run_id = excluded.room_run_id,
    payload_json = excluded.payload_json,
    submitted_at = now();
end
$$;

drop function if exists public.open_activity_room(uuid);

create function public.open_activity_room(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room public.sessions%rowtype;
  room_run public.activity_room_runs%rowtype;
  new_room_code text;
begin
  select *
    into room
  from public.sessions
  where id = p_session_id
    and owner_id = (select auth.uid())
  for update;

  if not found then
    raise exception 'Workshop not found or access denied'
      using errcode = '42501';
  end if;

  if room.status = 'live' then
    raise exception 'End the current room before starting a new one'
      using errcode = '22023';
  end if;

  new_room_code := public.generate_room_code();

  insert into public.activity_room_runs (session_id, room_code, status)
  values (room.id, new_room_code, 'live')
  returning * into room_run;

  update public.sessions
  set status = 'live',
      room_code = room_run.room_code,
      current_activity_id = null,
      current_room_run_id = room_run.id
  where id = room.id;

  return jsonb_build_object(
    'room_run_id', room_run.id,
    'room_code', room_run.room_code
  );
end
$$;

create or replace function public.start_room_activity(
  p_session_id uuid,
  p_activity_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room public.sessions%rowtype;
begin
  select *
    into room
  from public.sessions
  where id = p_session_id
    and owner_id = (select auth.uid())
  for update;

  if not found or room.status <> 'live' or room.current_room_run_id is null then
    raise exception 'Workshop not found or no room is open'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.activities
    where id = p_activity_id
      and session_id = p_session_id
  ) then
    raise exception 'Activity does not belong to this workshop'
      using errcode = '22023';
  end if;

  update public.activity_room_runs
  set current_activity_id = p_activity_id
  where id = room.current_room_run_id
    and status = 'live';

  if not found then
    raise exception 'No room is open';
  end if;

  update public.sessions
  set current_activity_id = p_activity_id
  where id = p_session_id;
end
$$;

create or replace function public.end_activity_room(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  room public.sessions%rowtype;
begin
  select *
    into room
  from public.sessions
  where id = p_session_id
    and owner_id = (select auth.uid())
  for update;

  if not found or room.status <> 'live' or room.current_room_run_id is null then
    raise exception 'Workshop not found or no room is open'
      using errcode = '42501';
  end if;

  update public.activity_room_runs
  set status = 'ended',
      current_activity_id = null,
      ended_at = now()
  where id = room.current_room_run_id
    and status = 'live';

  if not found then
    raise exception 'No room is open';
  end if;

  update public.sessions
  set status = 'ended',
      current_activity_id = null
  where id = p_session_id;
end
$$;

revoke all on function public.generate_room_code() from public, anon;
revoke all on function public.get_activity_room_state(text, uuid)
  from public, authenticated;
revoke all on function public.join_activity_room(text, uuid)
  from public, authenticated;
revoke all on function public.submit_activity_response(text, uuid, uuid, jsonb)
  from public, authenticated;
revoke all on function public.open_activity_room(uuid)
  from public, anon;
revoke all on function public.start_room_activity(uuid, uuid)
  from public, anon;
revoke all on function public.end_activity_room(uuid)
  from public, anon;

grant execute on function public.generate_room_code() to authenticated;
grant execute on function public.get_activity_room_state(text, uuid) to anon;
grant execute on function public.join_activity_room(text, uuid) to anon;
grant execute on function public.submit_activity_response(text, uuid, uuid, jsonb)
  to anon;
grant execute on function public.open_activity_room(uuid) to authenticated;
grant execute on function public.start_room_activity(uuid, uuid)
  to authenticated;
grant execute on function public.end_activity_room(uuid) to authenticated;

notify pgrst, 'reload schema';
