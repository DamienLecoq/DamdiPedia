-- DamdiPedia v2, step 2: guided creation of a space (spec 6.2).
-- Through the `api` Worker, the AI asks a few questions and proposes types of entries with their
-- fields. Nothing is stored before the user validates: then create_space_with_types creates, in one
-- transaction and with the caller's rights, the space, the types kept with their fields, and
-- proposes in the space these new types and the existing ones kept (type_spaces).
-- p_space: { name, color, description }. p_types: [{ name, icon, fields }], fields checked by the
-- app as for any type. p_type_ids: existing types to propose in the space too.

create function public.create_space_with_types(
  p_space jsonb,
  p_types jsonb default '[]'::jsonb,
  p_type_ids uuid[] default '{}'::uuid[]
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
begin
  if jsonb_typeof(p_space) is distinct from 'object'
    or jsonb_typeof(coalesce(p_types, '[]'::jsonb)) <> 'array' then
    raise exception 'A space is an object, its types a list' using errcode = '22023';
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
    insert into public.entry_types (name, icon, fields, created_at, updated_at)
    values (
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

  return v_space_id;
end;
$$;

revoke execute on function public.create_space_with_types(jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.create_space_with_types(jsonb, jsonb, uuid[]) to authenticated;
