-- DamdiPedia v2, step 1 lot 4: full-text search (spec 10.5) for the search screen and the Ctrl+K
-- palette. search_entries (step 2) stays for the AI: it matches whole words only. search_all
-- also matches words being typed (prefixes), titles by any part, and returns a highlighted
-- excerpt. Sessions are found too: they hold what was done. Files and transcripts will join the
-- results when they exist (step 1 lot 5).

-- Excerpt markers: characters of the Unicode private use area, never typed, that the app turns
-- into highlights.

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
  updated_at timestamptz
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
  found as (
    select e.*,
      q.query is not null and e.search @@ q.query as by_text,
      strpos(extensions.unaccent(lower(e.title)), q.typed) > 0 as by_title,
      q.query as query
    from q
    cross join public.entries as e
    where q.typed <> ''
      and e.deleted_at is null
      and (p_type_id is null or e.type_id = p_type_id)
      and (p_space_id is null or exists (
        select 1 from public.entry_spaces as s where s.entry_id = e.id and s.space_id = p_space_id))
      and (
        (q.query is not null and e.search @@ q.query)
        or strpos(extensions.unaccent(lower(e.title)), q.typed) > 0
      )
  ),
  ranked as (
    select f.*,
      (case when f.by_text then ts_rank(f.search, f.query) else 0 end
        + case when f.by_title then 1 else 0 end)::real as score
    from found as f
    order by score desc, f.updated_at desc, f.id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  )
  select r.id, r.type_id, r.title, r.fields,
    coalesce((select array_agg(s.space_id order by s.created_at)
      from public.entry_spaces as s where s.entry_id = r.id), '{}'),
    case
      when r.by_text and r.content_text <> '' then ts_headline('public.french_unaccent',
        r.content_text, r.query,
        'StartSel=' || chr(57344) || ', StopSel=' || chr(57345)
          || ', MaxWords=22, MinWords=10, MaxFragments=1, FragmentDelimiter=" … "')
      else left(r.content_text, 160)
    end,
    r.score, r.updated_at
  from ranked as r
  order by r.score desc, r.updated_at desc, r.id;
$$;

revoke execute on function public.search_all(text, uuid, uuid, integer) from public, anon;
grant execute on function public.search_all(text, uuid, uuid, integer) to authenticated;
