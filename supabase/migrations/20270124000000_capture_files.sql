-- DamdiPedia v2, step 12 lot 1 (plan, line 57): photos and files joined to what the user tells
-- (spec 6.1). A file of public.files belongs to an entry, or to a capture not filed yet: filed, it
-- follows the capture's session (entry_id set, capture_id kept); undoing the filing gives it back to
-- the capture, which waits in "À ranger" with it. It is never lost on the way.
--
-- A capture may be only photos, without a word: its text may be empty when it has files. The app
-- creates the capture and the rows of its files in one call (create_capture, update_capture), the
-- contents follow, file by file, through the `api` Worker (R2), as for the files of an entry.
--
-- captures.attachments, never used (always '[]'), goes: the files of a capture are in public.files.

-- Files of a capture -----------------------------------------------------------------------------

alter table public.files alter column entry_id drop not null;
alter table public.files add column capture_id uuid;
-- Deferred: create_capture adds the rows of the files before the capture they belong to, so that a
-- capture made of photos only is never seen without them; a backup's files, imported before its
-- captures (import_backup), find them at the end of the import.
alter table public.files
  add constraint files_capture_fkey foreign key (capture_id, owner_id)
    references public.captures (id, owner_id) on delete cascade
    deferrable initially deferred,
  add constraint files_entry_or_capture check (entry_id is not null or capture_id is not null);
create index files_capture_idx on public.files (capture_id) where capture_id is not null;

alter table public.captures drop column attachments;

-- A capture tells something: a text, or at least one file. The check of the column goes; this
-- trigger sees the files.
alter table public.captures drop constraint captures_raw_text_check;

create function private.check_capture_told()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if btrim(new.raw_text, E' \t\r\n') = '' and not exists (
    select 1 from public.files as f where f.capture_id = new.id
  ) then
    raise exception 'A capture tells something: a text or a file'
      using errcode = '23514', hint = 'capture_empty';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_capture_told() from public;
grant execute on function private.check_capture_told() to authenticated, service_role;

create trigger check_capture_told before insert or update of raw_text on public.captures
  for each row execute function private.check_capture_told();

-- The rows of a capture's files, waiting for their content ('uploading'): [{ id, name, mime,
-- size_bytes, kind }]. A file already there (sent again after a lost answer) stays as it is. At
-- most 10 files per capture (CAPTURE_FILES_MAX). Joined in one call, they keep the order they
-- were chosen in (photo 1, photo 2…): a microsecond apart, as now() is the same for all of them.
create function private.add_capture_files(p_capture_id uuid, p_files jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if jsonb_typeof(coalesce(p_files, '[]'::jsonb)) <> 'array' then
    raise exception 'The files are a list' using errcode = '22023';
  end if;
  insert into public.files (id, capture_id, bucket, path, name, mime, size_bytes, kind, created_at)
  select
    (f ->> 'id')::uuid, p_capture_id, 'files',
    (select auth.uid())::text || '/' || ((f ->> 'id')::uuid)::text,
    left(btrim(coalesce(f ->> 'name', '')), 255), nullif(btrim(coalesce(f ->> 'mime', '')), ''),
    (f ->> 'size_bytes')::bigint, f ->> 'kind', now() + (t.n - 1) * interval '1 microsecond'
  from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) with ordinality as t (f, n)
  on conflict (id) do nothing;

  select count(*) into v_count from public.files where capture_id = p_capture_id;
  if v_count > 10 then
    raise exception 'A capture holds at most 10 files'
      using errcode = '23514', hint = 'too_many_files';
  end if;
end;
$$;

revoke execute on function private.add_capture_files(uuid, jsonb) from public;
grant execute on function private.add_capture_files(uuid, jsonb) to authenticated, service_role;

-- Saves what the user told, with the rows of its files. With an id the app chose (a capture kept
-- offline), creating it again returns the one already there, as it is.
create function public.create_capture(p_id uuid, p_text text, p_files jsonb default '[]'::jsonb)
returns public.captures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_capture public.captures;
begin
  if p_id is null then
    raise exception 'A capture needs its id' using errcode = '22023';
  end if;
  select * into v_capture from public.captures where id = p_id;
  if found then
    return v_capture;
  end if;

  -- The files first: the capture is checked with them (check_capture_told).
  perform private.add_capture_files(p_id, p_files);
  insert into public.captures (id, raw_text) values (p_id, coalesce(p_text, ''))
  returning * into v_capture;
  return v_capture;
end;
$$;

-- Changes the text of a capture not filed yet and adds files to it. A capture filed meanwhile is
-- not found: the app then saves the text as a new capture.
create function public.update_capture(p_id uuid, p_text text, p_files jsonb default '[]'::jsonb)
returns public.captures
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_capture public.captures;
begin
  perform 1 from public.captures where id = p_id and status = 'new' for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  perform private.add_capture_files(p_id, p_files);
  update public.captures set raw_text = coalesce(p_text, '')
  where id = p_id
  returning * into v_capture;
  return v_capture;
end;
$$;

revoke execute on function public.create_capture(uuid, text, jsonb) from public, anon;
revoke execute on function public.update_capture(uuid, text, jsonb) from public, anon;
grant execute on function public.create_capture(uuid, text, jsonb) to authenticated;
grant execute on function public.update_capture(uuid, text, jsonb) to authenticated;

-- The files of a capture go to its session when it is filed, and come back when the filing is
-- undone. A file keeps its entry otherwise (only its name and extraction state change): this
-- function moves them for the account, to the capture's own session only.
create function private.move_capture_files(p_capture_id uuid, p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_entry_id is not null and not exists (
    select 1 from public.captures as c
    where c.id = p_capture_id and c.session_entry_id = p_entry_id
      and c.owner_id = (select auth.uid())
  ) then
    raise exception 'The files of a capture go to its session only' using errcode = '42501';
  end if;
  update public.files set entry_id = p_entry_id
  where capture_id = p_capture_id and owner_id = (select auth.uid());
end;
$$;

revoke execute on function private.move_capture_files(uuid, uuid) from public;
grant execute on function private.move_capture_files(uuid, uuid) to authenticated, service_role;

-- Filing by hand: as before (20270123000000_app_sessions.sql), the files with the session. A
-- capture of photos only gives a session without text.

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
  if v_content_text is null then
    -- Photos only: no paragraph.
    v_content := null;
  end if;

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
  perform private.move_capture_files(p_capture_id, v_session_id);

  return v_session_id;
end;
$$;

-- Filing with the AI: as before (20270123000000_app_sessions.sql), the files with the session.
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
  perform private.move_capture_files(p_capture_id, v_session_id);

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

-- Undoing a filing: as before (20261218000000_ai_settings.sql), the files back with the capture
-- before its session goes.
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

  perform private.move_capture_files(p_capture_id, null);
  update public.captures
  set status = 'new', mode = 'manual', session_entry_id = null
  where id = p_capture_id;
  if v_session_id is not null then
    delete from public.entries where id = v_session_id;
  end if;
end;
$$;

-- Throwing a capture away ("Jeter" in "À ranger") throws its files away too: nothing shows them
-- any more. Their stored contents go through public.storage_cleanup, as for any file deleted.
create function private.drop_discarded_capture_files()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.files where capture_id = new.id and entry_id is null;
  return new;
end;
$$;

revoke execute on function private.drop_discarded_capture_files() from public;
grant execute on function private.drop_discarded_capture_files() to authenticated, service_role;

create trigger drop_discarded_capture_files after update of status on public.captures
  for each row when (new.status = 'discarded' and old.status is distinct from 'discarded')
  execute function private.drop_discarded_capture_files();
