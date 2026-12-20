-- DamdiPedia v2, step 4, added lot: a path of skills built from a source (docs/plan.md).
-- - A thing to know may point to its resource: the entry that teaches it (a video lesson, or the
--   entry holding a file), and for a file, the file and its page or slide.
-- - The lessons of a playlist keep the description of their video as their notes: the AI reads it.
-- - apply_source_path creates the path the user kept: new skills in the space (linked to the
--   source), things to know added to existing skills, parts and prerequisites.

-- The resource of a thing to know -------------------------------------------------------------------

-- The file's key is checked at the end of the transaction: a backup brings skill_items back before
-- files (import_backup).
alter table public.skill_items
  add column resource_entry_id uuid,
  add column resource_file_id uuid,
  add column resource_page integer check (resource_page is null or resource_page >= 1),
  add constraint skill_items_resource_entry_fkey foreign key (resource_entry_id, owner_id)
    references public.entries (id, owner_id) on delete set null (resource_entry_id),
  add constraint skill_items_resource_file_fkey foreign key (resource_file_id, owner_id)
    references public.files (id, owner_id) on delete set null (resource_file_id)
    deferrable initially deferred;
create index skill_items_resource_entry_idx on public.skill_items (resource_entry_id)
  where resource_entry_id is not null;
create index skill_items_resource_file_idx on public.skill_items (resource_file_id)
  where resource_file_id is not null;

-- The descriptions of the lessons ------------------------------------------------------------------

-- Each video may come with content (the document of its description) and content_text.
create or replace function public.import_playlist(p_space_id uuid, p_playlist jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_url text;
  v_source_type uuid;
  v_source_id uuid;
  v_lesson_type uuid;
  v_video jsonb;
  v_video_url text;
  v_lesson_id uuid;
  v_added integer := 0;
  v_kept integer := 0;
begin
  if not exists (select 1 from public.spaces where id = p_space_id) then
    raise exception 'Space not found' using errcode = 'P0002';
  end if;
  if coalesce(p_playlist ->> 'id', '') !~ '^[A-Za-z0-9_-]{10,64}$'
    or jsonb_typeof(p_playlist -> 'videos') <> 'array' then
    raise exception 'Invalid playlist' using errcode = '22023';
  end if;
  v_url := 'https://www.youtube.com/playlist?list=' || (p_playlist ->> 'id');

  -- The playlist, as a Source.
  select id into v_source_type from public.entry_types where system_kind = 'source';
  select e.id into v_source_id
  from public.entries as e
  where e.type_id = v_source_type and e.deleted_at is null and e.fields ->> 'url' = v_url
  order by e.created_at
  limit 1;
  if v_source_id is null then
    v_source_id := public.create_entry(
      v_source_type, array[p_space_id],
      left(coalesce(nullif(btrim(p_playlist ->> 'title'), ''), 'Playlist YouTube'), 200),
      jsonb_build_object('source_kind', 'playlist', 'url', v_url));
  elsif not exists (
    select 1 from public.entry_spaces where entry_id = v_source_id and space_id = p_space_id
  ) then
    insert into public.entry_spaces (entry_id, space_id) values (v_source_id, p_space_id);
  end if;

  -- The type of the lessons.
  select t.id into v_lesson_type
  from public.entry_types as t
  where t.system_kind is null and t.name = 'Leçon vidéo'
  order by t.created_at
  limit 1;
  if v_lesson_type is null then
    insert into public.entry_types (name, icon, fields)
    values ('Leçon vidéo', 'tv', '[
      {"key": "video", "label": "Vidéo", "kind": "youtube"},
      {"key": "ordre", "label": "Ordre", "kind": "number", "min": 1},
      {"key": "vue", "label": "Vue", "kind": "checkbox"}
    ]'::jsonb)
    returning id into v_lesson_type;
  end if;
  insert into public.type_spaces (type_id, space_id) values (v_lesson_type, p_space_id)
  on conflict (type_id, space_id) do nothing;
  if not exists (
    select 1 from public.views where space_id = p_space_id and type_id = v_lesson_type
  ) then
    insert into public.views (space_id, type_id, name, layout, config, position)
    values (p_space_id, v_lesson_type, 'Leçons vidéo', 'gallery',
      '{"sort": {"key": "ordre", "dir": "asc"}, "filters": [], "group_by": null, "hidden": [],
        "cover": "video"}'::jsonb,
      coalesce((select max(position) + 1 from public.views where space_id = p_space_id), 0));
  end if;

  -- The lessons.
  for v_video in select * from jsonb_array_elements(p_playlist -> 'videos') loop
    if coalesce(v_video ->> 'video_id', '') !~ '^[A-Za-z0-9_-]{11}$' then
      continue;
    end if;
    v_video_url := 'https://www.youtube.com/watch?v=' || (v_video ->> 'video_id');
    select e.id into v_lesson_id
    from public.entries as e
    where e.type_id = v_lesson_type and e.deleted_at is null and e.fields ->> 'video' = v_video_url
    order by e.created_at
    limit 1;
    if v_lesson_id is null then
      v_lesson_id := public.create_entry(
        v_lesson_type, array[p_space_id],
        left(coalesce(nullif(btrim(v_video ->> 'title'), ''), v_video ->> 'video_id'), 200),
        jsonb_build_object(
          'video', v_video_url,
          'ordre', (v_video ->> 'position')::integer,
          'vue', false));
      if jsonb_typeof(v_video -> 'content') = 'object' then
        update public.entries
        set content = v_video -> 'content', content_text = coalesce(v_video ->> 'content_text', '')
        where id = v_lesson_id;
      end if;
      v_added := v_added + 1;
    else
      update public.entries
      set fields = fields || jsonb_build_object('ordre', (v_video ->> 'position')::integer)
      where id = v_lesson_id
        and fields -> 'ordre' is distinct from to_jsonb((v_video ->> 'position')::integer);
      -- Lessons imported before the descriptions were read get theirs, if they have no notes.
      update public.entries
      set content = v_video -> 'content', content_text = coalesce(v_video ->> 'content_text', '')
      where id = v_lesson_id and content is null and content_text = ''
        and jsonb_typeof(v_video -> 'content') = 'object';
      v_kept := v_kept + 1;
    end if;
    insert into public.relations (from_id, to_id, kind)
    values (v_lesson_id, v_source_id, 'part_of')
    on conflict (from_id, to_id, kind) do nothing;
  end loop;

  return jsonb_build_object(
    'source_id', v_source_id, 'type_id', v_lesson_type, 'added', v_added, 'kept', v_kept);
