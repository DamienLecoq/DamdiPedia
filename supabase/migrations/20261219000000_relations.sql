-- DamdiPedia v2, step 1 lot 2: relations between entries, their incoming side, and @ mentions in
-- the content (spec 5, 7 and 10.4). The relations table and entry_links exist since step 2; this
-- adds what the screens need to make links by hand: finding an entry by its title, linking two
-- entries (no loops for "part of" and "prerequisite of"), and the "mentions" links that follow the
-- @ mentions written in an entry's content.

-- Finding an entry by its title -------------------------------------------------------------------
-- For the link picker and the @ menu: a few entries whose title contains the words typed, accents
-- and case aside, those that start with them first, then the most recently changed. With nothing
-- typed, the most recently changed. Entries in the trash and those of the system types (sessions,
-- skills...) are left out.

create function public.find_entries(
  p_query text default '',
  p_limit integer default 8,
  p_exclude uuid default null
)
returns table (id uuid, type_id uuid, title text, updated_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select extensions.unaccent(lower(btrim(regexp_replace(coalesce(p_query, ''), '\s+', ' ', 'g'))))
      as words
  )
  select e.id, e.type_id, e.title, e.updated_at
  from q
  cross join public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.deleted_at is null
    and t.system_kind is null
    and e.id is distinct from p_exclude
    and (q.words = '' or strpos(extensions.unaccent(lower(e.title)), q.words) > 0)
  order by
    q.words <> '' and strpos(extensions.unaccent(lower(e.title)), q.words) = 1 desc,
    e.updated_at desc,
    e.id
  limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;

revoke execute on function public.find_entries(text, integer, uuid) from public, anon;
grant execute on function public.find_entries(text, integer, uuid) to authenticated;

-- Linking two entries -----------------------------------------------------------------------------
-- The three kinds a person chooses (spec 5): part_of, prerequisite_of, related_to. Linking twice
-- returns the existing link; "related to" goes both ways, so B related to A is A related to B. A
-- link that would close a loop (A part of B, B part of A) is refused: the skill tree of step 3
-- reads these links as a hierarchy.

create function public.link_entries(p_from uuid, p_to uuid, p_kind text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_kind is null or p_kind not in ('part_of', 'prerequisite_of', 'related_to') then
    raise exception 'Unsupported kind' using errcode = '22023';
  end if;
  if p_from = p_to then
    raise exception 'An entry is not linked to itself' using errcode = '23514', hint = 'link_loop';
  end if;
  if (
    select count(*) from public.entries as e
    where e.id in (p_from, p_to) and e.deleted_at is null
  ) <> 2 then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;

  select r.id into v_id
  from public.relations as r
  where r.kind = p_kind
    and (
      (r.from_id = p_from and r.to_id = p_to)
      or (p_kind = 'related_to' and r.from_id = p_to and r.to_id = p_from)
    )
  limit 1;
  if v_id is not null then
    return v_id;
  end if;

  if p_kind <> 'related_to' and exists (
    with recursive reach (id) as (
      select p_to
      union
      select r.to_id
      from public.relations as r
      join reach on r.from_id = reach.id
      where r.kind = p_kind
    )
    select 1 from reach where reach.id = p_from
  ) then
    raise exception 'This link would make a loop' using errcode = '23514', hint = 'link_loop';
  end if;

  insert into public.relations (from_id, to_id, kind)
  values (p_from, p_to, p_kind)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.link_entries(uuid, uuid, text) from public, anon;
grant execute on function public.link_entries(uuid, uuid, text) to authenticated;

-- @ mentions --------------------------------------------------------------------------------------
-- A mention in the content (a Tiptap node { type: "mention", attrs: { id, label } }) links the
-- entry to the one it names ("mentions"), whoever writes the content: the app, the AI, a restored
-- version. Only what changes is touched: a mention removed from the text removes its link, a new
-- one adds it. Links made otherwise (a session the Librarian linked to a song) stay as they are.

create function private.mentioned_ids(p_content jsonb)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct (v #>> '{}')::uuid), '{}')
  from jsonb_path_query(
    coalesce(p_content, 'null'::jsonb),
    'strict $.** ? (@.type == "mention").attrs.id',
    '{}'::jsonb,
    true
  ) as v
  where jsonb_typeof(v) = 'string'
    and (v #>> '{}') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

create function private.sync_content_mentions()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_before uuid[] := case when tg_op = 'UPDATE' then private.mentioned_ids(old.content) else '{}' end;
  v_after uuid[] := private.mentioned_ids(new.content);
begin
  if v_before = v_after then
    return null;
  end if;

  delete from public.relations as r
  where r.from_id = new.id
    and r.kind = 'mentions'
    and r.to_id = any (v_before)
    and not r.to_id = any (v_after);

  insert into public.relations (owner_id, from_id, to_id, kind)
  select new.owner_id, new.id, e.id, 'mentions'
  from public.entries as e
  where e.id = any (v_after)
    and e.owner_id = new.owner_id
    and e.id <> new.id
  on conflict (from_id, to_id, kind) do nothing;
  return null;
end;
$$;

revoke execute on function private.mentioned_ids(jsonb) from public;
revoke execute on function private.sync_content_mentions() from public;
grant execute on function private.mentioned_ids(jsonb) to authenticated, service_role;
grant execute on function private.sync_content_mentions() to authenticated, service_role;

create trigger sync_content_mentions
  after insert or update of content on public.entries
  for each row execute function private.sync_content_mentions();
