-- DamdiPedia v2, step 6, lot 3: templates of entries (spec 5, 10.1, 10.4).
-- A type may have a template: the content its new entries start from, with its blocks set for the
-- domain (a table of ingredients, the sections of a song). The guided creation proposes it; the
-- type editor changes it. create_entry copies it into the new entry; an entry the Librarian creates
-- from a capture keeps the captured text first, then the template's blocks. Old backups have no
-- template: the column is nullable, and import_backup reads it like any other column.

alter table public.entry_types
  add column template jsonb
  check (
    template is null
    or (jsonb_typeof(template) = 'object' and template ->> 'type' = 'doc'
      and octet_length(template::text) <= 200000)
  );

create or replace function public.create_entry(
  p_type_id uuid,
  p_space_ids uuid[],
  p_title text default '',
  p_fields jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if coalesce(cardinality(p_space_ids), 0) = 0 then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;

  -- The type's template, if it has one: its blocks are empty, its text is not worth searching.
  insert into public.entries (type_id, title, fields, content)
  values (
    p_type_id,
    coalesce(p_title, ''),
    coalesce(p_fields, '{}'::jsonb),
    (select t.template from public.entry_types as t where t.id = p_type_id)
  )
  returning id into new_id;

  insert into public.entry_spaces (entry_id, space_id)
  select distinct new_id, space_id from unnest(p_space_ids) as space_id;

  -- A type used in a space is proposed there for the next entries.
  insert into public.type_spaces (type_id, space_id)
  select distinct p_type_id, space_id from unnest(p_space_ids) as space_id
  on conflict (type_id, space_id) do nothing;

  return new_id;
end;
$$;

-- As before (20261228000000_skills_ai.sql), with the template kept after the captured text.
create or replace function private.apply_proposal(p_id uuid, p_edit jsonb default '{}'::jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_payload jsonb;
  v_entry public.entries;
  v_entry_id uuid;
  v_version_id uuid;
  v_result jsonb;
  v_fields jsonb;
  v_field jsonb;
  v_from uuid;
  v_to uuid;
  v_relation_id uuid;
  v_item public.skill_items;
begin
  select * into v_proposal from public.ai_proposals where id = p_id for update;
  if not found then
    raise exception 'Proposal not found' using errcode = 'P0002';
  end if;
  if v_proposal.status <> 'pending' then
    raise exception 'This proposal is already decided'
      using errcode = '23514', hint = 'proposal_decided';
  end if;

  v_payload := v_proposal.payload;
  if coalesce(p_edit, '{}'::jsonb) ? 'title' then
    v_payload := jsonb_set(v_payload, '{title}', p_edit -> 'title');
  end if;
  if jsonb_typeof(p_edit -> 'fields') = 'object' then
    v_payload := jsonb_set(
      v_payload, '{fields}', coalesce(v_payload -> 'fields', '{}'::jsonb) || (p_edit -> 'fields'));
  end if;

  case v_proposal.op
    when 'create_entry' then
      v_entry_id := public.create_entry(
        nullif(v_payload ->> 'type_id', '')::uuid,
        array(select jsonb_array_elements_text(coalesce(v_payload -> 'space_ids', '[]'::jsonb)))::uuid[],
        btrim(coalesce(v_payload ->> 'title', '')),
        jsonb_strip_nulls(coalesce(v_payload -> 'fields', '{}'::jsonb))
      );
      if jsonb_typeof(v_payload -> 'content') = 'object' then
        -- The captured text first, then the blocks of the type's template, if it has one.
        update public.entries
        set content = case
            when jsonb_typeof(content -> 'content') = 'array'
              and jsonb_typeof(v_payload -> 'content' -> 'content') = 'array'
              then jsonb_set(
                v_payload -> 'content', '{content}',
                (v_payload -> 'content' -> 'content') || (content -> 'content'))
            else v_payload -> 'content'
          end,
          content_text = coalesce(v_payload ->> 'content_text', '')
        where id = v_entry_id;
      end if;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload,
        result = jsonb_build_object('entry_id', v_entry_id)
      where id = p_id;

    when 'update_entry', 'rewrite_entry' then
      select * into v_entry from public.entries as e
      where e.id = v_proposal.target_entry_id and e.deleted_at is null
      for update;
      if not found then
        raise exception 'Entry not found' using errcode = 'P0002';
      end if;
      -- A rewrite is made from a text: if the text changed since, it would drop the new words.
      if v_proposal.op = 'rewrite_entry'
        and v_entry.content_text is distinct from coalesce(v_payload ->> 'before_text', '') then
        raise exception 'The entry changed since the AI read it'
          using errcode = '23514', hint = 'entry_changed';
      end if;

      -- The entry's state before the change stays in its history.
      insert into public.entry_versions (entry_id, snapshot, actor, reason)
      values (
        v_entry.id,
        jsonb_build_object('title', v_entry.title, 'fields', v_entry.fields,
          'content', v_entry.content, 'content_text', v_entry.content_text,
          'raw_text', v_entry.raw_text),
        case v_proposal.origin when 'mcp' then 'ai_mcp' else 'ai_app' end,
        case
          when v_proposal.op = 'rewrite_entry' then 'rewrite'
          when v_proposal.capture_id is null then 'enrich'
          else 'librarian'
        end
      )
      returning id into v_version_id;

      if v_proposal.op = 'rewrite_entry' then
        -- The words as typed stay beside the clean text (spec P6): the first ones, if the entry
        -- was rewritten before. Every state stays in the history.
        update public.entries
        set content = v_payload -> 'content',
          content_text = coalesce(v_payload ->> 'content_text', ''),
          raw_text = coalesce(raw_text, v_entry.content_text)
        where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id);
      elsif coalesce(v_payload ->> 'only_empty', '') = 'true' then
        -- Étoffer fills empty fields only: a value given meanwhile is kept.
        select coalesce(jsonb_object_agg(t.key, t.value), '{}'::jsonb) into v_fields
        from jsonb_each(coalesce(v_payload -> 'fields', '{}'::jsonb)) as t(key, value)
        where t.value <> 'null'::jsonb
          and coalesce(v_entry.fields -> t.key, 'null'::jsonb)
            in ('null'::jsonb, '""'::jsonb, '[]'::jsonb);
        update public.entries set fields = fields || v_fields where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id, 'filled', v_fields);
      else
        update public.entries
        set fields = jsonb_strip_nulls(fields || coalesce(v_payload -> 'fields', '{}'::jsonb))
        where id = v_entry.id;
        v_result := jsonb_build_object('version_id', v_version_id);
      end if;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload, result = v_result
      where id = p_id;

    when 'add_field' then
      select t.fields into v_fields from public.entry_types as t
      where t.id = nullif(v_payload ->> 'type_id', '')::uuid and t.system_kind is null
      for update;
      if not found then
        raise exception 'Type not found' using errcode = 'P0002';
      end if;
      v_field := v_payload -> 'field';
      if jsonb_typeof(v_field) is distinct from 'object' or coalesce(v_field ->> 'key', '') = ''
        or coalesce(btrim(v_field ->> 'label'), '') = '' then
        raise exception 'A field needs a key and a label' using errcode = '22023';
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_fields) as f
        where f ->> 'key' = v_field ->> 'key'
          or lower(btrim(f ->> 'label')) = lower(btrim(v_field ->> 'label'))
      ) then
        -- Added meanwhile: there is nothing left to do.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      update public.entry_types set fields = fields || jsonb_build_array(v_field)
      where id = (v_payload ->> 'type_id')::uuid;
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('type_id', v_payload ->> 'type_id', 'key', v_field ->> 'key')
      where id = p_id;

    when 'link' then
      v_from := private.resolve_ref(v_payload -> 'from', v_proposal.capture_id);
      v_to := private.resolve_ref(v_payload -> 'to', v_proposal.capture_id);
      if v_from is null or v_to is null or v_from = v_to then
        -- One end was not created (its proposal was refused): there is nothing to link.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      insert into public.relations (from_id, to_id, kind, note)
      values (v_from, v_to, coalesce(v_payload ->> 'kind', 'mentions'), v_payload ->> 'note')
      on conflict (from_id, to_id, kind) do nothing
      returning id into v_relation_id;
      -- A link that already existed is not removed by an undo.
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('relation_id', v_relation_id)
      where id = p_id;

    when 'add_evidence' then
      v_from := private.resolve_ref('{"session": true}'::jsonb, v_proposal.capture_id);
      select e.id into v_to from public.entries as e
      join public.entry_types as t on t.id = e.type_id and t.system_kind = 'skill'
      where e.id = nullif(v_payload ->> 'skill_id', '')::uuid and e.deleted_at is null;
      if v_from is null or v_to is null then
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      insert into public.relations (from_id, to_id, kind, note)
      values (v_from, v_to, 'evidence_for', nullif(btrim(coalesce(v_payload ->> 'note', '')), ''))
      on conflict (from_id, to_id, kind) do nothing
      returning id into v_relation_id;
      -- Evidence given before is not removed by an undo.
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('relation_id', v_relation_id)
      where id = p_id;

    when 'check_item' then
      v_from := private.resolve_ref('{"session": true}'::jsonb, v_proposal.capture_id);
      select i.* into v_item from public.skill_items as i
      join public.entries as e on e.id = i.skill_id and e.deleted_at is null
      where i.id = nullif(v_payload ->> 'item_id', '')::uuid
      for update of i;
      if not found or v_item.done then
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      update public.skill_items
      set done = true, evidence_entry_id = coalesce(v_from, evidence_entry_id)
      where id = v_item.id;
      update public.ai_proposals
      set status = 'applied', decided_at = now(),
        result = jsonb_build_object('item_id', v_item.id, 'evidence_before', v_item.evidence_entry_id)
      where id = p_id;

    else
      raise exception 'Unsupported operation' using errcode = '22023';
  end case;
end;
$$;

-- As before (20270107000000_training_ai.sql), with the template of each new type.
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

  return v_space_id;
end;
$$;
