-- DamdiPedia v2, step 3 lot 3: the AI and the skills (spec 6.2, 6.4, 6.7, 8.4, 8.5, annexes A1 and
-- A2).
-- - Sessions keep the difficulties the Librarian noted (field `difficulties` of the system type
--   'session', a long text, one per line): the rule 6.7 reads them (lot 4).
-- - create_space_with_types gains p_skills: the skills of the new space, with their things to
--   know, the skill each is part of and the skills that come before it (annex A2).
-- - The Librarian proposes evidence (add_evidence: the session proves a skill, with a note) and
--   things to know to check (check_item: checked, the session as its evidence). Both follow the
--   validation chosen for links (spec 8.4: "Relier, ajouter une preuve, cocher" share one line).
-- - skill_evidence lists what proves a skill, for its timeline (spec 6.4).

-- Difficulties of a session --------------------------------------------------------------------

update public.entry_types as t
set fields = t.fields || '[{"key": "difficulties", "label": "Difficultés", "kind": "long_text"}]'::jsonb
where t.system_kind = 'session'
  and not exists (
    select 1 from jsonb_array_elements(t.fields) as f where f ->> 'key' = 'difficulties');

create or replace function public.bootstrap_account(account_id uuid, account_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (account_id, nullif(split_part(coalesce(account_email, ''), '@', 1), ''));

  insert into public.user_settings (owner_id) values (account_id);

  insert into public.entry_types (owner_id, name, icon, system_kind, fields) values
    (account_id, 'Séance', 'notebook-pen', 'session', '[
      {"key": "date", "label": "Date", "kind": "date", "required": true},
      {"key": "duration_min", "label": "Durée", "kind": "number", "unit": "min", "min": 0},
      {"key": "difficulties", "label": "Difficultés", "kind": "long_text"}
    ]'::jsonb),
    (account_id, 'Compétence', 'sprout', 'skill', '[
      {"key": "level", "label": "Niveau", "kind": "number", "min": 0, "max": 4, "required": true},
      {"key": "level_suggested", "label": "Niveau suggéré", "kind": "number", "min": 0, "max": 4},
      {"key": "level_set_at", "label": "Niveau choisi le", "kind": "date"}
    ]'::jsonb),
    (account_id, 'Objectif', 'flag', 'goal', '[
      {"key": "target_date", "label": "Date visée", "kind": "date"},
      {"key": "status", "label": "Statut", "kind": "status", "required": true, "options": [
        {"value": "open", "label": "Ouvert"},
        {"value": "reached", "label": "Atteint"},
        {"value": "abandoned", "label": "Abandonné"}
      ]}
    ]'::jsonb),
    (account_id, 'Source', 'file-text', 'source', '[
      {"key": "source_kind", "label": "Genre de source", "kind": "select", "required": true, "options": [
        {"value": "pdf", "label": "PDF"},
        {"value": "pptx", "label": "PPTX"},
        {"value": "txt", "label": "Texte"},
        {"value": "mp4", "label": "Vidéo MP4"},
        {"value": "youtube", "label": "YouTube"},
        {"value": "playlist", "label": "Playlist YouTube"},
        {"value": "github", "label": "Repo GitHub"}
      ]},
      {"key": "url", "label": "Lien", "kind": "url"}
    ]'::jsonb),
    (account_id, 'Entraînement', 'dumbbell', 'training', '[
      {"key": "format", "label": "Format", "kind": "select", "options": [
        {"value": "open", "label": "Question ouverte"},
        {"value": "mcq", "label": "QCM"},
        {"value": "flashcard", "label": "Flashcard"},
        {"value": "translation", "label": "Traduction"},
        {"value": "recognition", "label": "Reconnaissance"},
        {"value": "handwriting", "label": "Écriture manuscrite"},
        {"value": "code", "label": "Code"},
        {"value": "reverse_explanation", "label": "Explication inverse"},
        {"value": "practical", "label": "Défi pratique"}
      ]},
      {"key": "generator", "label": "Générateur", "kind": "select", "options": [
        {"value": "ai", "label": "IA"},
        {"value": "local", "label": "Sans IA"}
      ]},
      {"key": "knowledge", "label": "Connaissance", "kind": "select", "options": [
        {"value": "base", "label": "Ta base"},
        {"value": "base_general", "label": "Connaissance générale"}
      ]},
      {"key": "status", "label": "Statut", "kind": "status", "options": [
        {"value": "in_progress", "label": "En cours"},
        {"value": "done", "label": "Terminé"}
      ]},
      {"key": "score", "label": "Score", "kind": "number", "min": 0}
    ]'::jsonb);
end;
$$;

-- Skills of a new space ---------------------------------------------------------------------

-- p_skills: [{ id, title, items: [label], part_of: id | null, after: [id] }], in their order. The
-- ids hold for the call only: part_of names the skill this one is part of, after the skills that
-- come before it, among those given. Links that would make a loop are refused, as by hand.

drop function if exists public.create_space_with_types(jsonb, jsonb, uuid[], jsonb);

create function public.create_space_with_types(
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
begin
  if jsonb_typeof(p_space) is distinct from 'object'
    or jsonb_typeof(coalesce(p_types, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_views, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_skills, '[]'::jsonb)) <> 'array' then
    raise exception 'A space is an object, its types, views and skills lists'
      using errcode = '22023';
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

revoke execute on function public.create_space_with_types(jsonb, jsonb, uuid[], jsonb, jsonb)
  from public, anon;
grant execute on function public.create_space_with_types(jsonb, jsonb, uuid[], jsonb, jsonb)
  to authenticated;

-- Proposals about skills ------------------------------------------------------------------

-- Whether the user lets the AI apply an operation without asking (spec 8.4). Creating, changing and
-- linking can be automatic, and rewriting type by type; adding evidence and checking a thing to
-- know follow linking (spec 8.4 puts the three on one line). Everything else always waits.
create or replace function private.is_automatic(p_op text, p_type_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select case
      when p_op in ('create_entry', 'update_entry', 'link') then s.validation ->> p_op = 'auto'
      when p_op in ('add_evidence', 'check_item') then s.validation ->> 'link' = 'auto'
      when p_op = 'rewrite_entry' then s.validation -> 'rewrite_entry' ->> p_type_id::text = 'auto'
      else false
    end
    from public.user_settings as s
    where s.owner_id = (select auth.uid())
  ), false);
$$;

-- p_edit, from the review screen: { title?, fields? } replacing what the AI proposed. A null field
-- value empties the field.
-- add_evidence: { skill_id, note }: the capture's session proves the skill, with a note (a
-- difficulty, what was done). check_item: { item_id, skill_id }: the thing to know is checked,
-- with the session as its evidence. Either is refused, without failing the others, when there is
-- nothing left to do: the skill went to the trash, the thing to know is gone or checked already.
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
        update public.entries
        set content = v_payload -> 'content', content_text = coalesce(v_payload ->> 'content_text', '')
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

