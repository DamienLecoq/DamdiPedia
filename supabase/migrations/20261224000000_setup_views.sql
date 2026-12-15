-- DamdiPedia v2, step 2 lot 5: the guided creation of a space (spec 6.2) proposes views too, and
-- fields linking to an entry of a given type, new types included.
-- create_space_with_types gains:
-- - an id for each new type, chosen by the app (`id` in p_types), so that a field of one new type
--   can link to another (`ref_type_id`) and a view can show it. Without an id, the base picks one;
-- - p_views: [{ name, layout, type_id, config }], the views of the new space, after its types. A
--   view shows a type the space proposes: one created here, or an existing one in p_type_ids.
-- As before, everything is created in one transaction, with the caller's rights.

drop function public.create_space_with_types(jsonb, jsonb, uuid[]);

create function public.create_space_with_types(
  p_space jsonb,
  p_types jsonb default '[]'::jsonb,
  p_type_ids uuid[] default '{}'::uuid[],
  p_views jsonb default '[]'::jsonb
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
begin
  if jsonb_typeof(p_space) is distinct from 'object'
    or jsonb_typeof(coalesce(p_types, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_views, '[]'::jsonb)) <> 'array' then
    raise exception 'A space is an object, its types and views lists' using errcode = '22023';
  end if;

  -- Last in the sidebar, like a space created by hand. RLS counts the caller's spaces only.
  insert into public.spaces (name, color, description, position)
  values (
    btrim(coalesce(p_space ->> 'name', '')),
    nullif(p_space ->> 'color', ''),
    nullif(btrim(coalesce(p_space ->> 'description', '')), ''),
    coalesce((select max(s.position) from public.spaces as s), 0) + 1
  )
  returning id into v_space_id;

  for v_type in
    select t.value from jsonb_array_elements(coalesce(p_types, '[]'::jsonb)) with ordinality as t
    order by t.ordinality
  loop
    -- clock_timestamp(), not now(): the types keep the proposal's order in the lists.
    insert into public.entry_types (id, name, icon, fields, created_at, updated_at)
    values (
      coalesce((v_type ->> 'id')::uuid, gen_random_uuid()),
      btrim(coalesce(v_type ->> 'name', '')),
      nullif(v_type ->> 'icon', ''),
      coalesce(v_type -> 'fields', '[]'::jsonb),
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

  return v_space_id;
end;
$$;

revoke execute on function public.create_space_with_types(jsonb, jsonb, uuid[], jsonb)
  from public, anon;
grant execute on function public.create_space_with_types(jsonb, jsonb, uuid[], jsonb)
  to authenticated;
