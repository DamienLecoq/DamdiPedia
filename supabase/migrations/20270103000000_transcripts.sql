-- DamdiPedia v2, step 4 lot 4: transcripts of recorded courses (spec 8.8). The sound of an MP4 is
-- read in the browser and sent in chunks of about ten minutes to the api Worker, which has Gemini
-- transcribe them; the video is neither sent nor stored. Each chunk's segments are saved as they
-- come: a transcript stopped half way keeps what was done, and goes on from there.
-- - transcripts, transcript_segments: a transcript per recording, its segments timed in seconds
--   from the start of the video, searchable like the pages of a file;
-- - save_transcript_part: the segments of a chunk;
-- - search_all: the segments join the results, with their time;
-- - skill_item_resources: a thing to know can point to a moment of a transcript;
-- - import_backup: the two new tables.

-- Transcripts --------------------------------------------------------------------------------------

create table public.transcripts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  -- The name of the recording, as the person's file is named: it says which video to open.
  name text not null check (length(btrim(name)) between 1 and 255),
  source_kind text not null check (source_kind in ('mp4', 'audio')),
  language text check (language is null or length(language) between 2 and 20),
  duration_s double precision not null check (duration_s >= 0),
  -- How far the transcript goes, while it is not done.
  done_s double precision not null default 0 check (done_s >= 0),
  status text not null default 'pending' check (status in ('pending', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index transcripts_entry_idx on public.transcripts (entry_id);

create table public.transcript_segments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  transcript_id uuid not null,
  start_s double precision not null check (start_s >= 0),
  end_s double precision not null,
  "text" text not null check (length("text") between 1 and 5000),
  search tsvector generated always as (to_tsvector('public.french_unaccent', "text")) stored,
  created_at timestamptz not null default now(),
  check (end_s >= start_s),
  foreign key (transcript_id, owner_id) references public.transcripts (id, owner_id)
    on delete cascade
);
create index transcript_segments_transcript_idx
  on public.transcript_segments (transcript_id, start_s);
create index transcript_segments_search_idx on public.transcript_segments using gin (search);

create trigger set_updated_at before update on public.transcripts
  for each row execute function public.set_updated_at();

do $$
declare
  t text;
begin
  foreach t in array array['transcripts', 'transcript_segments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format(
      'create policy "Owner reads" on public.%I for select to authenticated '
      'using (owner_id = (select auth.uid()))', t);
    execute format(
      'create policy "Owner inserts" on public.%I for insert to authenticated '
      'with check (owner_id = (select auth.uid()))', t);
    execute format(
      'create policy "Owner updates" on public.%I for update to authenticated '
      'using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t);
    execute format(
      'create policy "Owner deletes" on public.%I for delete to authenticated '
      'using (owner_id = (select auth.uid()))', t);
  end loop;
end;
$$;

-- A transcript stays with its entry and its recording.
revoke update on public.transcripts from authenticated;
grant update (name, language, done_s, status) on public.transcripts to authenticated;

-- Saves the segments of a chunk, from p_from_s (when the chunk starts): those saved before from
-- there are replaced, so that a chunk sent again is not written twice. p_done_s: where the
-- transcript now goes; p_last marks it done.
create function public.save_transcript_part(
  p_transcript_id uuid,
  p_from_s double precision,
  p_segments jsonb,
  p_done_s double precision,
  p_last boolean,
  p_language text default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_saved integer;
begin
  if p_from_s is null or p_from_s < 0 or p_done_s is null or p_done_s < p_from_s then
    raise exception 'invalid times' using errcode = '22023';
  end if;
  if jsonb_typeof(p_segments) is distinct from 'array' then
    raise exception 'The segments are a list' using errcode = '22023';
  end if;
  -- The owner's rights apply: another account's transcript is not found.
  perform 1 from public.transcripts where id = p_transcript_id for update;
  if not found then
    raise exception 'transcript not found' using errcode = 'P0002';
  end if;

  delete from public.transcript_segments
  where transcript_id = p_transcript_id and start_s >= p_from_s;
  insert into public.transcript_segments (transcript_id, start_s, end_s, "text")
  select p_transcript_id, s.start_s, greatest(s.end_s, s.start_s), left(btrim(s.segment_text), 5000)
  from (
    select (x.value ->> 'start_s')::double precision as start_s,
      (x.value ->> 'end_s')::double precision as end_s,
      x.value ->> 'text' as segment_text
    from jsonb_array_elements(p_segments) as x
    where jsonb_typeof(x.value -> 'start_s') = 'number'
      and jsonb_typeof(x.value -> 'end_s') = 'number'
      and jsonb_typeof(x.value -> 'text') = 'string'
  ) as s
  where s.start_s >= p_from_s and btrim(s.segment_text) <> '';
  get diagnostics v_saved = row_count;

  update public.transcripts
  set done_s = p_done_s,
    status = case when p_last then 'done' else 'pending' end,
    language = coalesce(language, nullif(left(btrim(coalesce(p_language, '')), 20), ''))
  where id = p_transcript_id;
  return v_saved;
end;
$$;

revoke execute on function public.save_transcript_part(uuid, double precision, jsonb, double precision, boolean, text)
  from public, anon;
grant execute on function public.save_transcript_part(uuid, double precision, jsonb, double precision, boolean, text)
  to authenticated;

-- A moment of a transcript as the resource of a thing to know ---------------------------------------

alter table public.skill_item_resources
  add column transcript_id uuid,
  add column start_s integer check (start_s is null or start_s >= 0),
  -- Checked at the end of the transaction, like the files: import_backup inserts the transcripts
  -- after the things to know.
  add constraint skill_item_resources_transcript_fkey foreign key (transcript_id, owner_id)
    references public.transcripts (id, owner_id) on delete cascade deferrable initially deferred,
  add constraint skill_item_resources_moment_of_transcript
    check (start_s is null or transcript_id is not null),
  add constraint skill_item_resources_file_or_transcript
    check (file_id is null or transcript_id is null),
  drop constraint skill_item_resources_once,
  add constraint skill_item_resources_once
    unique nulls not distinct (item_id, entry_id, file_id, page, transcript_id, start_s);
create index skill_item_resources_transcript_idx on public.skill_item_resources (transcript_id)
  where transcript_id is not null;

-- As before (20270102000000_item_resources.sql), and a resource can be a moment of a transcript of
-- the entry (transcript_id, start_s in seconds).
create or replace function private.add_item_resources(p_item_id uuid, p_resources jsonb)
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
  v_transcript uuid;
  v_start integer;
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
    v_transcript := null;
    v_start := null;
    if v_file is null then
      select t.id into v_transcript
      from public.transcripts as t
      where t.entry_id = v_entry and t.id = private.uuid_or_null(v_resource ->> 'transcript_id');
      v_start := case
        when v_transcript is not null and (v_resource ->> 'start_s') ~ '^[0-9]{1,6}(\.[0-9]+)?$'
          then floor((v_resource ->> 'start_s')::numeric)::integer
      end;
    end if;
    insert into public.skill_item_resources
      (item_id, entry_id, file_id, page, transcript_id, start_s, position)
    values (p_item_id, v_entry, v_file, v_page, v_transcript, v_start, v_position)
    on conflict do nothing;
    get diagnostics v_added = row_count;
    v_position := v_position + v_added;
    v_count := v_count + v_added;
  end loop;
  return v_count;
end;
$$;

-- Search: the moments of the transcripts join the results ----------------------------------------

drop function public.search_all(text, uuid, uuid, integer);

create function public.search_all(
  p_query text,
  p_space_id uuid default null,
  p_type_id uuid default null,
  p_limit integer default 20
)
returns table (
  entry_id uuid,
  type_id uuid,
  title text,
  fields jsonb,
  space_ids uuid[],
  -- A piece of the text around the words found, between U+E000 and U+E001; or its beginning.
  excerpt text,
  rank real,
  updated_at timestamptz,
  -- For a page of a file of the entry: the file and the page; null for the entry itself.
  file_id uuid,
  file_name text,
  file_kind text,
  page integer,
  -- For a moment of a transcript of the entry: the transcript and when the moment starts, in
  -- seconds; file_name is then the recording's name, and file_kind 'transcript'.
  transcript_id uuid,
  start_s double precision
)
language sql
stable
security invoker
set search_path = ''
as $$
  with words as (
    select extensions.unaccent(lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'))))
      as typed
  ),
  q as (
    -- Each word typed, as the start of a word ("wonderw" finds "Wonderwall" while typing) or as
    -- a whole word in any form ("événement" finds "événements"). Stop words ("le", "de") are left
    -- out. Every word must match.
    select w.typed, (
      select string_agg('(' || quote_literal(t.raw) || ':* | ' || t.stems || ')', ' & ')::tsquery
      from (
        select part as raw, (
          select string_agg(quote_literal(l.lexeme), ' | ')
          from unnest(to_tsvector('public.french_unaccent', part)) as l
          where position('\' in l.lexeme) = 0
        ) as stems
        from regexp_split_to_table(w.typed, '[^[:alnum:]]+') as part
      ) as t
      where t.raw <> '' and t.stems is not null
    ) as query
    from words as w
  ),
  shown as (
    -- The entries a result may belong to.
    select e.*
    from public.entries as e
    where e.deleted_at is null
      and (p_type_id is null or e.type_id = p_type_id)
      and (p_space_id is null or exists (
        select 1 from public.entry_spaces as s where s.entry_id = e.id and s.space_id = p_space_id))
  ),
  found as (
    select e.*,
      q.query is not null and e.search @@ q.query as by_text,
      strpos(extensions.unaccent(lower(e.title)), q.typed) > 0 as by_title,
      q.query as query
    from q
    cross join shown as e
    where q.typed <> ''
      and (
        (q.query is not null and e.search @@ q.query)
        or strpos(extensions.unaccent(lower(e.title)), q.typed) > 0
      )
  ),
  entry_hits as (
    select f.id as entry_id, f.type_id, f.title, f.fields, f.updated_at,
      case
        when f.by_text and f.content_text <> '' then ts_headline('public.french_unaccent',
          f.content_text, f.query,
          'StartSel=' || chr(57344) || ', StopSel=' || chr(57345)
            || ', MaxWords=22, MinWords=10, MaxFragments=1, FragmentDelimiter=" … "')
        else left(f.content_text, 160)
      end as excerpt,
      (case when f.by_text then ts_rank(f.search, f.query) else 0 end
        + case when f.by_title then 1 else 0 end)::real as score,
      null::uuid as file_id, null::text as file_name, null::text as file_kind, null::integer as page,
      null::uuid as transcript_id, null::double precision as start_s
    from found as f
  ),
  pages as (
    -- The best three pages of each file: a long document does not fill the results alone.
    select p.*, row_number() over (partition by p.file_id order by p.score desc, p.page) as nth
    from (
      select fp.file_id, fp.page, fp."text", fi.name, fi.kind, e.id as entry_id, e.type_id,
        e.title, e.fields, e.updated_at, q.query, ts_rank(fp.search, q.query)::real as score
      from q
      join public.file_pages as fp on q.query is not null and fp.search @@ q.query
      join public.files as fi on fi.id = fp.file_id
      join shown as e on e.id = fi.entry_id
      where q.typed <> ''
    ) as p
  ),
  page_hits as (
    select p.entry_id, p.type_id, p.title, p.fields, p.updated_at,
      ts_headline('public.french_unaccent', p."text", p.query,
        'StartSel=' || chr(57344) || ', StopSel=' || chr(57345)
          || ', MaxWords=22, MinWords=10, MaxFragments=1, FragmentDelimiter=" … "') as excerpt,
      p.score, p.file_id, p.name, p.kind, p.page, null::uuid, null::double precision
    from pages as p
    where p.nth <= 3
  ),
  moments as (
    -- The best three moments of each transcript, like the pages of a file.
    select m.*, row_number() over (partition by m.transcript_id order by m.score desc, m.start_s)
      as nth
    from (
      select ts.transcript_id, ts.start_s, ts."text", tr.name, e.id as entry_id, e.type_id,
        e.title, e.fields, e.updated_at, q.query, ts_rank(ts.search, q.query)::real as score
      from q
      join public.transcript_segments as ts on q.query is not null and ts.search @@ q.query
      join public.transcripts as tr on tr.id = ts.transcript_id
      join shown as e on e.id = tr.entry_id
      where q.typed <> ''
    ) as m
  ),
  moment_hits as (
    select m.entry_id, m.type_id, m.title, m.fields, m.updated_at,
      ts_headline('public.french_unaccent', m."text", m.query,
        'StartSel=' || chr(57344) || ', StopSel=' || chr(57345)
          || ', MaxWords=22, MinWords=10, MaxFragments=1, FragmentDelimiter=" … "') as excerpt,
      m.score, null::uuid, m.name, 'transcript', null::integer, m.transcript_id, m.start_s
    from moments as m
    where m.nth <= 3
  ),
  ranked as (
    select * from entry_hits
    union all
    select * from page_hits
    union all
    select * from moment_hits
    order by score desc, updated_at desc, entry_id, page nulls first, start_s nulls first
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select r.entry_id, r.type_id, r.title, r.fields,
    coalesce((select array_agg(s.space_id order by s.created_at)
      from public.entry_spaces as s where s.entry_id = r.entry_id), '{}'),
    r.excerpt, r.score, r.updated_at, r.file_id, r.file_name, r.file_kind, r.page,
    r.transcript_id, r.start_s
  from ranked as r
  order by r.score desc, r.updated_at desc, r.entry_id, r.page nulls first, r.start_s nulls first;
$$;

revoke execute on function public.search_all(text, uuid, uuid, integer) from public, anon;
grant execute on function public.search_all(text, uuid, uuid, integer) to authenticated;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270102000000_item_resources.sql), with the transcripts after the files.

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
    'file_pages', 'transcripts', 'transcript_segments', 'views', 'captures', 'ai_proposals',
    'ai_usage', 'link_previews'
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
