create or replace function public.reorder_activities(
  p_session_id uuid,
  p_activity_ids uuid[]
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  expected_count integer;
  supplied_count integer;
  max_order_index integer;
  temporary_offset integer;
begin
  if not exists (
    select 1
    from public.sessions
    where id = p_session_id
      and owner_id = (select auth.uid())
  ) then
    raise exception 'Workshop not found or access denied'
      using errcode = '42501';
  end if;

  select count(*), coalesce(max(order_index), 0)
    into expected_count, max_order_index
  from public.activities
  where session_id = p_session_id;

  select count(distinct requested.id)
    into supplied_count
  from unnest(coalesce(p_activity_ids, array[]::uuid[])) as requested(id);

  if coalesce(cardinality(p_activity_ids), 0) <> expected_count
    or supplied_count <> expected_count
    or exists (
      select 1
      from unnest(coalesce(p_activity_ids, array[]::uuid[])) as requested(id)
      left join public.activities as activity
        on activity.id = requested.id
        and activity.session_id = p_session_id
      where activity.id is null
    )
  then
    raise exception 'The activity order must include each workshop question exactly once'
      using errcode = '22023';
  end if;

  if max_order_index > (2147483647 - expected_count - 1) / 2 then
    raise exception 'The activity order exceeds the supported range'
      using errcode = '22003';
  end if;

  temporary_offset := max_order_index + expected_count + 1;

  update public.activities
  set order_index = order_index + temporary_offset
  where session_id = p_session_id;

  update public.activities as activity
  set order_index = requested.new_order::integer
  from unnest(coalesce(p_activity_ids, array[]::uuid[]))
    with ordinality as requested(id, new_order)
  where activity.id = requested.id
    and activity.session_id = p_session_id;
end;
$$;

revoke all on function public.reorder_activities(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_activities(uuid, uuid[]) to authenticated;

notify pgrst, 'reload schema';
