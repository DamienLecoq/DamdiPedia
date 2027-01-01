-- DamdiPedia v2, step 15: a goal joins the space made for it (spec 5 and 6.9).
--
-- A goal may be written long before its space exists (« apprendre la guitare électrique »): it is
-- in no space until then. A new space takes in the goals chosen while it is created, in the same
-- transaction: a space that could not be made leaves them where they were.

create function public.create_space_with_goals(
  p_space jsonb,
  p_types jsonb default '[]'::jsonb,
  p_type_ids uuid[] default '{}'::uuid[],
  p_views jsonb default '[]'::jsonb,
  p_skills jsonb default '[]'::jsonb,
  p_goal_ids uuid[] default '{}'::uuid[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_space_id uuid;
begin
  v_space_id := public.create_space_with_types(p_space, p_types, p_type_ids, p_views, p_skills);

  -- RLS shows the caller's own goals only. One deleted meanwhile is passed over; one that was in
  -- other spaces stays there too.
  insert into public.entry_spaces (entry_id, space_id)
  select e.id, v_space_id
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = any (coalesce(p_goal_ids, '{}'::uuid[]))
    and e.deleted_at is null
    and t.system_kind = 'goal';

  return v_space_id;
end;
$$;

revoke execute on function public.create_space_with_goals(jsonb, jsonb, uuid[], jsonb, jsonb, uuid[])
  from public, anon;
grant execute on function public.create_space_with_goals(jsonb, jsonb, uuid[], jsonb, jsonb, uuid[])
  to authenticated;
