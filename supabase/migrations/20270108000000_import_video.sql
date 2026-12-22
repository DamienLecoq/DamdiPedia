-- Import of one YouTube video (lot added to step 4, asked on 2026-12-22): a « Leçon vidéo » of the
-- space, like the lessons of a playlist, but without a playlist (no Source, no order).
-- - private.video_lesson_type: the type of the lessons, proposed in the space with its gallery,
--   made the first time (as import_playlist does).
-- - import_video: the lesson, or the one already there for this video (then put in the space too).

create function private.video_lesson_type(p_space_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type uuid;
begin
  select t.id into v_type
  from public.entry_types as t
  where t.system_kind is null and t.name = 'Leçon vidéo'
  order by t.created_at
  limit 1;
  if v_type is null then
    insert into public.entry_types (name, icon, fields)
    values ('Leçon vidéo', 'tv', '[
      {"key": "video", "label": "Vidéo", "kind": "youtube"},
      {"key": "ordre", "label": "Ordre", "kind": "number", "min": 1},
      {"key": "vue", "label": "Vue", "kind": "checkbox"}
    ]'::jsonb)
    returning id into v_type;
  end if;
  insert into public.type_spaces (type_id, space_id) values (v_type, p_space_id)
  on conflict (type_id, space_id) do nothing;
  if not exists (
    select 1 from public.views where space_id = p_space_id and type_id = v_type
  ) then
    insert into public.views (space_id, type_id, name, layout, config, position)
    values (p_space_id, v_type, 'Leçons vidéo', 'gallery',
      '{"sort": {"key": "ordre", "dir": "asc"}, "filters": [], "group_by": null, "hidden": [],
        "cover": "video"}'::jsonb,
      coalesce((select max(position) + 1 from public.views where space_id = p_space_id), 0));
  end if;
  return v_type;
end;
$$;

revoke execute on function private.video_lesson_type(uuid) from public;
grant execute on function private.video_lesson_type(uuid) to authenticated, service_role;

-- p_video: {video_id, title, content?, content_text?}. The answer: {entry_id, type_id, added}.
create function public.import_video(p_space_id uuid, p_video jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type uuid;
  v_url text;
  v_lesson_id uuid;
begin
  if not exists (select 1 from public.spaces where id = p_space_id) then
    raise exception 'Space not found' using errcode = 'P0002';
  end if;
  if coalesce(p_video ->> 'video_id', '') !~ '^[A-Za-z0-9_-]{11}$' then
    raise exception 'Invalid video' using errcode = '22023';
  end if;
  v_type := private.video_lesson_type(p_space_id);
  v_url := 'https://www.youtube.com/watch?v=' || (p_video ->> 'video_id');

  select e.id into v_lesson_id
  from public.entries as e
  where e.type_id = v_type and e.deleted_at is null and e.fields ->> 'video' = v_url
  order by e.created_at
  limit 1;
  if v_lesson_id is not null then
    insert into public.entry_spaces (entry_id, space_id) values (v_lesson_id, p_space_id)
    on conflict do nothing;
    return jsonb_build_object('entry_id', v_lesson_id, 'type_id', v_type, 'added', false);
  end if;

  v_lesson_id := public.create_entry(
    v_type, array[p_space_id],
    left(coalesce(nullif(btrim(p_video ->> 'title'), ''), p_video ->> 'video_id'), 200),
    jsonb_build_object('video', v_url, 'vue', false));
  if jsonb_typeof(p_video -> 'content') = 'object' then
    update public.entries
    set content = p_video -> 'content', content_text = coalesce(p_video ->> 'content_text', '')
    where id = v_lesson_id;
  end if;
  return jsonb_build_object('entry_id', v_lesson_id, 'type_id', v_type, 'added', true);
end;
$$;

revoke execute on function public.import_video(uuid, jsonb) from public, anon;
grant execute on function public.import_video(uuid, jsonb) to authenticated;