create or replace function private.revert_proposal(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_snapshot jsonb;
  v_filled jsonb;
begin
  select * into v_proposal from public.ai_proposals where id = p_id for update;
  if not found or v_proposal.status <> 'applied' then
    return;
  end if;

  case v_proposal.op
    when 'create_entry' then
      delete from public.entries where id = (v_proposal.result ->> 'entry_id')::uuid;

    when 'update_entry', 'rewrite_entry' then
      v_filled := v_proposal.result -> 'filled';
      if jsonb_typeof(v_filled) = 'object' then
        -- A field filled by Étoffer empties again, unless its value changed since.
        update public.entries as e
        set fields = e.fields - array(
          select t.key from jsonb_each(v_filled) as t(key, value) where e.fields -> t.key = t.value)
        where e.id = v_proposal.target_entry_id;
      else
        select snapshot into v_snapshot
        from public.entry_versions where id = (v_proposal.result ->> 'version_id')::uuid;
        if v_snapshot is not null then
          -- The state being undone is kept too: nothing is lost.
          insert into public.entry_versions (entry_id, snapshot, actor, reason)
          select e.id,
            jsonb_build_object('title', e.title, 'fields', e.fields, 'content', e.content,
              'content_text', e.content_text, 'raw_text', e.raw_text),
            'user', 'undo'
          from public.entries as e where e.id = v_proposal.target_entry_id;
          if v_proposal.op = 'rewrite_entry' then
            -- Only the text comes back: the title and the fields may have changed since.
            update public.entries
            set content = v_snapshot -> 'content',
              content_text = coalesce(v_snapshot ->> 'content_text', ''),
              raw_text = v_snapshot ->> 'raw_text'
            where id = v_proposal.target_entry_id;
          else
            update public.entries
            set title = coalesce(v_snapshot ->> 'title', ''),
              fields = coalesce(v_snapshot -> 'fields', '{}'::jsonb),
              content = v_snapshot -> 'content',
              content_text = coalesce(v_snapshot ->> 'content_text', ''),
              raw_text = v_snapshot ->> 'raw_text'
            where id = v_proposal.target_entry_id;
          end if;
        end if;
      end if;

    when 'add_field' then
      -- Values given meanwhile stay in the entries, out of sight, and come back with the field.
      update public.entry_types as t
      set fields = coalesce((
        select jsonb_agg(f.value order by f.n)
        from jsonb_array_elements(t.fields) with ordinality as f(value, n)
        where f.value ->> 'key' is distinct from v_proposal.result ->> 'key'
      ), '[]'::jsonb)
      where t.id = (v_proposal.result ->> 'type_id')::uuid;

    when 'link', 'add_evidence' then
      delete from public.relations where id = (v_proposal.result ->> 'relation_id')::uuid;

    when 'check_item' then
      update public.skill_items
      set done = false,
        evidence_entry_id = nullif(v_proposal.result ->> 'evidence_before', '')::uuid
      where id = (v_proposal.result ->> 'item_id')::uuid;

    else
      null;
  end case;

  update public.ai_proposals
  set status = 'pending', result = null, decided_at = null
  where id = p_id;
end;
$$;

-- Applies, among the given proposals, those the user lets the AI apply alone (spec 8.4). A link
-- waits while one of its ends does not exist yet (a new entry still to validate); a change that no

-- Filing with the AI: the session keeps the difficulties noted (p_session.difficulties, a text with
-- one per line), and the proposals may add evidence and check things to know.
create or replace function public.file_capture_with_ai(
  p_capture_id uuid,
  p_raw_text text,
  p_session jsonb,
  p_proposals jsonb default '[]'::jsonb,
  p_origin text default 'app'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_capture public.captures;
  v_type_id uuid;
  v_space_id uuid := nullif(p_session ->> 'space_id', '')::uuid;
  v_fields jsonb;
  v_session_id uuid;
  v_ids uuid[];
  v_pending integer;
begin
  select * into v_capture from public.captures where id = p_capture_id for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_capture.status <> 'new' then
    raise exception 'This capture is already filed'
      using errcode = '23514', hint = 'capture_filed';
  end if;
  if v_capture.raw_text is distinct from p_raw_text then
    raise exception 'The capture changed while it was being filed'
      using errcode = '23514', hint = 'capture_changed';
  end if;
  if v_space_id is null then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) as p
    where coalesce(p ->> 'op', '') not in (
      'create_entry', 'update_entry', 'link', 'add_field', 'add_evidence', 'check_item')
  ) then
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  select id into v_type_id from public.entry_types where system_kind = 'session';
  if v_type_id is null then
    raise exception 'Session type not found' using errcode = 'P0002';
  end if;

  v_fields := jsonb_build_object(
    'date', to_char(coalesce((p_session ->> 'date')::date, current_date), 'YYYY-MM-DD'));
  if jsonb_typeof(p_session -> 'duration_min') = 'number' then
    v_fields := v_fields || jsonb_build_object('duration_min', p_session -> 'duration_min');
  end if;
  if btrim(coalesce(p_session ->> 'difficulties', '')) <> '' then
    v_fields := v_fields || jsonb_build_object(
      'difficulties', left(btrim(p_session ->> 'difficulties'), 1000));
  end if;

  -- The clean text is the session's content; the words as typed stay beside it (spec 5).
  insert into public.entries (type_id, title, fields, content, content_text, raw_text)
  values (
    v_type_id, '', v_fields, p_session -> 'content',
    coalesce(p_session ->> 'content_text', ''), v_capture.raw_text
  )
  returning id into v_session_id;

  insert into public.entry_spaces (entry_id, space_id) values (v_session_id, v_space_id);

  with inserted as (
    insert into public.ai_proposals (
      id, capture_id, origin, op, target_entry_id, payload, preview, reason, quote, position
    )
    select
      coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()), p_capture_id, p_origin,
      p ->> 'op', nullif(p ->> 'target_entry_id', '')::uuid, coalesce(p -> 'payload', '{}'::jsonb),
      coalesce(p -> 'preview', '{}'::jsonb), coalesce(p ->> 'reason', ''), p ->> 'quote', n
    from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) with ordinality as t(p, n)
    returning id
  )
  select array_agg(id) into v_ids from inserted;

  -- The session exists before the proposals are applied: links start from it.
  update public.captures
  set mode = 'ai', origin = p_origin, session_entry_id = v_session_id
  where id = p_capture_id;

  -- What the user lets the AI do alone is applied at once (spec 8.4); the rest waits.
  perform private.apply_automatic(v_ids);

  select count(*) into v_pending
  from public.ai_proposals where capture_id = p_capture_id and status = 'pending';
  update public.captures
  set status = case when v_pending > 0 then 'proposed' else 'done' end
  where id = p_capture_id;

  return v_session_id;
