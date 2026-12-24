-- Step 7, lot 3: actions on a whole space, over a period (spec 8.11, annex A6: « Bilan du mois »),
-- launched from the space; the guided creation proposes actions for the new space.

alter table public.ai_actions
  add column target text not null default 'entry' check (target in ('entry', 'space')),
  -- The period an action on a space reads: the last 7, 30 or 365 days; null: all of it.
  add column period_days integer check (period_days in (7, 30, 365)),
  add constraint ai_actions_space_target check (
    target = 'entry' or (type_id is null and output in ('answer', 'new_entry'))),
  add constraint ai_actions_period_space check (period_days is null or target = 'space');

-- As before (20270113000000_dashboards.sql), with the actions kept from the proposal: on the space,
-- or on the entries of one of its types, or on all the entries of the space.
create or replace function public.create_space_with_types(
  p_space jsonb,
  p_types jsonb default '[]'::jsonb,
  p_type_ids uuid[] default '{}'::uuid[],
  p_views jsonb default '[]'::jsonb,
  p_skills jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_space_id uuid;
  v_type jsonb;
  v_type_id uuid;
  v_view jsonb;
  v_position double precision := 0;
  v_skill jsonb;
  v_skill_type_id uuid;
  v_skill_id uuid;
  v_skill_ids jsonb := '{}'::jsonb;
  v_other text;
  v_formats text[];
  v_action jsonb;
  v_action_type_id uuid;
begin
  if jsonb_typeof(p_space) is distinct from 'object'
    or jsonb_typeof(coalesce(p_types, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_views, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_skills, '[]'::jsonb)) <> 'array' then
    raise exception 'A space is an object, its types, views and skills lists'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(f.value order by f.first), '{}'::text[]) into v_formats
  from (
    select e.value, min(e.n) as first
    from jsonb_array_elements_text(
      case when jsonb_typeof(p_space -> 'training_formats') = 'array'
        then p_space -> 'training_formats' else '[]'::jsonb end
    ) with ordinality as e (value, n)
    where e.value in ('open', 'mcq', 'flashcard', 'translation', 'recognition', 'handwriting',
      'code', 'reverse_explanation', 'practical')
    group by e.value
  ) as f;

  -- Last in the sidebar, like a space created by hand. RLS counts the caller's spaces only.
  insert into public.spaces (name, color, description, position, training_formats)
  values (
    btrim(coalesce(p_space ->> 'name', '')),
    nullif(p_space ->> 'color', ''),
    nullif(btrim(coalesce(p_space ->> 'description', '')), ''),
    coalesce((select max(s.position) from public.spaces as s), 0) + 1,
    v_formats
  )
  returning id into v_space_id;

  for v_type in
    select t.value from jsonb_array_elements(coalesce(p_types, '[]'::jsonb)) with ordinality as t
    order by t.ordinality
  loop
    -- clock_timestamp(), not now(): the types keep the proposal's order in the lists.
    insert into public.entry_types (id, name, icon, fields, template, created_at, updated_at)
    values (
      coalesce((v_type ->> 'id')::uuid, gen_random_uuid()),
      btrim(coalesce(v_type ->> 'name', '')),
      nullif(v_type ->> 'icon', ''),
      coalesce(v_type -> 'fields', '[]'::jsonb),
      case when jsonb_typeof(v_type -> 'template') = 'object' then v_type -> 'template' end,
      clock_timestamp(),
      clock_timestamp()
    )
    returning id into v_type_id;
    insert into public.type_spaces (type_id, space_id) values (v_type_id, v_space_id);
  end loop;

  -- RLS shows the caller's own types only. System types keep their own screens (spec 14).
  insert into public.type_spaces (type_id, space_id)
  select t.id, v_space_id
  from public.entry_types as t
  where t.id = any(coalesce(p_type_ids, '{}'::uuid[])) and t.system_kind is null
  on conflict (type_id, space_id) do nothing;

  for v_view in
    select v.value from jsonb_array_elements(coalesce(p_views, '[]'::jsonb)) with ordinality as v
    order by v.ordinality
  loop
    v_type_id := (v_view ->> 'type_id')::uuid;
    if not exists (
      select 1 from public.type_spaces as ts
      where ts.space_id = v_space_id and ts.type_id = v_type_id
    ) then
      raise exception 'A view shows a type of its space' using errcode = '22023';
    end if;
    v_position := v_position + 1;
    insert into public.views (space_id, type_id, name, layout, config, position)
    values (
      v_space_id,
      v_type_id,
      btrim(coalesce(v_view ->> 'name', '')),
      coalesce(v_view ->> 'layout', ''),
      coalesce(v_view -> 'config', '{}'::jsonb),
      v_position
    );
  end loop;

  if jsonb_array_length(coalesce(p_skills, '[]'::jsonb)) > 0 then
    select t.id into v_skill_type_id from public.entry_types as t where t.system_kind = 'skill';
    if v_skill_type_id is null then
      raise exception 'Skill type not found' using errcode = 'P0002';
    end if;
  end if;

  for v_skill in
    select k.value from jsonb_array_elements(coalesce(p_skills, '[]'::jsonb)) with ordinality as k
    order by k.ordinality
  loop
    v_skill_id := public.create_entry(
      v_skill_type_id, array[v_space_id], btrim(coalesce(v_skill ->> 'title', '')),
      '{"level": 0}'::jsonb);
    -- The skills keep the proposal's order: the path breaks its ties by it (spec 6.4).
    update public.entries set created_at = clock_timestamp() where id = v_skill_id;
    v_skill_ids := v_skill_ids || jsonb_build_object(coalesce(v_skill ->> 'id', ''), v_skill_id);
    insert into public.skill_items (skill_id, label, position)
    select v_skill_id, btrim(i.value), (i.n - 1)::integer
    from jsonb_array_elements_text(coalesce(v_skill -> 'items', '[]'::jsonb))
      with ordinality as i(value, n)
    where btrim(i.value) <> '';
  end loop;

  -- The links, once every skill exists: "A is part of B", "A comes before B".
  for v_skill in
    select k.value from jsonb_array_elements(coalesce(p_skills, '[]'::jsonb)) as k
  loop
    v_skill_id := (v_skill_ids ->> coalesce(v_skill ->> 'id', ''))::uuid;
    v_other := v_skill ->> 'part_of';
    if v_other is not null and v_skill_ids ? v_other then
      perform public.link_entries(v_skill_id, (v_skill_ids ->> v_other)::uuid, 'part_of');
    end if;
    for v_other in
      select a.value from jsonb_array_elements_text(coalesce(v_skill -> 'after', '[]'::jsonb)) as a
    loop
      if v_skill_ids ? v_other then
        perform public.link_entries((v_skill_ids ->> v_other)::uuid, v_skill_id, 'prerequisite_of');
      end if;
    end loop;
  end loop;

  -- Its dashboard, when widgets were kept; without, the app shows its usual one.
  if jsonb_typeof(p_space -> 'dashboard') = 'array'
    and jsonb_array_length(p_space -> 'dashboard') > 0 then
    insert into public.dashboards (space_id, widgets) values (v_space_id, p_space -> 'dashboard');
  end if;

  -- Its actions, when some were kept: an action on the entries of a type names one of the space.
  if jsonb_typeof(p_space -> 'actions') = 'array' then
    for v_action in select value from jsonb_array_elements(p_space -> 'actions') loop
      v_action_type_id := nullif(v_action ->> 'type_id', '')::uuid;
      if v_action_type_id is not null and not exists (
        select 1 from public.type_spaces as ts
        where ts.space_id = v_space_id and ts.type_id = v_action_type_id
      ) then
        raise exception 'Action on a type outside the space' using errcode = '22023';
      end if;
      v_position := v_position + 1;
      insert into public.ai_actions (
        name, instruction, target, type_id, space_id, knowledge, output, period_days, position
      ) values (
        btrim(coalesce(v_action ->> 'name', '')),
        btrim(coalesce(v_action ->> 'instruction', '')),
        coalesce(nullif(v_action ->> 'target', ''), 'entry'),
        v_action_type_id,
        case when v_action_type_id is null then v_space_id end,
        coalesce(nullif(v_action ->> 'knowledge', ''), 'base'),
        coalesce(nullif(v_action ->> 'output', ''), 'answer'),
        nullif(v_action ->> 'period_days', '')::integer,
        extract(epoch from clock_timestamp()) + v_position
      );
    end loop;
  end if;

  return v_space_id;
end;
$$;
