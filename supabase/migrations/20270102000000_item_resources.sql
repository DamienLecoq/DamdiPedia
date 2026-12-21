-- DamdiPedia v2, step 4, added lot: several resources for a thing to know (docs/plan.md). A thing
-- to know can be taught by a video, practised on a page of exercises, and gone over again in
-- another course. "Construire un parcours" on a new source extends the path already there: it adds
-- its pages to the things to know they serve, instead of writing them again.
-- - skill_item_resources: the resources of a thing to know, in their order, each once; they
--   replace the three resource columns of skill_items (20270101000000_source_paths.sql), whose
--   values move here;
-- - apply_source_path: an item of the path can name a thing to know already there, and gives a
--   list of resources;
-- - import_backup: the new table, after skill_items.

-- Resources ---------------------------------------------------------------------------------------

alter table public.skill_items add constraint skill_items_id_owner_id_key unique (id, owner_id);

create table public.skill_item_resources (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id uuid not null,
  -- The entry that teaches it: a lesson, or the entry that holds the file.
  entry_id uuid not null,
  file_id uuid,
  page integer check (page is null or page >= 1),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint skill_item_resources_item_fkey foreign key (item_id, owner_id)
    references public.skill_items (id, owner_id) on delete cascade,
  -- A lesson deleted for good takes its resources with it; in the trash, the app hides them.
  constraint skill_item_resources_entry_fkey foreign key (entry_id, owner_id)
    references public.entries (id, owner_id) on delete cascade,
  -- Checked at the end of the transaction: import_backup inserts the files after the things to
  -- know.
  constraint skill_item_resources_file_fkey foreign key (file_id, owner_id)
    references public.files (id, owner_id) on delete cascade deferrable initially deferred,
  constraint skill_item_resources_page_of_file check (page is null or file_id is not null),
  constraint skill_item_resources_once unique nulls not distinct (item_id, entry_id, file_id, page)
);
create index skill_item_resources_entry_idx on public.skill_item_resources (entry_id);
create index skill_item_resources_file_idx on public.skill_item_resources (file_id)
  where file_id is not null;

alter table public.skill_item_resources enable row level security;
revoke all on public.skill_item_resources from anon;
grant all on public.skill_item_resources to service_role;
grant select, insert, update, delete on public.skill_item_resources to authenticated;
create policy "Owner reads" on public.skill_item_resources for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.skill_item_resources for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.skill_item_resources for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.skill_item_resources for delete to authenticated
  using (owner_id = (select auth.uid()));

insert into public.skill_item_resources (owner_id, item_id, entry_id, file_id, page, created_at)
select i.owner_id, i.id, i.resource_entry_id, i.resource_file_id,
  case when i.resource_file_id is not null then i.resource_page end, i.created_at
from public.skill_items as i
where i.resource_entry_id is not null;

alter table public.skill_items
  drop column resource_entry_id,
  drop column resource_file_id,
  drop column resource_page;

