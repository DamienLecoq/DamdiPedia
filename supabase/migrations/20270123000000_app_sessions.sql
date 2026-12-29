-- DamdiPedia v2, lot added after step 11 (plan, line 54): a text from another app, recognized and
-- filed. A workout told by Hevy, a run told by Strava: the user pastes the text the app shares
-- into « Qu'as-tu fait ? », and the Librarian recognizes the app. The first time, it proposes a
-- session type of the app's own, named after it (« Séance Hevy »), with the fields and the table
-- that fit what the app gives (create_type); once validated, the next sessions of that app are
-- filed with it at once.
--
-- So there are several session types: the default one, without an app, and one per app. They are
-- all sessions (system_kind 'session'): the journal, the dashboards, the automations, the evidence
-- of the skills and the exports take them as they take sessions. Only the lookups of « the »
-- session type, to file a capture or a training, take the default one.

alter table public.entry_types add column app text;
alter table public.entry_types add constraint entry_types_app_check
  check (app is null or coalesce(system_kind = 'session' and length(btrim(app)) between 1 and 60, false));

drop index public.entry_types_system_kind_idx;
create unique index entry_types_system_kind_idx
  on public.entry_types (owner_id, system_kind)
  where system_kind is not null and app is null;
-- One type per app: « Hevy » and « hevy » are the same app.
create unique index entry_types_app_idx
  on public.entry_types (owner_id, lower(btrim(app)))
  where app is not null;

-- The user makes the session type of an app (by validating it), and may delete it while no session
-- has it: the foreign key of the entries keeps it otherwise. The other system types stay as they were.
drop policy "Owner inserts" on public.entry_types;
create policy "Owner inserts" on public.entry_types for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (system_kind is null or (system_kind = 'session' and app is not null))
  );
drop policy "Owner deletes" on public.entry_types;
create policy "Owner deletes" on public.entry_types for delete to authenticated
  using (owner_id = (select auth.uid()) and (system_kind is null or app is not null));

-- Filing by hand and finishing a training: the default session type, as before
-- (20261216000000_librarian.sql, 20270105000000_trainings.sql).

create or replace function public.file_capture_as_session(
  p_capture_id uuid,
  p_space_id uuid,
  p_date date
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_text text;
  v_type_id uuid;
  v_content jsonb;
  v_content_text text;
  v_session_id uuid;
begin
  select status, raw_text into v_status, v_text
  from public.captures where id = p_capture_id
  for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_status <> 'new' then
    raise exception 'This capture is already filed'
      using errcode = '23514', hint = 'capture_filed';
  end if;
  if p_space_id is null then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;

  -- RLS shows the caller's own session types only; the default one has no app.
  select id into v_type_id from public.entry_types where system_kind = 'session' and app is null;
  if v_type_id is null then
    raise exception 'Session type not found' using errcode = 'P0002';
  end if;

  select
    jsonb_build_object('type', 'doc', 'content', jsonb_agg(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', line)))
      order by n)),
    string_agg(line, E'\n' order by n)
  into v_content, v_content_text
  from (
    select btrim(line, E' \t') as line, n
    from unnest(string_to_array(replace(v_text, E'\r', ''), E'\n')) with ordinality as t(line, n)
  ) as lines
  where line <> '';

  insert into public.entries (type_id, title, fields, content, content_text)
  values (
    v_type_id, '', jsonb_build_object('date', to_char(coalesce(p_date, current_date), 'YYYY-MM-DD')),
    v_content, coalesce(v_content_text, '')
  )
  returning id into v_session_id;

  insert into public.entry_spaces (entry_id, space_id) values (v_session_id, p_space_id);

  update public.captures
  set status = 'done', mode = 'manual', session_entry_id = v_session_id
  where id = p_capture_id;

  return v_session_id;
end;
$$;

create or replace function public.finish_training(p_training_id uuid, p_date date, p_duration_min integer)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_title text;
  v_fields jsonb;
  v_session_type uuid;
  v_session_id uuid;
  v_tally record;
  v_score integer;
  v_fields_out jsonb;
begin
  select e.title, e.fields into v_title, v_fields
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = p_training_id and t.system_kind = 'training' and e.deleted_at is null
  for update of e;
  if not found then
    raise exception 'Training not found' using errcode = 'P0002';
  end if;
  if v_fields ->> 'status' = 'done' then
    raise exception 'This training is finished' using errcode = '23514', hint = 'training_done';
  end if;
  if p_duration_min is not null and p_duration_min not between 0 and 1440 then
    raise exception 'A duration goes from 0 to 1440 minutes' using errcode = '22023';
  end if;

  update public.training_items set result = 'skipped'
  where training_id = p_training_id and result is null;

  select * into v_tally from private.training_tally(p_training_id);
  v_score := round(100 * v_tally.points / greatest(v_tally.total, 1))::integer;

  select id into v_session_type from public.entry_types
  where system_kind = 'session' and app is null;
  if v_session_type is null then
    raise exception 'Session type not found' using errcode = 'P0002';
  end if;

  v_fields_out := jsonb_build_object('date', to_char(coalesce(p_date, current_date), 'YYYY-MM-DD'));
  if p_duration_min is not null then
    v_fields_out := v_fields_out || jsonb_build_object('duration_min', p_duration_min);
  end if;

  insert into public.entries (type_id, title, fields, content, content_text)
  values (
    v_session_type,
    '',
    v_fields_out,
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'Entraînement '),
        jsonb_build_object('type', 'mention', 'attrs',
          jsonb_build_object('id', p_training_id, 'label', v_title)),
        jsonb_build_object('type', 'text', 'text', ' : ' || v_tally.summary || '.'))))),
    'Entraînement ' || v_title || ' : ' || v_tally.summary || '.'
  )
  returning id into v_session_id;

  insert into public.entry_spaces (entry_id, space_id)
  select v_session_id, s.space_id from public.entry_spaces as s where s.entry_id = p_training_id;

  update public.entries
  set fields = fields || jsonb_build_object(
    'status', 'done', 'score', v_score, 'session_id', v_session_id)
  where id = p_training_id;

  return v_session_id;
