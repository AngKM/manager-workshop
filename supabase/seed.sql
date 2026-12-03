with workshop_owner as (
  select id
  from auth.users
  order by created_at, id
  limit 1
),
workshop as (
  insert into public.sessions (owner_id, room_code, title, status)
  select workshop_owner.id, 'LEAD30', 'Lead+D First-Time Manager Lab', 'draft'
  from workshop_owner
  on conflict (room_code) do update
    set title = excluded.title,
        owner_id = coalesce(sessions.owner_id, excluded.owner_id)
  returning id
)
insert into public.activities (
  session_id,
  order_index,
  type,
  prompt_text,
  category,
  options_json
)
select
  workshop.id,
  activity.order_index,
  activity.type,
  activity.prompt_text,
  activity.category,
  activity.options_json::jsonb
from workshop
cross join (
  values
    (
      1,
      'rating',
      'How confident are you giving clear, timely feedback to a direct report?',
      'strength',
      '{"min": 1, "max": 5, "labels": ["Not confident", "Very confident"]}'
    ),
    (
      2,
      'open_text',
      'Which people-management situation feels hardest for you right now?',
      'weakness',
      '[]'
    ),
    (
      3,
      'poll',
      'What most often gets in the way of doing your best work as a manager?',
      'blocker',
      '["Unclear priorities", "Too little time", "Limited authority", "Not enough support", "Other"]'
    ),
    (
      4,
      'open_text',
      'What one change in the organization would help you lead your team more effectively?',
      'blocker',
      '[]'
    )
) as activity(order_index, type, prompt_text, category, options_json)
on conflict (session_id, order_index) do update
  set type = excluded.type,
      prompt_text = excluded.prompt_text,
      category = excluded.category,
      options_json = excluded.options_json;

update public.sessions
set current_activity_id = (
  select id
  from public.activities
  where session_id = public.sessions.id
    and order_index = 1
)
where room_code = 'LEAD30';