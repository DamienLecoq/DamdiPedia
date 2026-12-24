-- DamdiPedia v2, step 6 lot 7: dashboards of widgets (spec 3, 7, 10.1). One for the account
-- (space_id null), folded in the journal, and one per space. The widgets are a list the app reads
-- with indulgence (packages/shared/src/dashboards.ts) and computes itself. Without a row, the app
-- shows a dashboard of its own; the row is written when the dashboard is first changed.

create table public.dashboards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  space_id uuid,
  widgets jsonb not null default '[]'::jsonb
    check (jsonb_typeof(widgets) = 'array' and octet_length(widgets::text) <= 50000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One per space, and one for the account: null counts as one value here.
  unique nulls not distinct (owner_id, space_id),
  foreign key (space_id, owner_id) references public.spaces (id, owner_id) on delete cascade
);
create index dashboards_space_idx on public.dashboards (space_id);

create trigger set_updated_at before update on public.dashboards
  for each row execute function public.set_updated_at();

alter table public.dashboards enable row level security;
revoke all on public.dashboards from anon;
grant all on public.dashboards to service_role;
grant select, insert, update, delete on public.dashboards to authenticated;
create policy "Owner reads" on public.dashboards for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.dashboards for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.dashboards for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.dashboards for delete to authenticated
  using (owner_id = (select auth.uid()));

-- The guided creation of a space ------------------------------------------------------------------
-- As before (20270111000000_type_templates.sql), with the widgets of the space's dashboard, if the
-- AI proposed some and they were kept: p_space -> 'dashboard', a list of widgets.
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

  return v_space_id;
end;
$$;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270110000000_tierlists.sql), with the dashboards after the views.

create or replace function public.import_backup(p_mode text, p_tables jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  -- The tables of the export, in an order they can be inserted in, with their owner column.
  v_tables text[] := array[
    'profiles', 'user_settings', 'ai_profile', 'spaces', 'entry_types', 'type_spaces', 'entries',
    'entry_spaces', 'relations', 'skill_items', 'skill_item_resources', 'entry_versions', 'files',
    'file_pages', 'transcripts', 'transcript_segments', 'training_items', 'views',
    'tierlist_placements', 'dashboards', 'captures', 'ai_proposals', 'ai_usage', 'link_previews'
  ];
  v_table text;
  v_owner text;
  v_rows jsonb;
  v_columns text;
  v_count integer;
  v_result jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('add', 'replace') then
    raise exception 'The mode is add or replace' using errcode = '22023';
  end if;
  if jsonb_typeof(p_tables) is distinct from 'object' then
    raise exception 'The tables are an object' using errcode = '22023';
  end if;

  foreach v_table in array v_tables loop
    v_owner := case v_table when 'profiles' then 'id' else 'owner_id' end;
    v_rows := coalesce(p_tables -> v_table, '[]'::jsonb);
    if jsonb_typeof(v_rows) <> 'array' then
      raise exception 'Table % is a list of rows', v_table using errcode = '22023';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_rows) as r
      where jsonb_typeof(r) <> 'object' or (r ->> v_owner) is distinct from v_uid::text
    ) then
      raise exception 'This backup holds rows of another account'
        using errcode = '23514', hint = 'other_account';
    end if;
  end loop;

  if p_mode = 'replace' then
    -- The last tables first; the profile stays. Deleting entries takes their spaces, links,
    -- versions and files with them; the content of the files goes to storage_cleanup.
    for i in reverse array_length(v_tables, 1)..2 loop
      execute format('delete from public.%I where owner_id = $1', v_tables[i]) using v_uid;
    end loop;
  end if;

  foreach v_table in array v_tables loop
    v_rows := coalesce(p_tables -> v_table, '[]'::jsonb);
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
    into v_columns
    from pg_catalog.pg_attribute as a
    where a.attrelid = format('public.%I', v_table)::regclass
      and a.attnum > 0
      and not a.attisdropped
      and a.attgenerated = ''
      and (v_table <> 'profiles' or a.attname <> 'id');

    if v_table = 'profiles' then
      -- The profile always exists: in 'replace', it takes the values of the backup.
      if p_mode = 'replace' and jsonb_array_length(v_rows) > 0 then
        execute format(
          'update public.profiles set (%s) = (select %s from jsonb_populate_record(null::public.profiles, $1)) where id = $2',
          v_columns, v_columns
        ) using v_rows -> 0, v_uid;
      end if;
      continue;
    end if;

    execute format(
      'insert into public.%I (%s) select %s from jsonb_populate_recordset(null::public.%I, $1) on conflict do nothing',
      v_table, v_columns, v_columns, v_table
    ) using v_rows;
    get diagnostics v_count = row_count;
    v_result := v_result || jsonb_build_object(v_table, v_count);
  end loop;

  -- A file that came back keeps its stored content: it must not be cleaned up.
  delete from public.storage_cleanup as c
  using jsonb_array_elements(coalesce(p_tables -> 'files', '[]'::jsonb)) as f
  where c.owner_id = v_uid and c.bucket = f ->> 'bucket' and c.path = f ->> 'path';

  return v_result;
end;
$$;