end;
$$;

-- The path kept ------------------------------------------------------------------------------------

create function private.uuid_or_null(p_value text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_value::uuid
  end;
$$;

revoke execute on function private.uuid_or_null(text) from public;
grant execute on function private.uuid_or_null(text) to authenticated, service_role;

-- p_skills: [{ id, existing_id, title, part_of, after: [id], items: [{ label, resource }] }], in
-- their order, as the review kept them. id holds for the call: part_of and after name skills by
-- it. existing_id: a skill already there, which gets the new things to know (its title stays).
-- resource: { entry_id, file_id, page } or null. A thing to know the skill already has (same
-- words) is not added twice; a resource that is gone is left out; a link that would make a loop is
-- left out, as by hand.
create function public.apply_source_path(p_space_id uuid, p_source_id uuid, p_skills jsonb)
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
  v_ids jsonb := '{}'::jsonb;
  v_order uuid[] := '{}'::uuid[];
  v_position integer;
  v_label text;
  v_entry uuid;
  v_file uuid;
  v_page integer;
  v_other text;
  v_created integer := 0;
  v_items integer := 0;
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
      v_label := left(btrim(coalesce(v_item ->> 'label', '')), 300);
      if v_label = '' or exists (
        select 1 from public.skill_items as i
        where i.skill_id = v_skill_id and lower(btrim(i.label)) = lower(v_label)
      ) then
        continue;
      end if;
      select e.id into v_entry
      from public.entries as e
      where e.id = private.uuid_or_null(v_item -> 'resource' ->> 'entry_id') and e.deleted_at is null;
      select f.id into v_file
      from public.files as f
      where v_entry is not null and f.entry_id = v_entry
        and f.id = private.uuid_or_null(v_item -> 'resource' ->> 'file_id');
      v_page := case
        when v_file is not null and (v_item -> 'resource' ->> 'page') ~ '^[1-9][0-9]{0,5}$'
          then (v_item -> 'resource' ->> 'page')::integer
      end;
      insert into public.skill_items
        (skill_id, label, position, resource_entry_id, resource_file_id, resource_page)
      values (v_skill_id, v_label, v_position, v_entry, v_file, v_page);
      v_position := v_position + 1;
      v_items := v_items + 1;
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

  return jsonb_build_object('skill_ids', to_jsonb(v_order), 'created', v_created, 'items', v_items);
end;
$$;

revoke execute on function public.apply_source_path(uuid, uuid, jsonb) from public, anon;
grant execute on function public.apply_source_path(uuid, uuid, jsonb) to authenticated;
