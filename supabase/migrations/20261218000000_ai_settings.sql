-- DamdiPedia v2, step 2, lot 4: the AI's settings, Étoffer and "Réécrire proprement".
-- - The AI profile (spec 8.7): free notes the AI reads before every task. The part generated from
--   the levels arrives with the skills (step 3).
-- - The validation policy (spec 8.4), in user_settings.validation: what the AI may apply without
--   asking. file_capture_with_ai applies those proposals at once; the rest waits, as before.
-- - Proposals about one entry (Étoffer, spec 6.5; rewriting, spec P6), grouped by that entry
--   instead of a capture, with their own functions to store, decide and undo them.
-- - Two operations more: rewrite_entry (the clean text replaces the content, the words as typed
--   stay in raw_text) and add_field (a field added to a type, always to validate).
-- - An entry's links both ways, and today's AI use.

-- AI profile --------------------------------------------------------------------------------------

create table public.ai_profile (
  owner_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  -- Written from the levels when the skills arrive (step 3), never by the AI.
  generated text not null default '',
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_updated_at before update on public.ai_profile
  for each row execute function public.set_updated_at();

alter table public.ai_profile enable row level security;
revoke all on public.ai_profile from anon, authenticated;
grant all on public.ai_profile to service_role;
grant select on public.ai_profile to authenticated;
grant insert (notes), update (notes) on public.ai_profile to authenticated;
create policy "Owner reads" on public.ai_profile for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.ai_profile for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.ai_profile for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- The row is created with the first notes.
create function public.set_ai_profile_notes(p_notes text)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.ai_profile (notes) values (coalesce(p_notes, ''))
  on conflict (owner_id) do update set notes = excluded.notes;
$$;

-- AI settings -------------------------------------------------------------------------------------
-- validation: { create_entry, update_entry, link: 'auto' | 'confirm', rewrite_entry: { <type id>:
-- 'auto' | 'confirm' } }; anything else reads as 'confirm'. ai: { enrich_off: [<type id>] }, the
-- types for which Étoffer is not offered after a change.

alter table public.user_settings
  add constraint user_settings_validation_object check (jsonb_typeof(validation) = 'object'),
  add constraint user_settings_ai_object check (jsonb_typeof(ai) = 'object');

create function public.save_ai_settings(p_validation jsonb default null, p_ai jsonb default null)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.user_settings
  set validation = coalesce(p_validation, validation), ai = coalesce(p_ai, ai)
  where owner_id = (select auth.uid());
  if not found then
    raise exception 'Settings not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Proposals about an entry ------------------------------------------------------------------------
-- A proposal belongs to a capture (the Librarian) or to the entry it was asked about (Étoffer,
-- rewriting), never both.

alter table public.ai_proposals
  add column subject_entry_id uuid,
  add constraint ai_proposals_subject_fkey foreign key (subject_entry_id, owner_id)
    references public.entries (id, owner_id) on delete cascade,
  add constraint ai_proposals_one_group check ((capture_id is null) <> (subject_entry_id is null));
create index ai_proposals_subject_idx on public.ai_proposals (subject_entry_id, position);

-- The order in which proposals are applied: new entries and fields first, then changes, then links
-- (which may point to a new entry). Undoing goes the other way.
create function private.op_rank(p_op text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_op
    when 'create_entry' then 0
    when 'add_field' then 1
    when 'update_entry' then 2
    when 'rewrite_entry' then 3
    else 4
  end;
$$;

-- Whether the user lets the AI apply an operation without asking (spec 8.4). Creating, changing and
-- linking can be automatic, and rewriting type by type; everything else always waits.
create function private.is_automatic(p_op text, p_type_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select case
      when p_op in ('create_entry', 'update_entry', 'link') then s.validation ->> p_op = 'auto'
      when p_op = 'rewrite_entry' then s.validation -> 'rewrite_entry' ->> p_type_id::text = 'auto'
      else false
    end
    from public.user_settings as s
    where s.owner_id = (select auth.uid())
  ), false);
$$;

-- p_edit, from the review screen: { title?, fields? } replacing what the AI proposed. A null field
-- value empties the field.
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

    when 'link' then
      delete from public.relations where id = (v_proposal.result ->> 'relation_id')::uuid;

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
-- longer fits (the entry changed meanwhile) waits too. Returns how many were applied.
create function private.apply_automatic(p_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_type_id uuid;
  v_applied integer := 0;
begin
  for v_proposal in
    select p.* from public.ai_proposals as p
    where p.id = any(coalesce(p_ids, '{}'::uuid[])) and p.status = 'pending'
    order by private.op_rank(p.op), p.position
  loop
    v_type_id := case
      when v_proposal.op = 'create_entry' then nullif(v_proposal.payload ->> 'type_id', '')::uuid
      else (select e.type_id from public.entries as e where e.id = v_proposal.target_entry_id)
    end;
    continue when not private.is_automatic(v_proposal.op, v_type_id);
    continue when v_proposal.op = 'link' and (
      private.resolve_ref(v_proposal.payload -> 'from', v_proposal.capture_id) is null
      or private.resolve_ref(v_proposal.payload -> 'to', v_proposal.capture_id) is null);
    begin
      perform private.apply_proposal(v_proposal.id);
      v_applied := v_applied + 1;
    exception when check_violation or no_data_found then
      -- Left waiting: the user decides.
      null;
    end;
  end loop;
  return v_applied;
end;
$$;

revoke execute on function private.op_rank(text) from public;
revoke execute on function private.is_automatic(text, uuid) from public;
revoke execute on function private.apply_automatic(uuid[]) from public;
grant execute on function private.op_rank(text) to authenticated, service_role;
grant execute on function private.is_automatic(text, uuid) to authenticated, service_role;
grant execute on function private.apply_automatic(uuid[]) to authenticated, service_role;

-- Filing with the AI, now with the validation policy and add_field ------------------------------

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
    where coalesce(p ->> 'op', '') not in ('create_entry', 'update_entry', 'link', 'add_field')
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

-- Deciding, undoing and unfiling a capture keep their behaviour, in the order of private.op_rank.

create or replace function public.decide_proposals(
  p_capture_id uuid,
  p_accepted uuid[],
  p_edits jsonb default '{}'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_id uuid;
begin
  select status into v_status from public.captures where id = p_capture_id for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_status <> 'proposed' then
    raise exception 'This capture is already filed'
      using errcode = '23514', hint = 'capture_filed';
  end if;

  for v_id in
    select p.id from public.ai_proposals as p
    where p.capture_id = p_capture_id and p.status = 'pending'
    order by private.op_rank(p.op), p.position
  loop
    if v_id = any(coalesce(p_accepted, '{}'::uuid[])) then
      perform private.apply_proposal(v_id, coalesce(p_edits -> v_id::text, '{}'::jsonb));
    else
      update public.ai_proposals set status = 'rejected', decided_at = now() where id = v_id;
    end if;
  end loop;

  update public.captures set status = 'done' where id = p_capture_id;
end;
$$;

create or replace function public.undo_decisions(p_capture_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_capture public.captures;
  v_id uuid;
begin
  select * into v_capture from public.captures where id = p_capture_id for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_capture.status <> 'done' or v_capture.mode <> 'ai'
    or not exists (select 1 from public.ai_proposals where capture_id = p_capture_id) then
    raise exception 'Nothing to undo' using errcode = '23514', hint = 'capture_not_filed';
  end if;

  for v_id in
    select p.id from public.ai_proposals as p
    where p.capture_id = p_capture_id and p.status = 'applied'
    order by private.op_rank(p.op) desc, p.position desc
  loop
    perform private.revert_proposal(v_id);
  end loop;
  update public.ai_proposals
  set status = 'pending', result = null, decided_at = null
  where capture_id = p_capture_id;

  update public.captures set status = 'proposed' where id = p_capture_id;
end;
$$;

create or replace function public.unfile_capture(p_capture_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_session_id uuid;
  v_id uuid;
begin
  select status, session_entry_id into v_status, v_session_id
  from public.captures where id = p_capture_id
  for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_status not in ('proposed', 'done') then
    raise exception 'This capture is not filed' using errcode = '23514', hint = 'capture_not_filed';
  end if;

  for v_id in
    select p.id from public.ai_proposals as p
    where p.capture_id = p_capture_id and p.status = 'applied'
    order by private.op_rank(p.op) desc, p.position desc
  loop
    perform private.revert_proposal(v_id);
  end loop;
  delete from public.ai_proposals where capture_id = p_capture_id;

  update public.captures
  set status = 'new', mode = 'manual', session_entry_id = null
  where id = p_capture_id;
  if v_session_id is not null then
    delete from public.entries where id = v_session_id;
  end if;
end;
$$;

-- Étoffer and rewriting ---------------------------------------------------------------------------
-- The Worker stores what the AI proposes about one entry, checked already. Étoffer fills empty
-- fields (update_entry with only_empty) and links the entry to others (related_to); rewriting
-- replaces its text (rewrite_entry). A new request replaces the proposals of the same kind still
-- waiting. What the user lets the AI do alone is applied at once. Returns the proposals' ids and
-- how many were applied and wait.

create function public.store_entry_proposals(
  p_entry_id uuid,
  p_kind text,
  p_proposals jsonb default '[]'::jsonb,
  p_origin text default 'app'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_applied integer;
  v_pending integer;
begin
  if p_kind is distinct from 'enrich' and p_kind is distinct from 'rewrite' then
    raise exception 'Unknown kind of proposals' using errcode = '22023';
  end if;
  perform 1 from public.entries where id = p_entry_id and deleted_at is null for update;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(coalesce(p_proposals, '[]'::jsonb)) <> 'array' or exists (
    select 1 from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) as p
    where not coalesce(
      case p_kind
        when 'enrich' then
          (p ->> 'op' = 'update_entry' and p ->> 'target_entry_id' = p_entry_id::text
            and p #>> '{payload,only_empty}' = 'true')
          or (p ->> 'op' = 'link' and p #>> '{payload,from,entry_id}' = p_entry_id::text
            and p #>> '{payload,kind}' = 'related_to')
        else p ->> 'op' = 'rewrite_entry' and p ->> 'target_entry_id' = p_entry_id::text
      end, false)
  ) then
    raise exception 'Unsupported operation' using errcode = '22023';
  end if;

  delete from public.ai_proposals
  where subject_entry_id = p_entry_id and status = 'pending'
    and (op = 'rewrite_entry') = (p_kind = 'rewrite');

  with inserted as (
    insert into public.ai_proposals (
      id, subject_entry_id, origin, op, target_entry_id, payload, preview, reason, quote, position
    )
    select
      coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()), p_entry_id, p_origin, p ->> 'op',
      nullif(p ->> 'target_entry_id', '')::uuid, coalesce(p -> 'payload', '{}'::jsonb),
      coalesce(p -> 'preview', '{}'::jsonb), coalesce(p ->> 'reason', ''), p ->> 'quote', n
    from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) with ordinality as t(p, n)
    returning id
  )
  select array_agg(id) into v_ids from inserted;

  v_applied := private.apply_automatic(v_ids);
  select count(*) into v_pending
  from public.ai_proposals where id = any(coalesce(v_ids, '{}'::uuid[])) and status = 'pending';

  return jsonb_build_object(
    'ids', to_jsonb(coalesce(v_ids, '{}'::uuid[])), 'applied', v_applied, 'pending', v_pending);
end;
$$;

-- Applies the accepted proposals among the given ones and refuses the others, in one transaction.
-- Only proposals about an entry, all still waiting: a capture's go through decide_proposals.
create function public.decide_entry_proposals(
  p_ids uuid[],
  p_accepted uuid[],
  p_edits jsonb default '{}'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if (
    select count(*) from public.ai_proposals
    where id = any(coalesce(p_ids, '{}'::uuid[])) and capture_id is null and status = 'pending'
  ) <> (select count(distinct id) from unnest(coalesce(p_ids, '{}'::uuid[])) as t(id)) then
    raise exception 'These proposals are already decided'
      using errcode = '23514', hint = 'proposal_decided';
  end if;

  for v_id in
    select p.id from public.ai_proposals as p
    where p.id = any(p_ids)
    order by private.op_rank(p.op), p.position
  loop
    if v_id = any(coalesce(p_accepted, '{}'::uuid[])) then
      perform private.apply_proposal(v_id, coalesce(p_edits -> v_id::text, '{}'::jsonb));
    else
      update public.ai_proposals set status = 'rejected', decided_at = now() where id = v_id;
    end if;
  end loop;
end;
$$;

-- Undoes what the given proposals about an entry did, latest first: they all wait again.
create function public.undo_entry_proposals(p_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in
    select p.id from public.ai_proposals as p
    where p.id = any(coalesce(p_ids, '{}'::uuid[])) and p.capture_id is null
      and p.status = 'applied'
    order by private.op_rank(p.op) desc, p.position desc
  loop
    perform private.revert_proposal(v_id);
  end loop;
  update public.ai_proposals
  set status = 'pending', result = null, decided_at = null
  where id = any(coalesce(p_ids, '{}'::uuid[])) and capture_id is null and status = 'rejected';
end;
$$;

-- Links -------------------------------------------------------------------------------------------
-- The links of an entry both ways (spec 7: relations, incoming ones included), with what the app
-- shows of the other end. Entries in the trash are left out.

create function public.entry_links(p_entry_id uuid)
returns table (
  relation_id uuid,
  kind text,
  outgoing boolean,
  entry_id uuid,
  title text,
  type_id uuid,
  fields jsonb,
  -- The beginning of its text: what a session says, for the AI and for a glance.
  excerpt text,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.kind, r.from_id = p_entry_id, e.id, e.title, e.type_id, e.fields,
    left(e.content_text, 600), r.created_at
  from public.relations as r
  join public.entries as e
    on e.id = case when r.from_id = p_entry_id then r.to_id else r.from_id end
  where (r.from_id = p_entry_id or r.to_id = p_entry_id) and e.deleted_at is null
  order by r.created_at, r.id;
$$;

-- Today's AI use ----------------------------------------------------------------------------------
-- Per feature (spec 7 and 8.1). Gemini's free quotas start again at midnight, Pacific time (around
-- 9 a.m. in Paris): "today" starts then.

create function public.ai_usage_today()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with day as (
    select date_trunc('day', now() at time zone 'America/Los_Angeles') as start
  ),
  bounds as (
    select start at time zone 'America/Los_Angeles' as since,
      (start + interval '1 day') at time zone 'America/Los_Angeles' as resets_at
    from day
  )
  select jsonb_build_object(
    'since', b.since,
    'resets_at', b.resets_at,
    'features', coalesce((
      select jsonb_agg(jsonb_build_object(
          'feature', u.feature, 'calls', u.calls, 'failed', u.failed,
          'input_tokens', u.input_tokens, 'output_tokens', u.output_tokens)
        order by u.calls desc, u.feature)
      from (
        select a.feature, count(*) as calls, count(*) filter (where not a.ok) as failed,
          sum(a.input_tokens) as input_tokens, sum(a.output_tokens) as output_tokens
        from public.ai_usage as a
        where a.created_at >= b.since
        group by a.feature
      ) as u
    ), '[]'::jsonb)
  )
  from bounds as b;
$$;

-- Grants ------------------------------------------------------------------------------------------

revoke execute on function public.set_ai_profile_notes(text) from public, anon;
revoke execute on function public.save_ai_settings(jsonb, jsonb) from public, anon;
revoke execute on function public.store_entry_proposals(uuid, text, jsonb, text) from public, anon;
revoke execute on function public.decide_entry_proposals(uuid[], uuid[], jsonb) from public, anon;
revoke execute on function public.undo_entry_proposals(uuid[]) from public, anon;
revoke execute on function public.entry_links(uuid) from public, anon;
revoke execute on function public.ai_usage_today() from public, anon;
grant execute on function public.set_ai_profile_notes(text) to authenticated;
grant execute on function public.save_ai_settings(jsonb, jsonb) to authenticated;
grant execute on function public.store_entry_proposals(uuid, text, jsonb, text) to authenticated;
grant execute on function public.decide_entry_proposals(uuid[], uuid[], jsonb) to authenticated;
grant execute on function public.undo_entry_proposals(uuid[]) to authenticated;
grant execute on function public.entry_links(uuid) to authenticated;
grant execute on function public.ai_usage_today() to authenticated;
