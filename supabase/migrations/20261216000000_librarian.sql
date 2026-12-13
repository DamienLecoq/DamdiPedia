-- DamdiPedia v2, step 2: the Librarian files a capture (spec 6.1, 8.4 and 8.5).
-- The `api` Worker reads what the capture may talk about (search_entries), asks the AI, checks its
-- answer, then calls file_capture_with_ai as the user: the session is created at once (automatic,
-- spec 8.4) and every other operation waits as a proposal. The app shows them checked by default;
-- decide_proposals applies the accepted ones in one transaction. Everything can be undone:
-- undo_decisions puts the proposals back, unfile_capture also removes the session. An entry the
-- Librarian changes first gets a version holding its previous state.

-- Proposals ---------------------------------------------------------------------------------------

create table public.ai_proposals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  capture_id uuid,
  origin text not null default 'app' check (origin in ('app', 'mcp')),
  op text not null check (op in (
    'create_entry', 'update_entry', 'rewrite_entry', 'link', 'add_evidence', 'check_item',
    'set_level', 'create_type', 'add_field', 'create_view', 'create_skill'
  )),
  target_entry_id uuid,
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  -- What the app shows: titles, field labels, values before and after.
  preview jsonb not null default '{}'::jsonb check (jsonb_typeof(preview) = 'object'),
  reason text not null default '',
  -- The words of the capture that motivate the operation (spec 8.5).
  quote text,
  position integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected')),
  -- What applying did, to undo it: the created entry, the version kept, the relation added.
  result jsonb,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (capture_id, owner_id) references public.captures (id, owner_id) on delete cascade,
  foreign key (target_entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index ai_proposals_capture_idx on public.ai_proposals (capture_id, position);
create index ai_proposals_target_idx on public.ai_proposals (target_entry_id);

create trigger set_updated_at before update on public.ai_proposals
  for each row execute function public.set_updated_at();

alter table public.ai_proposals enable row level security;
revoke all on public.ai_proposals from anon, authenticated;
grant all on public.ai_proposals to service_role;
grant select, insert, update, delete on public.ai_proposals to authenticated;
create policy "Owner reads" on public.ai_proposals for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.ai_proposals for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.ai_proposals for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.ai_proposals for delete to authenticated
  using (owner_id = (select auth.uid()));

-- AI usage (spec 8.1): one row per call, written by the Worker as the user. A log never changes.

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  feature text not null check (length(feature) between 1 and 40),
  model text not null default '',
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index ai_usage_owner_created_idx on public.ai_usage (owner_id, created_at desc);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant all on public.ai_usage to service_role;
grant select, insert on public.ai_usage to authenticated;
create policy "Owner reads" on public.ai_usage for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.ai_usage for insert to authenticated
  with check (owner_id = (select auth.uid()));

-- Captures: once the AI has filed a capture (status 'proposed'), its session exists. Its text and
-- its filing by hand are only for a capture still waiting ('new').

create or replace function public.keep_capture_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.raw_text is distinct from old.raw_text and old.status <> 'new' then
    raise exception 'A filed capture keeps its text'
      using errcode = '23514', hint = 'capture_filed';
  end if;
  return new;
end;
$$;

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

  -- RLS shows the caller's own session type only.
  select id into v_type_id from public.entry_types where system_kind = 'session';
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

-- Search (spec 10.5) -------------------------------------------------------------------------------
-- Entries whose title, text fields or content match p_query, best first. By default every word
-- must match. With p_any, one word is enough: the Librarian looks for every entry a capture may
-- talk about, so short words and bare numbers ("a", "2") are left out of that query. Entries in
-- the trash and those of the system types (sessions, skills...) are not returned.

create function public.search_entries(
  p_query text,
  p_limit integer default 20,
  p_any boolean default false
)
returns table (id uuid, type_id uuid, title text, fields jsonb, updated_at timestamptz, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select case
      when p_any then (
        select string_agg(quote_literal(l.lexeme), ' | ')::tsquery
        from unnest(to_tsvector('public.french_unaccent', coalesce(p_query, ''))) as l
        where length(l.lexeme) >= 3 and l.lexeme !~ '^[0-9]+$' and position('\' in l.lexeme) = 0
      )
      else websearch_to_tsquery('public.french_unaccent', coalesce(p_query, ''))
    end as query
  )
  select e.id, e.type_id, e.title, e.fields, e.updated_at, ts_rank(e.search, q.query) as rank
  from q
  join public.entries as e on e.search @@ q.query
  join public.entry_types as t on t.id = e.type_id
  where q.query is not null
    and numnode(q.query) > 0
    and e.deleted_at is null
    and t.system_kind is null
  order by rank desc, e.updated_at desc
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke execute on function public.search_entries(text, integer, boolean) from public, anon;
grant execute on function public.search_entries(text, integer, boolean) to authenticated;

-- Filing with the AI ------------------------------------------------------------------------------
-- p_session: { space_id, date (YYYY-MM-DD), duration_min, content (Tiptap doc), content_text }.
-- p_proposals: [{ id, op, target_entry_id, payload, preview, reason, quote }], already checked by
-- the Worker. p_raw_text is the text the AI read: if the capture changed since, nothing is filed.

create function public.file_capture_with_ai(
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
    where p ->> 'op' is distinct from 'create_entry'
      and p ->> 'op' is distinct from 'update_entry'
      and p ->> 'op' is distinct from 'link'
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

  insert into public.ai_proposals (
    id, capture_id, origin, op, target_entry_id, payload, preview, reason, quote, position
  )
  select
    coalesce(nullif(p ->> 'id', '')::uuid, gen_random_uuid()), p_capture_id, p_origin, p ->> 'op',
    nullif(p ->> 'target_entry_id', '')::uuid, coalesce(p -> 'payload', '{}'::jsonb),
    coalesce(p -> 'preview', '{}'::jsonb), coalesce(p ->> 'reason', ''), p ->> 'quote', n
  from jsonb_array_elements(coalesce(p_proposals, '[]'::jsonb)) with ordinality as t(p, n);

  select count(*) into v_pending from public.ai_proposals where capture_id = p_capture_id;

  update public.captures
  set status = case when v_pending > 0 then 'proposed' else 'done' end,
    mode = 'ai', origin = p_origin, session_entry_id = v_session_id
  where id = p_capture_id;

  return v_session_id;
end;
$$;

-- Applying and undoing, one proposal at a time ----------------------------------------------------
-- In a schema the API does not expose: the app goes through decide_proposals, undo_decisions and
-- unfile_capture. They run with the caller's rights, so these helpers must be executable by them.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- An end of a link: the capture's session, an entry, or the entry a proposal created.
create function private.resolve_ref(p_ref jsonb, p_capture_id uuid)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_ref ? 'session' then (
      select c.session_entry_id from public.captures as c where c.id = p_capture_id)
    when p_ref ? 'entry_id' then (
      select e.id from public.entries as e
      where e.id = nullif(p_ref ->> 'entry_id', '')::uuid and e.deleted_at is null)
    when p_ref ? 'proposal_id' then (
      select (p.result ->> 'entry_id')::uuid from public.ai_proposals as p
      where p.id = nullif(p_ref ->> 'proposal_id', '')::uuid and p.status = 'applied')
  end;
$$;

-- p_edit, from the review screen: { title?, fields? } replacing what the AI proposed. A null field
-- value empties the field.
create function private.apply_proposal(p_id uuid, p_edit jsonb default '{}'::jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_payload jsonb;
  v_entry_id uuid;
  v_version_id uuid;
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

    when 'update_entry' then
      -- The entry's state before the change stays in its history.
      insert into public.entry_versions (entry_id, snapshot, actor, reason)
      select e.id,
        jsonb_build_object('title', e.title, 'fields', e.fields, 'content', e.content,
          'content_text', e.content_text, 'raw_text', e.raw_text),
        case v_proposal.origin when 'mcp' then 'ai_mcp' else 'ai_app' end,
        'librarian'
      from public.entries as e
      where e.id = v_proposal.target_entry_id and e.deleted_at is null
      returning id into v_version_id;
      if v_version_id is null then
        raise exception 'Entry not found' using errcode = 'P0002';
      end if;

      update public.entries
      set fields = jsonb_strip_nulls(fields || coalesce(v_payload -> 'fields', '{}'::jsonb))
      where id = v_proposal.target_entry_id;
      update public.ai_proposals
      set status = 'applied', decided_at = now(), payload = v_payload,
        result = jsonb_build_object('version_id', v_version_id)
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

create function private.revert_proposal(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_proposal public.ai_proposals;
  v_snapshot jsonb;
begin
  select * into v_proposal from public.ai_proposals where id = p_id for update;
  if not found or v_proposal.status <> 'applied' then
    return;
  end if;

  case v_proposal.op
    when 'create_entry' then
      delete from public.entries where id = (v_proposal.result ->> 'entry_id')::uuid;
    when 'update_entry' then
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
        update public.entries
        set title = coalesce(v_snapshot ->> 'title', ''),
          fields = coalesce(v_snapshot -> 'fields', '{}'::jsonb),
          content = v_snapshot -> 'content',
          content_text = coalesce(v_snapshot ->> 'content_text', ''),
          raw_text = v_snapshot ->> 'raw_text'
        where id = v_proposal.target_entry_id;
      end if;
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

revoke execute on function private.resolve_ref(jsonb, uuid) from public;
revoke execute on function private.apply_proposal(uuid, jsonb) from public;
revoke execute on function private.revert_proposal(uuid) from public;
grant execute on function private.resolve_ref(jsonb, uuid) to authenticated, service_role;
grant execute on function private.apply_proposal(uuid, jsonb) to authenticated, service_role;
grant execute on function private.revert_proposal(uuid) to authenticated, service_role;

-- Deciding ---------------------------------------------------------------------------------------
-- Accepted proposals are applied, the others refused, in one transaction: new entries first, then
-- changes, then links (which may point to a new entry). p_edits: { "<proposal id>": edit }.

create function public.decide_proposals(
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
    order by case p.op when 'create_entry' then 0 when 'update_entry' then 1 else 2 end, p.position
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

-- Undoing the decisions: what was applied is undone, latest first, and every proposal waits again.
create function public.undo_decisions(p_capture_id uuid)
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
    order by case p.op when 'link' then 0 when 'update_entry' then 1 else 2 end, p.position desc
  loop
    perform private.revert_proposal(v_id);
  end loop;
  update public.ai_proposals
  set status = 'pending', result = null, decided_at = null
  where capture_id = p_capture_id;

  update public.captures set status = 'proposed' where id = p_capture_id;
end;
$$;

-- Undoing a filing, by hand or by the AI: what the proposals did is undone, the proposals and the
-- session go, and the capture waits in "À ranger" again.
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
    order by case p.op when 'link' then 0 when 'update_entry' then 1 else 2 end, p.position desc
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

revoke execute on function public.file_capture_with_ai(uuid, text, jsonb, jsonb, text) from public, anon;
revoke execute on function public.decide_proposals(uuid, uuid[], jsonb) from public, anon;
revoke execute on function public.undo_decisions(uuid) from public, anon;
grant execute on function public.file_capture_with_ai(uuid, text, jsonb, jsonb, text) to authenticated;
grant execute on function public.decide_proposals(uuid, uuid[], jsonb) to authenticated;
grant execute on function public.undo_decisions(uuid) to authenticated;
