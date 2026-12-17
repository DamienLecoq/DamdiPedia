-- DamdiPedia v2, step 4 lot 3: sources (spec 8.8).
-- - PowerPoint files join the files of an entry: their text is read in the browser, one page per
--   slide.
-- - A YouTube playlist is imported as a Source (source_kind 'playlist') and one « Leçon vidéo »
--   entry per video, part of it, in order, seen or not. The next step proposes the next lesson.

-- PowerPoint files ---------------------------------------------------------------------------------

update storage.buckets
set allowed_mime_types = array[
  'application/pdf', 'text/plain', 'text/markdown',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'
]
where id = 'files';

-- Playlists ----------------------------------------------------------------------------------------

-- p_playlist: { id, title, videos: [{ video_id, title, position }] }, as the Worker read it. The
-- playlist's Source is found again by its address; the type « Leçon vidéo » by its name (created
-- the first time, with a gallery of the lessons in the space). Videos already imported (same
-- address, in an entry of that type outside the trash) are kept as they are, their order updated.
create function public.import_playlist(p_space_id uuid, p_playlist jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_url text;
  v_source_type uuid;
  v_source_id uuid;
  v_lesson_type uuid;
  v_video jsonb;
  v_video_url text;
  v_lesson_id uuid;
  v_added integer := 0;
  v_kept integer := 0;
begin
  if not exists (select 1 from public.spaces where id = p_space_id) then
    raise exception 'Space not found' using errcode = 'P0002';
  end if;
  if coalesce(p_playlist ->> 'id', '') !~ '^[A-Za-z0-9_-]{10,64}$'
    or jsonb_typeof(p_playlist -> 'videos') <> 'array' then
    raise exception 'Invalid playlist' using errcode = '22023';
  end if;
  v_url := 'https://www.youtube.com/playlist?list=' || (p_playlist ->> 'id');

  -- The playlist, as a Source.
  select id into v_source_type from public.entry_types where system_kind = 'source';
  select e.id into v_source_id
  from public.entries as e
  where e.type_id = v_source_type and e.deleted_at is null and e.fields ->> 'url' = v_url
  order by e.created_at
  limit 1;
  if v_source_id is null then
    v_source_id := public.create_entry(
      v_source_type, array[p_space_id],
      left(coalesce(nullif(btrim(p_playlist ->> 'title'), ''), 'Playlist YouTube'), 200),
      jsonb_build_object('source_kind', 'playlist', 'url', v_url));
  elsif not exists (
    select 1 from public.entry_spaces where entry_id = v_source_id and space_id = p_space_id
  ) then
    insert into public.entry_spaces (entry_id, space_id) values (v_source_id, p_space_id);
  end if;

  -- The type of the lessons.
  select t.id into v_lesson_type
  from public.entry_types as t
  where t.system_kind is null and t.name = 'Leçon vidéo'
  order by t.created_at
  limit 1;
  if v_lesson_type is null then
    insert into public.entry_types (name, icon, fields)
    values ('Leçon vidéo', 'tv', '[
      {"key": "video", "label": "Vidéo", "kind": "youtube"},
      {"key": "ordre", "label": "Ordre", "kind": "number", "min": 1},
      {"key": "vue", "label": "Vue", "kind": "checkbox"}
    ]'::jsonb)
    returning id into v_lesson_type;
  end if;
  insert into public.type_spaces (type_id, space_id) values (v_lesson_type, p_space_id)
  on conflict (type_id, space_id) do nothing;
  if not exists (
    select 1 from public.views where space_id = p_space_id and type_id = v_lesson_type
  ) then
    insert into public.views (space_id, type_id, name, layout, config, position)
    values (p_space_id, v_lesson_type, 'Leçons vidéo', 'gallery',
      '{"sort": {"key": "ordre", "dir": "asc"}, "filters": [], "group_by": null, "hidden": [],
        "cover": "video"}'::jsonb,
      coalesce((select max(position) + 1 from public.views where space_id = p_space_id), 0));
  end if;

  -- The lessons.
  for v_video in select * from jsonb_array_elements(p_playlist -> 'videos') loop
    if coalesce(v_video ->> 'video_id', '') !~ '^[A-Za-z0-9_-]{11}$' then
      continue;
    end if;
    v_video_url := 'https://www.youtube.com/watch?v=' || (v_video ->> 'video_id');
    select e.id into v_lesson_id
    from public.entries as e
    where e.type_id = v_lesson_type and e.deleted_at is null and e.fields ->> 'video' = v_video_url
    order by e.created_at
    limit 1;
    if v_lesson_id is null then
      v_lesson_id := public.create_entry(
        v_lesson_type, array[p_space_id],
        left(coalesce(nullif(btrim(v_video ->> 'title'), ''), v_video ->> 'video_id'), 200),
        jsonb_build_object(
          'video', v_video_url,
          'ordre', (v_video ->> 'position')::integer,
          'vue', false));
      v_added := v_added + 1;
    else
      update public.entries
      set fields = fields || jsonb_build_object('ordre', (v_video ->> 'position')::integer)
      where id = v_lesson_id
        and fields -> 'ordre' is distinct from to_jsonb((v_video ->> 'position')::integer);
      v_kept := v_kept + 1;
    end if;
    insert into public.relations (from_id, to_id, kind)
    values (v_lesson_id, v_source_id, 'part_of')
    on conflict (from_id, to_id, kind) do nothing;
  end loop;

  return jsonb_build_object(
    'source_id', v_source_id, 'type_id', v_lesson_type, 'added', v_added, 'kept', v_kept);
end;
$$;

-- The next lesson of each playlist: the first not seen, in the order of the playlist. Playlists in
-- the trash, and those whose lessons are all seen, give nothing.
create function public.next_lessons()
returns table (
  playlist_id uuid,
  playlist_title text,
  space_ids uuid[],
  lesson_id uuid,
  lesson_title text,
  lesson_fields jsonb,
  remaining integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with lessons as (
    select
      s.id as playlist_id, s.title as playlist_title, l.id, l.title, l.fields,
      row_number() over (
        partition by s.id
        order by
          case when l.fields ->> 'ordre' ~ '^\d+(\.\d+)?$' then (l.fields ->> 'ordre')::numeric end
            nulls last,
          l.created_at, l.id
      ) as rank,
      count(*) over (partition by s.id) as remaining
    from public.entries as s
    join public.entry_types as st on st.id = s.type_id and st.system_kind = 'source'
    join public.relations as r on r.to_id = s.id and r.kind = 'part_of'
    join public.entries as l on l.id = r.from_id and l.deleted_at is null
    where s.deleted_at is null
      and s.fields ->> 'source_kind' = 'playlist'
      and coalesce(l.fields ->> 'vue', 'false') <> 'true'
  )
  select
    x.playlist_id, x.playlist_title,
    coalesce(
      (select array_agg(es.space_id order by es.created_at, es.space_id)
       from public.entry_spaces as es where es.entry_id = x.playlist_id),
      '{}'::uuid[]),
    x.id, x.title, x.fields, x.remaining::integer
  from lessons as x
  where x.rank = 1
  order by x.playlist_title, x.playlist_id;
$$;

revoke execute on function public.import_playlist(uuid, jsonb) from public, anon;
revoke execute on function public.next_lessons() from public, anon;
grant execute on function public.import_playlist(uuid, jsonb) to authenticated;
grant execute on function public.next_lessons() to authenticated;
