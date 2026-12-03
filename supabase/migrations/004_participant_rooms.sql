do $$
declare
  session_row record;
  candidate text;
begin
  for session_row in
    select id
    from public.sessions
    where room_code !~ '^[A-Z0-9]{6}$'
  loop
    loop
      candidate := upper(
        substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)
      );
      exit when not exists (
        select 1
        from public.sessions
        where room_code = candidate
          and id <> session_row.id
      );
    end loop;

    update public.sessions
    set room_code = candidate
    where id = session_row.id;
  end loop;
end
$$;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'sessions_room_code_six_chars'
      and conrelid = 'public.sessions'::regclass
  ) then
    alter table public.sessions
      add constraint sessions_room_code_six_chars
      check (room_code ~ '^[A-Z0-9]{6}$');
  end if;
end
$$;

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
    ) then
      return candidate;
    end if;
  end loop;
end
$$;

alter table public.sessions
  alter column room_code set default public.generate_room_code();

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
  room public.sessions%rowtype;
  participant public.participants%rowtype;
  activity public.activities%rowtype;
begin
  select *
    into room
  from public.sessions
  where room_code = upper(trim(p_room_code));

  if not found then
    raise exception 'Room not found';
  end if;

  select *
    into participant
  from public.participants
  where session_id = room.id
    and anon_token = p_anon_token::text;

  if not found then
    raise exception 'Participant has not joined this room';
  end if;

  update public.participants
  set last_seen_at = now()
  where id = participant.id
    and last_seen_at < now() - interval '30 seconds';

  if room.current_activity_id is not null then
    select *
      into activity
    from public.activities
    where id = room.current_activity_id
      and session_id = room.id;
  end if;

  return jsonb_build_object(
    'session_id', room.id,
    'title', room.title,
    'status', room.status,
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
      where response.activity_id = activity.id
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
  room public.sessions%rowtype;
begin
  if upper(trim(coalesce(p_room_code, ''))) !~ '^[A-Z0-9]{6}$' then
    raise exception 'Enter a valid six-character room code'
      using errcode = '22023';
  end if;

  select *
    into room
  from public.sessions
  where room_code = upper(trim(p_room_code))
  for update;

  if not found or room.status <> 'live' then
    raise exception 'Room not found or is not open';
  end if;

  insert into public.participants (session_id, anon_token)
  values (room.id, p_anon_token::text)
  on conflict (session_id, anon_token)
  do update set last_seen_at = now();

  return public.get_activity_room_state(room.room_code, p_anon_token);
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
  room public.sessions%rowtype;
  activity public.activities%rowtype;
  v_participant_id uuid;
  answer_text text;
  valid_count bigint;
  distinct_count bigint;
begin
  select *
    into room
  from public.sessions
  where room_code = upper(trim(p_room_code));

  if not found then
    raise exception 'Room not found';
  end if;

  if room.status <> 'live'
    or room.current_activity_id is distinct from p_activity_id then
    raise exception 'This activity is no longer accepting responses';
  end if;

  select id
    into v_participant_id
  from public.participants
  where session_id = room.id
    and anon_token = p_anon_token::text;

  if not found then
    raise exception 'Participant has not joined this room';
  end if;

  select *
    into activity
  from public.activities
  where id = p_activity_id
    and session_id = room.id;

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

  insert into public.responses (activity_id, participant_id, payload_json)
  values (activity.id, v_participant_id, p_payload_json)
  on conflict (activity_id, participant_id)
  do update set
    payload_json = excluded.payload_json,
    submitted_at = now();
end
$$;

create or replace function public.open_activity_room(p_session_id uuid)
returns text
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

  if not found then
    raise exception 'Workshop not found or access denied'
      using errcode = '42501';
  end if;

  if room.status = 'ended' then
    raise exception 'This workshop has already ended';
  end if;

  if room.status = 'draft' then
    update public.sessions
    set status = 'live',
        current_activity_id = null,
        room_code = public.generate_room_code()
    where id = room.id
    returning * into room;
  end if;

  return room.room_code;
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
begin
  if not exists (
    select 1
    from public.sessions
    where id = p_session_id
      and owner_id = (select auth.uid())
      and status = 'live'
  ) then
    raise exception 'Workshop not found or access denied'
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
begin
  update public.sessions
  set status = 'ended',
      current_activity_id = null
  where id = p_session_id
    and owner_id = (select auth.uid())
    and status <> 'ended';

  if not found then
    raise exception 'Workshop not found or access denied'
      using errcode = '42501';
  end if;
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
