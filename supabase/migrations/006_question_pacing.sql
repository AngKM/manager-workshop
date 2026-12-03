alter table public.sessions
  add column question_mode text not null default 'host_paced'
  check (question_mode in ('host_paced', 'self_paced'));

alter table public.activity_room_runs
  add column question_mode text not null default 'host_paced'
  check (question_mode in ('host_paced', 'self_paced'));

update public.activity_room_runs as room_run
set question_mode = session_row.question_mode
from public.sessions as session_row
where session_row.id = room_run.session_id;

create or replace function public.open_activity_room(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  room public.sessions%rowtype;
  room_run public.activity_room_runs%rowtype;
  new_room_code text;
  first_activity_id uuid;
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

  if room.question_mode = 'self_paced' then
    select id
      into first_activity_id
    from public.activities
    where session_id = room.id
    order by order_index
    limit 1;
  end if;

  new_room_code := public.generate_room_code();

  insert into public.activity_room_runs (
    session_id,
    room_code,
    status,
    current_activity_id,
    question_mode
  )
  values (
    room.id,
    new_room_code,
    'live',
    first_activity_id,
    room.question_mode
  )
  returning * into room_run;

  update public.sessions
  set status = 'live',
      room_code = room_run.room_code,
      current_activity_id = room_run.current_activity_id,
      current_room_run_id = room_run.id
  where id = room.id;

  return jsonb_build_object(
    'room_run_id', room_run.id,
    'room_code', room_run.room_code
  );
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
  current_activity public.activities%rowtype;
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
      into current_activity
    from public.activities
    where id = room_run.current_activity_id
      and session_id = room_run.session_id;
  end if;

  return jsonb_build_object(
    'session_id', room_run.session_id,
    'title', room.title,
    'status', room_run.status,
    'question_mode', room_run.question_mode,
    'current_activity_id', room_run.current_activity_id,
    'total_activity_count', (
      select count(*)
      from public.activities
      where session_id = room_run.session_id
    ),
    'activities', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', activity.id,
          'order_index', activity.order_index,
          'type', activity.type,
          'prompt_text', activity.prompt_text,
          'category', activity.category,
          'options_json', activity.options_json
        )
        order by activity.order_index
      )
      from public.activities as activity
      where activity.session_id = room_run.session_id
        and (
          room_run.question_mode = 'self_paced'
          or (
            current_activity.id is not null
            and activity.order_index <= current_activity.order_index
          )
        )
    ), '[]'::jsonb),
    'responses', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'activity_id', response.activity_id,
          'payload_json', response.payload_json
        )
      )
      from public.responses as response
      where response.room_run_id = room_run.id
        and response.participant_id = participant.id
    ), '[]'::jsonb),
    'activity',
      case
        when current_activity.id is null then null
        else jsonb_build_object(
          'id', current_activity.id,
          'order_index', current_activity.order_index,
          'type', current_activity.type,
          'prompt_text', current_activity.prompt_text,
          'category', current_activity.category,
          'options_json', current_activity.options_json
        )
      end,
    'response', (
      select response.payload_json
      from public.responses as response
      where response.room_run_id = room_run.id
        and response.activity_id = current_activity.id
        and response.participant_id = participant.id
    )
  );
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
  latest_order_index integer;
begin
  select *
    into room_run
  from public.activity_room_runs
  where room_code = upper(trim(p_room_code))
  for update;

  if not found then
    raise exception 'Room not found';
  end if;

  if room_run.status <> 'live' then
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

  if room_run.question_mode = 'host_paced' then
    if room_run.current_activity_id is null then
      raise exception 'This activity is not open for responses';
    end if;

    select current_activity.order_index
      into latest_order_index
    from public.activities as current_activity
    where current_activity.id = room_run.current_activity_id
      and current_activity.session_id = room_run.session_id;

    if not found or activity.order_index > latest_order_index then
      raise exception 'This activity is not open for responses';
    end if;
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

notify pgrst, 'reload schema';