end;
$$;

-- Filing with the AI ------------------------------------------------------------------------------
-- As before (20261228000000_skills_ai.sql), with the session types of the apps. p_session may name
-- one (type_id), with the session's title (the one the app gave it) and the values of the type's
-- own fields: the session told by an app whose type exists. Without it, or if that type is gone,
-- the session has the default type. The proposals may create the type of an app (create_type).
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
  v_app_type boolean := false;
  v_space_id uuid := nullif(p_session ->> 'space_id', '')::uuid;
  v_fields jsonb;
  v_title text := '';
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
      'create_entry', 'update_entry', 'link', 'add_field', 'add_evidence', 'check_item',
      'create_type')
  ) then
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  -- The type of the app that told the session, if it has one; else the default session type.
  if nullif(p_session ->> 'type_id', '') is not null then
    select id into v_type_id from public.entry_types
    where id = (p_session ->> 'type_id')::uuid and system_kind = 'session' and app is not null;
    v_app_type := v_type_id is not null;
  end if;
  if v_type_id is null then
    select id into v_type_id from public.entry_types where system_kind = 'session' and app is null;
  end if;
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
  if v_app_type then
    -- The values of the app's own fields; the date, the duration and the difficulties are above.
    if jsonb_typeof(p_session -> 'fields') = 'object' then
      v_fields := jsonb_strip_nulls(
        (p_session -> 'fields') - array['date', 'duration_min', 'difficulties']) || v_fields;
    end if;
    v_title := left(btrim(coalesce(p_session ->> 'title', '')), 300);
  end if;

  -- The clean text is the session's content; the words as typed stay beside it (spec 5).
  insert into public.entries (type_id, title, fields, content, content_text, raw_text)
  values (
    v_type_id, v_title, v_fields, p_session -> 'content',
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

  -- What the user lets the AI do alone is applied at once (spec 8.4); the rest waits. Creating a
  -- type always waits.
  perform private.apply_automatic(v_ids);

  select count(*) into v_pending
  from public.ai_proposals where capture_id = p_capture_id and status = 'pending';
  update public.captures
  set status = case when v_pending > 0 then 'proposed' else 'done' end
  where id = p_capture_id;

  return v_session_id;
end;
$$;

-- Applying and undoing a proposal -----------------------------------------------------------------
-- As before (20270114000000_field_sources.sql, 20261228000000_skills_ai.sql), with create_type:
-- { app, title (the type's name), field_defs (the app's own fields), template (a doc with the
-- app's table, empty), fields (the session's values of these fields), session_title, content,
-- content_text (the session's content, with the table filled) }. The capture's session takes the
-- new type, with the fields of the default session type and the app's own after them, and its
-- title, values and content; its state before stays in its history. A type made meanwhile for the
-- same app is used as it is. Undoing gives the session back its type and its state, and removes
-- the type made, unless another session uses it now.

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
  v_type public.entry_types;
  v_type_id uuid;
  v_app text;
  v_name text;
  v_created boolean;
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
        v_fields := coalesce(v_payload -> 'fields', '{}'::jsonb);
        -- The pages the values come from, key by key: the new ones, and the old ones of the values
        -- left as they were.
        v_field := (coalesce(v_entry.fields -> '_sources', '{}'::jsonb)
            - array(select jsonb_object_keys(v_fields)))
          || coalesce(v_fields -> '_sources', '{}'::jsonb);
        update public.entries
        set fields = jsonb_strip_nulls(case
            when v_field = '{}'::jsonb then (fields || (v_fields - '_sources')) - '_sources'
            else fields || (v_fields - '_sources') || jsonb_build_object('_sources', v_field)
          end)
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

    when 'create_type' then
      v_entry_id := private.resolve_ref('{"session": true}'::jsonb, v_proposal.capture_id);
      select * into v_entry from public.entries as e
      where e.id = v_entry_id and e.deleted_at is null
      for update;
      if not found then
        -- The session is gone: there is nothing to file.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      select t.* into v_type from public.entry_types as t where t.id = v_entry.type_id;
      if v_type.system_kind is distinct from 'session' or v_type.app is not null then
        -- The session has the type of an app already: there is nothing left to do.
        update public.ai_proposals set status = 'rejected', decided_at = now() where id = p_id;
        return;
      end if;
      v_app := left(btrim(coalesce(v_payload ->> 'app', '')), 60);
      v_name := left(btrim(coalesce(v_payload ->> 'title', '')), 80);
      if v_app = '' or v_name = '' then
        raise exception 'The type of an app needs the app and a name' using errcode = '22023';
      end if;

      -- A type made meanwhile for the same app is used as it is.
      select t.id into v_type_id from public.entry_types as t
      where t.system_kind = 'session' and t.app is not null and lower(btrim(t.app)) = lower(v_app);
      v_created := v_type_id is null;
      if v_created then
        insert into public.entry_types (name, icon, color, system_kind, app, fields, display, template)
        values (
          v_name, v_type.icon, v_type.color, 'session', v_app,
          v_type.fields || coalesce((
            select jsonb_agg(f.value order by f.n)
            from jsonb_array_elements(case
                when jsonb_typeof(v_payload -> 'field_defs') = 'array' then v_payload -> 'field_defs'
                else '[]'::jsonb
              end) with ordinality as f(value, n)
            where jsonb_typeof(f.value) = 'object'
              and not exists (
                select 1 from jsonb_array_elements(v_type.fields) as b
                where b ->> 'key' = f.value ->> 'key')
          ), '[]'::jsonb),
          v_type.display,
          case when jsonb_typeof(v_payload -> 'template') = 'object' then v_payload -> 'template' end
        )
        returning id into v_type_id;
      end if;

      -- The session's state before stays in its history.
      insert into public.entry_versions (entry_id, snapshot, actor, reason)
      values (
        v_entry.id,
        jsonb_build_object('title', v_entry.title, 'fields', v_entry.fields,
          'content', v_entry.content, 'content_text', v_entry.content_text,
          'raw_text', v_entry.raw_text),
        case v_proposal.origin when 'mcp' then 'ai_mcp' else 'ai_app' end,
        'librarian'
      )
      returning id into v_version_id;

      update public.entries
      set type_id = v_type_id,
        title = left(btrim(coalesce(v_payload ->> 'session_title', '')), 300),
        fields = jsonb_strip_nulls(fields || case
            when jsonb_typeof(v_payload -> 'fields') = 'object'
              then (v_payload -> 'fields') - array['date', 'duration_min', 'difficulties']
            else '{}'::jsonb
          end),
        content = case
            when jsonb_typeof(v_payload -> 'content') = 'object' then v_payload -> 'content'
            else content
          end,
        content_text = case
            when jsonb_typeof(v_payload -> 'content') = 'object'
              then coalesce(v_payload ->> 'content_text', '')
            else content_text
          end
      where id = v_entry.id;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload,
        result = jsonb_build_object('entry_id', v_entry.id, 'type_id', v_type_id,
          'created', v_created, 'version_id', v_version_id, 'type_before', v_entry.type_id)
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
  v_entry_id uuid;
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

    when 'create_type' then
      v_entry_id := nullif(v_proposal.result ->> 'entry_id', '')::uuid;
      select snapshot into v_snapshot
      from public.entry_versions where id = (v_proposal.result ->> 'version_id')::uuid;
      if v_snapshot is not null then
        -- The state being undone is kept too: nothing is lost.
        insert into public.entry_versions (entry_id, snapshot, actor, reason)
        select e.id,
          jsonb_build_object('title', e.title, 'fields', e.fields, 'content', e.content,
            'content_text', e.content_text, 'raw_text', e.raw_text),
          'user', 'undo'
        from public.entries as e where e.id = v_entry_id;
        update public.entries
        set type_id = coalesce(nullif(v_proposal.result ->> 'type_before', '')::uuid, type_id),
          title = coalesce(v_snapshot ->> 'title', ''),
          fields = coalesce(v_snapshot -> 'fields', '{}'::jsonb),
          content = v_snapshot -> 'content',
          content_text = coalesce(v_snapshot ->> 'content_text', ''),
          raw_text = v_snapshot ->> 'raw_text'
        where id = v_entry_id;
      end if;
      -- The type made for the app goes too, unless another session uses it now.
      if v_proposal.result ->> 'created' = 'true' then
        delete from public.entry_types as t
        where t.id = (v_proposal.result ->> 'type_id')::uuid
          and not exists (select 1 from public.entries as e where e.type_id = t.id);
      end if;

    else
      null;
  end case;

  update public.ai_proposals
  set status = 'pending', result = null, decided_at = null
  where id = p_id;
end;
$$;