-- Adds resources to a thing to know: each must be an entry outside the trash, a file of that
-- entry, a page of that file. One already there is left out. Returns how many were added.
create function private.add_item_resources(p_item_id uuid, p_resources jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_resource jsonb;
  v_entry uuid;
  v_file uuid;
  v_page integer;
  v_position integer;
  v_added integer;
  v_count integer := 0;
begin
  if jsonb_typeof(p_resources) is distinct from 'array' then
    return 0;
  end if;
  select coalesce(max(r.position) + 1, 0) into v_position
  from public.skill_item_resources as r where r.item_id = p_item_id;
  for v_resource in
    select x.value from jsonb_array_elements(p_resources) with ordinality as x order by x.ordinality
  loop
    select e.id into v_entry
    from public.entries as e
    where e.id = private.uuid_or_null(v_resource ->> 'entry_id') and e.deleted_at is null;
    continue when v_entry is null;
    select f.id into v_file
    from public.files as f
    where f.entry_id = v_entry and f.id = private.uuid_or_null(v_resource ->> 'file_id');
    v_page := case
      when v_file is not null and (v_resource ->> 'page') ~ '^[1-9][0-9]{0,5}$'
        then (v_resource ->> 'page')::integer
    end;
    insert into public.skill_item_resources (item_id, entry_id, file_id, page, position)
    values (p_item_id, v_entry, v_file, v_page, v_position)
    on conflict do nothing;
    get diagnostics v_added = row_count;
    v_position := v_position + v_added;
    v_count := v_count + v_added;
  end loop;
  return v_count;
end;
$$;

revoke execute on function private.add_item_resources(uuid, jsonb) from public;
grant execute on function private.add_item_resources(uuid, jsonb) to authenticated, service_role;

-- The path from a source --------------------------------------------------------------------------
-- As before, but an item is either a thing to know already there (existing_item_id), which gets
-- the resources, or a new one; a new one with the label of one of the skill's things to know is
-- that one. Returns how many resources were added too.

create or replace function public.apply_source_path(p_space_id uuid, p_source_id uuid, p_skills jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_skill_type uuid;
  v_skill jsonb;
  v_item jsonb;
  v_skill_id uuid;
  v_existing uuid;
  v_target uuid;
  v_ids jsonb := '{}'::jsonb;
  v_order uuid[] := '{}'::uuid[];
  v_position integer;
  v_label text;
  v_other text;
  v_created integer := 0;
  v_items integer := 0;
  v_resources integer := 0;
begin
  if not exists (select 1 from public.spaces where id = p_space_id) then
    raise exception 'Space not found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.entries where id = p_source_id and deleted_at is null) then
    raise exception 'Source not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_skills) is distinct from 'array' then
    raise exception 'The skills are a list' using errcode = '22023';
  end if;
  select id into v_skill_type from public.entry_types where system_kind = 'skill';

  for v_skill in
    select k.value from jsonb_array_elements(p_skills) with ordinality as k order by k.ordinality
  loop
    v_existing := private.uuid_or_null(v_skill ->> 'existing_id');
    v_skill_id := null;
    if v_existing is not null then
      select e.id into v_skill_id
      from public.entries as e
      where e.id = v_existing and e.type_id = v_skill_type and e.deleted_at is null;
      if v_skill_id is null then
        continue;
      end if;
    else
      if btrim(coalesce(v_skill ->> 'title', '')) = '' then
        continue;
      end if;
      v_skill_id := public.create_entry(
        v_skill_type, array[p_space_id], left(btrim(v_skill ->> 'title'), 200), '{"level": 0}'::jsonb);
      -- The skills keep the proposal's order: the path breaks its ties by it (spec 6.4).
      update public.entries set created_at = clock_timestamp() where id = v_skill_id;
      insert into public.relations (from_id, to_id, kind)
      values (p_source_id, v_skill_id, 'related_to')
      on conflict (from_id, to_id, kind) do nothing;
      v_created := v_created + 1;
    end if;
    v_ids := v_ids || jsonb_build_object(coalesce(v_skill ->> 'id', ''), v_skill_id);
    if not v_skill_id = any (v_order) then
      v_order := v_order || v_skill_id;
    end if;

    select coalesce(max(i.position) + 1, 0) into v_position
    from public.skill_items as i where i.skill_id = v_skill_id;
    for v_item in
      select i.value from jsonb_array_elements(coalesce(v_skill -> 'items', '[]'::jsonb))
        with ordinality as i order by i.ordinality
    loop
      v_target := null;
      if private.uuid_or_null(v_item ->> 'existing_item_id') is not null then
        -- A thing to know already there, of a skill outside the trash: it gets the resources.
        select i.id into v_target
        from public.skill_items as i
        join public.entries as e on e.id = i.skill_id
        where i.id = private.uuid_or_null(v_item ->> 'existing_item_id') and e.deleted_at is null;
        continue when v_target is null;
      else
        v_label := left(btrim(coalesce(v_item ->> 'label', '')), 300);
        continue when v_label = '';
        select i.id into v_target
        from public.skill_items as i
        where i.skill_id = v_skill_id and lower(btrim(i.label)) = lower(v_label)
        order by i.position
        limit 1;
        if v_target is null then
          insert into public.skill_items (skill_id, label, position)
          values (v_skill_id, v_label, v_position)
          returning id into v_target;
          v_position := v_position + 1;
          v_items := v_items + 1;
        end if;
      end if;
      v_resources := v_resources
        + private.add_item_resources(v_target, coalesce(v_item -> 'resources', '[]'::jsonb));
    end loop;
  end loop;

  -- The links, once every skill exists: "A is part of B", "A comes before B".
  for v_skill in select k.value from jsonb_array_elements(p_skills) as k loop
    v_skill_id := private.uuid_or_null(v_ids ->> coalesce(v_skill ->> 'id', ''));
    continue when v_skill_id is null;
    v_other := v_skill ->> 'part_of';
    if v_other is not null and v_ids ? v_other then
      begin
        perform public.link_entries(v_skill_id, (v_ids ->> v_other)::uuid, 'part_of');
      exception when check_violation then
        null;
      end;
    end if;
    for v_other in
      select a.value from jsonb_array_elements_text(coalesce(v_skill -> 'after', '[]'::jsonb)) as a
    loop
      if v_ids ? v_other then
        begin
          perform public.link_entries((v_ids ->> v_other)::uuid, v_skill_id, 'prerequisite_of');
        exception when check_violation then
          null;
        end;
      end if;
    end loop;
  end loop;

  return jsonb_build_object(
    'skill_ids', to_jsonb(v_order), 'created', v_created, 'items', v_items,
    'resources', v_resources);
end;
$$;

revoke execute on function public.apply_source_path(uuid, uuid, jsonb) from public, anon;
grant execute on function public.apply_source_path(uuid, uuid, jsonb) to authenticated;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20261226000000_skills.sql), with the resources of the things to know after them.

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
    'file_pages', 'views', 'captures', 'ai_proposals', 'ai_usage', 'link_previews'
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
