-- DamdiPedia v2, lot added to step 4: transcripts of YouTube videos. The AI watches a public video
-- from its link, ten minutes at a time; its segments are saved like those of a recording
-- (save_transcript_part), timed from the start of the video.
-- - transcripts.source_kind: 'youtube' joins 'mp4' and 'audio';
-- - transcripts.source_ref: the video's id, for a YouTube video only; once per entry.
-- - import_playlist: says which lesson each video went to, to transcribe those chosen.
-- import_backup reads the columns of each table: it takes the new one as it is.

alter table public.transcripts
  drop constraint transcripts_source_kind_check,
  add constraint transcripts_source_kind_check
    check (source_kind in ('mp4', 'audio', 'youtube')),
  add column source_ref text,
  add constraint transcripts_source_ref_check check (
    (source_kind = 'youtube') = (source_ref is not null)
    and (source_ref is null or source_ref ~ '^[A-Za-z0-9_-]{11}$')
  );

-- A video is transcribed once on a fiche: transcribing it again goes on with the same transcript.
create unique index transcripts_entry_video_idx
  on public.transcripts (entry_id, source_ref)
  where source_ref is not null;

-- The import of a playlist ------------------------------------------------------------------------
-- As before (20270101000000_source_paths.sql), and the answer lists each video with its lesson
-- (lessons: [{video_id, entry_id}]), in the playlist's order.
create or replace function public.import_playlist(p_space_id uuid, p_playlist jsonb)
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
  v_lessons jsonb := '[]'::jsonb;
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
      if jsonb_typeof(v_video -> 'content') = 'object' then
        update public.entries
        set content = v_video -> 'content', content_text = coalesce(v_video ->> 'content_text', '')
        where id = v_lesson_id;
      end if;
      v_added := v_added + 1;
    else
      update public.entries
      set fields = fields || jsonb_build_object('ordre', (v_video ->> 'position')::integer)
      where id = v_lesson_id
        and fields -> 'ordre' is distinct from to_jsonb((v_video ->> 'position')::integer);
      -- Lessons imported before the descriptions were read get theirs, if they have no notes.
      update public.entries
      set content = v_video -> 'content', content_text = coalesce(v_video ->> 'content_text', '')
      where id = v_lesson_id and content is null and content_text = ''
        and jsonb_typeof(v_video -> 'content') = 'object';
      v_kept := v_kept + 1;
    end if;
    insert into public.relations (from_id, to_id, kind)
    values (v_lesson_id, v_source_id, 'part_of')
    on conflict (from_id, to_id, kind) do nothing;
    v_lessons := v_lessons
      || jsonb_build_array(jsonb_build_object('video_id', v_video ->> 'video_id', 'entry_id', v_lesson_id));
  end loop;

  return jsonb_build_object(
    'source_id', v_source_id, 'type_id', v_lesson_type, 'added', v_added, 'kept', v_kept,
    'lessons', v_lessons);
end;
$$;
