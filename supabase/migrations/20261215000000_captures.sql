-- DamdiPedia v2, step 2: captures (spec 6.1 and 10.1). What the user tells is saved before anything
-- else and never lost: filing it only changes its status, and its text stays as typed.
-- Filing by hand turns it into a session (system type 'session', spec 10.2) in one transaction;
-- undoing removes that session and puts the capture back in "À ranger".

create table public.captures (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  raw_text text not null check (length(btrim(raw_text, E' \t\r\n')) > 0),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  origin text not null default 'app' check (origin in ('app', 'mcp')),
  mode text not null default 'manual' check (mode in ('manual', 'ai')),
  status text not null default 'new' check (status in ('new', 'proposed', 'done', 'discarded')),
  session_entry_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (session_entry_id, owner_id) references public.entries (id, owner_id)
    on delete set null (session_entry_id)
);
create index captures_owner_status_idx on public.captures (owner_id, status, created_at desc);

create trigger set_updated_at before update on public.captures
  for each row execute function public.set_updated_at();

-- The text of a filed or discarded capture is the original: it no longer changes.
create function public.keep_capture_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.raw_text is distinct from old.raw_text and old.status not in ('new', 'proposed') then
    raise exception 'A filed capture keeps its text'
      using errcode = '23514', hint = 'capture_filed';
  end if;
  return new;
end;
$$;

revoke execute on function public.keep_capture_text() from public, anon, authenticated;

create trigger keep_capture_text before update on public.captures
  for each row execute function public.keep_capture_text();

-- The owner reads, writes and discards; nobody deletes a capture. Supabase grants everything on
-- new tables by default: revoke it first, so that a delete is refused instead of matching no row.
alter table public.captures enable row level security;
revoke all on public.captures from anon, authenticated;
grant all on public.captures to service_role;
grant select, insert, update on public.captures to authenticated;
create policy "Owner reads" on public.captures for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.captures for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.captures for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Filing by hand -----------------------------------------------------------------------------------
-- The session's content is the capture's text, one paragraph per non-empty line, as `textToDoc`
-- does in packages/shared. Its date is the user's day (YYYY-MM-DD), given by the app.

create function public.file_capture_as_session(p_capture_id uuid, p_space_id uuid, p_date date)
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
  if v_status not in ('new', 'proposed') then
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

-- Undoing a filing: the session it created goes, the capture waits in "À ranger" again.
create function public.unfile_capture(p_capture_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_session_id uuid;
begin
  select status, session_entry_id into v_status, v_session_id
  from public.captures where id = p_capture_id
  for update;
  if not found then
    raise exception 'Capture not found' using errcode = 'P0002';
  end if;
  if v_status <> 'done' then
    raise exception 'This capture is not filed' using errcode = '23514', hint = 'capture_not_filed';
  end if;

  update public.captures set status = 'new', session_entry_id = null where id = p_capture_id;
  if v_session_id is not null then
    delete from public.entries where id = v_session_id;
  end if;
end;
$$;

revoke execute on function public.file_capture_as_session(uuid, uuid, date) from public, anon;
revoke execute on function public.unfile_capture(uuid) from public, anon;
grant execute on function public.file_capture_as_session(uuid, uuid, date) to authenticated;
grant execute on function public.unfile_capture(uuid) to authenticated;
