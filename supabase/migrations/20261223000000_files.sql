-- DamdiPedia v2, step 1 lot 5: files of an entry (spec 8.8) and the details of YouTube and GitHub
-- links.
--
-- A file is stored in the private bucket `files`, at `<owner id>/<file id>`, and described by a row
-- of public.files. The row comes first (status 'uploading'), then the upload: a file can never be
-- stored without its row. The text of a PDF or a text file is extracted in the browser, page by
-- page, into public.file_pages, where the search finds it.
--
-- Storage objects cannot be deleted from SQL (storage.protect_delete): when a row of public.files
-- goes, with its entry or alone, its object is put in public.storage_cleanup, and the app deletes
-- it through the Storage API.

-- The bucket -------------------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'files', 'files', false, 52428800,
  array[
    'application/pdf', 'text/plain', 'text/markdown',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Each account reads, adds and deletes in its own folder only. Nothing is replaced in place.
create policy "DamdiPedia files: owner reads" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "DamdiPedia files: owner uploads" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "DamdiPedia files: owner deletes" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Rows of the files ------------------------------------------------------------------------------

alter table public.files
  add constraint files_in_bucket check (bucket = 'files'),
  add constraint files_path check (path = owner_id::text || '/' || id::text),
  add constraint files_name check (length(btrim(name)) between 1 and 255),
  drop constraint files_extract_status_check,
  add constraint files_extract_status_check
    check (extract_status in ('uploading', 'pending', 'done', 'failed', 'skipped'));
alter table public.files alter column extract_status set default 'uploading';

-- Once added, a file only changes name and extraction state: it stays with its entry and object.
revoke update on public.files from authenticated;
grant update (name, extract_status, page_count) on public.files to authenticated;

-- Saves the pages extracted from a file, in parts of a few hundred: the first part (p_start = 1)
-- replaces the pages saved before, the last one (p_last) marks the extraction done.
create function public.save_file_pages(
  p_file_id uuid,
  p_start integer,
  p_pages text[],
  p_last boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved integer;
begin
  if p_start is null or p_start < 1 then
    raise exception 'invalid first page' using errcode = '22023';
  end if;
  -- The owner's rights apply: another account's file is not found.
  perform 1 from public.files where id = p_file_id for update;
  if not found then
    raise exception 'file not found' using errcode = 'P0002';
  end if;

  if p_start = 1 then
    delete from public.file_pages where file_id = p_file_id;
  end if;
  insert into public.file_pages (file_id, page, "text")
  select p_file_id, p_start + n.i - 1, coalesce(n.page_text, '')
  from unnest(coalesce(p_pages, '{}')) with ordinality as n (page_text, i);

  if p_last then
    select count(*) into saved from public.file_pages where file_id = p_file_id;
    update public.files set extract_status = 'done', page_count = saved where id = p_file_id;
  else
    update public.files set extract_status = 'pending' where id = p_file_id;
  end if;
end;
$$;

revoke execute on function public.save_file_pages(uuid, integer, text[], boolean)
  from public, anon;
grant execute on function public.save_file_pages(uuid, integer, text[], boolean) to authenticated;

-- Objects to delete ------------------------------------------------------------------------------

create table public.storage_cleanup (
  id bigint generated always as identity primary key,
  -- No foreign key: the row is written while an account is being deleted too.
  owner_id uuid not null,
  bucket text not null,
  path text not null,
  created_at timestamptz not null default now(),
  unique (bucket, path)
);
alter table public.storage_cleanup enable row level security;
revoke all on public.storage_cleanup from anon, authenticated;
grant all on public.storage_cleanup to service_role;
grant select, delete on public.storage_cleanup to authenticated;
create policy "Owner reads" on public.storage_cleanup for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.storage_cleanup for delete to authenticated
  using (owner_id = (select auth.uid()));

create function private.queue_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.storage_cleanup (owner_id, bucket, path)
  values (old.owner_id, old.bucket, old.path)
  on conflict (bucket, path) do nothing;
  return null;
end;
$$;
revoke execute on function private.queue_storage_cleanup() from public, anon, authenticated;

create trigger queue_storage_cleanup
  after delete on public.files
  for each row execute function private.queue_storage_cleanup();

-- Details of links -------------------------------------------------------------------------------

-- What YouTube and GitHub say about a link (title, channel, description, languages...), read by the
-- app and kept here: GitHub allows 60 calls an hour without an account.
create table public.link_previews (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('youtube', 'github_repo')),
  -- The video's id, or "owner/repo" in lower case.
  ref text not null check (length(ref) between 1 and 200),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  fetched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, kind, ref)
);
create trigger set_updated_at before update on public.link_previews
  for each row execute function public.set_updated_at();

alter table public.link_previews enable row level security;
revoke all on public.link_previews from anon;
grant all on public.link_previews to service_role;
grant select, insert, update, delete on public.link_previews to authenticated;
create policy "Owner reads" on public.link_previews for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.link_previews for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.link_previews for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.link_previews for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Search: the pages of the files join the results ------------------------------------------------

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
  page integer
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
      null::uuid as file_id, null::text as file_name, null::text as file_kind, null::integer as page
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
      p.score, p.file_id, p.name, p.kind, p.page
    from pages as p
    where p.nth <= 3
  ),
  ranked as (
    select * from entry_hits
    union all
    select * from page_hits
    order by score desc, updated_at desc, entry_id, page nulls first
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select r.entry_id, r.type_id, r.title, r.fields,
    coalesce((select array_agg(s.space_id order by s.created_at)
      from public.entry_spaces as s where s.entry_id = r.entry_id), '{}'),
    r.excerpt, r.score, r.updated_at, r.file_id, r.file_name, r.file_kind, r.page
  from ranked as r
  order by r.score desc, r.updated_at desc, r.entry_id, r.page nulls first;
$$;

revoke execute on function public.search_all(text, uuid, uuid, integer) from public, anon;
grant execute on function public.search_all(text, uuid, uuid, integer) to authenticated;