end;
$$;

-- The timeline of a skill (spec 6.4) ------------------------------------------------------------
-- What proves a skill: the entries linked to it as evidence, outside the trash, the latest first.
-- A session's day is its date; another entry's, the day it was linked.

create function public.skill_evidence(p_skill_id uuid)
returns table (
  relation_id uuid,
  entry_id uuid,
  title text,
  system_kind text,
  day date,
  note text,
  excerpt text,
  space_ids uuid[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    r.id,
    e.id,
    e.title,
    t.system_kind,
    case
      when t.system_kind = 'session' and coalesce(e.fields ->> 'date', '') ~ '^\d{4}-\d{2}-\d{2}$'
        then (e.fields ->> 'date')::date
      else r.created_at::date
    end as day,
    r.note,
    left(e.content_text, 200),
    coalesce(
      (select array_agg(s.space_id order by s.created_at, s.space_id)
       from public.entry_spaces as s where s.entry_id = e.id),
      '{}'::uuid[])
  from public.relations as r
  join public.entries as e on e.id = r.from_id and e.deleted_at is null
  join public.entry_types as t on t.id = e.type_id
  where r.to_id = p_skill_id and r.kind = 'evidence_for'
  order by day desc, r.created_at desc;
$$;

revoke execute on function public.skill_evidence(uuid) from public, anon;
grant execute on function public.skill_evidence(uuid) to authenticated;
