-- DamdiPedia v2, step 1 lot 3: table and gallery views of a space's entries, and the "link to an
-- entry" field (spec 10.3, entry_ref). The views table exists since step 0; the views themselves
-- (filter, sort, group) are computed by the app. This adds what the field needs: finding the
-- entries of one type, and a "mentions" link that follows the entry a field points to.

-- Views keep their settings in an object -----------------------------------------------------------

alter table public.views
  add constraint views_config_object check (jsonb_typeof(config) = 'object');

-- Finding an entry of a given type ----------------------------------------------------------------
-- As before (step 1 lot 2), with one more filter: a field linking to a "Chapitre" only offers
-- chapters. Without a type, any entry outside the system types.

drop function public.find_entries(text, integer, uuid);

create function public.find_entries(
  p_query text default '',
  p_limit integer default 8,
  p_exclude uuid default null,
  p_type_id uuid default null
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
    and (p_type_id is null or e.type_id = p_type_id)
    and (q.words = '' or strpos(extensions.unaccent(lower(e.title)), q.words) > 0)
  order by
    q.words <> '' and strpos(extensions.unaccent(lower(e.title)), q.words) = 1 desc,
    e.updated_at desc,
    e.id
  limit least(greatest(coalesce(p_limit, 8), 1), 20);
$$;

revoke execute on function public.find_entries(text, integer, uuid, uuid) from public, anon;
grant execute on function public.find_entries(text, integer, uuid, uuid) to authenticated;

-- Links that follow the content and the fields ----------------------------------------------------
-- An entry points to another through an @ mention of its content (step 1 lot 2) or through a field
-- of kind entry_ref: either way, a "mentions" link. Both are synced together, so that a mention
-- removed from the text keeps the link while a field still points to the same entry, and the other
-- way round. As before, links made otherwise (a session the Librarian linked to a song) stay.

-- The entries the entry_ref fields of an entry point to, as its type defines them now.
create function private.referenced_ids(p_type_id uuid, p_fields jsonb)
returns uuid[]
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(array_agg(distinct (p_fields ->> (f ->> 'key'))::uuid), '{}')
  from public.entry_types as t
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(t.fields) = 'array' then t.fields else '[]'::jsonb end
  ) as f
  where t.id = p_type_id
    and jsonb_typeof(p_fields) = 'object'
    and f ->> 'kind' = 'entry_ref'
    and jsonb_typeof(p_fields -> (f ->> 'key')) = 'string'
    and (p_fields ->> (f ->> 'key'))
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
$$;

drop trigger sync_content_mentions on public.entries;
drop function private.sync_content_mentions();

create function private.sync_mentions()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_before uuid[] := case when tg_op = 'UPDATE'
    then private.mentioned_ids(old.content) || private.referenced_ids(old.type_id, old.fields)
    else '{}' end;
  v_after uuid[] :=
    private.mentioned_ids(new.content) || private.referenced_ids(new.type_id, new.fields);
begin
  if v_before @> v_after and v_after @> v_before then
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

revoke execute on function private.referenced_ids(uuid, jsonb) from public;
revoke execute on function private.sync_mentions() from public;
grant execute on function private.referenced_ids(uuid, jsonb) to authenticated, service_role;
grant execute on function private.sync_mentions() to authenticated, service_role;

create trigger sync_mentions
  after insert or update of content, fields on public.entries
  for each row execute function private.sync_mentions();
