-- DamdiPedia v2, step 5 lot 1: training (spec 6.6, 8.10, 10.1, annex A7).
--
-- A training is an entry of the system type 'training' (spec 10.2), in the spaces of what it
-- aims at: its fields say its format, how it was made (generator: 'local' without the AI), the
-- knowledge it may use, its status and its score in percent. It mentions what it aims at (skills,
-- entries). What it adds:
-- - training_items: its exercises, in order, with what is expected (never shown before the
--   answer), the things to know they aim at, the answer and how it went;
-- - start_training: the training and its exercises, in one go;
-- - finish_training: the exercises left count as skipped, the score is kept, and a session tells
--   it in the Journal (spec 6.6, point 6: created at once, undone by putting it in the trash);
-- - review_training: the review accepted (spec 6.6, point 6): the session proves the skills, and
--   proves the things to know checked;
-- - import_backup: the new table.

-- The score of a training is a percentage -------------------------------------------------------

update public.entry_types as t
set fields = (
  select jsonb_agg(
    case when f ->> 'key' = 'score'
      then f || '{"unit": "%", "max": 100}'::jsonb
      else f end
    order by n)
  from jsonb_array_elements(t.fields) with ordinality as e (f, n)
)
where t.system_kind = 'training'
  and exists (select 1 from jsonb_array_elements(t.fields) as f where f ->> 'key' = 'score');

create or replace function public.bootstrap_account(account_id uuid, account_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (account_id, nullif(split_part(coalesce(account_email, ''), '@', 1), ''));

  insert into public.user_settings (owner_id) values (account_id);

  insert into public.entry_types (owner_id, name, icon, system_kind, fields) values
    (account_id, 'Séance', 'notebook-pen', 'session', '[
      {"key": "date", "label": "Date", "kind": "date", "required": true},
      {"key": "duration_min", "label": "Durée", "kind": "number", "unit": "min", "min": 0},
      {"key": "difficulties", "label": "Difficultés", "kind": "long_text"}
    ]'::jsonb),
    (account_id, 'Compétence', 'sprout', 'skill', '[
      {"key": "level", "label": "Niveau", "kind": "number", "min": 0, "max": 4, "required": true},
      {"key": "level_suggested", "label": "Niveau suggéré", "kind": "number", "min": 0, "max": 4},
      {"key": "level_set_at", "label": "Niveau choisi le", "kind": "date"}
    ]'::jsonb),
    (account_id, 'Objectif', 'flag', 'goal', '[
      {"key": "target_date", "label": "Date visée", "kind": "date"},
      {"key": "status", "label": "Statut", "kind": "status", "required": true, "options": [
        {"value": "open", "label": "Ouvert"},
        {"value": "reached", "label": "Atteint"},
        {"value": "abandoned", "label": "Abandonné"}
      ]}
    ]'::jsonb),
    (account_id, 'Source', 'file-text', 'source', '[
      {"key": "source_kind", "label": "Genre de source", "kind": "select", "required": true, "options": [
        {"value": "pdf", "label": "PDF"},
        {"value": "pptx", "label": "PPTX"},
        {"value": "txt", "label": "Texte"},
        {"value": "mp4", "label": "Vidéo MP4"},
        {"value": "youtube", "label": "YouTube"},
        {"value": "playlist", "label": "Playlist YouTube"},
        {"value": "github", "label": "Repo GitHub"}
      ]},
      {"key": "url", "label": "Lien", "kind": "url"}
    ]'::jsonb),
    (account_id, 'Entraînement', 'dumbbell', 'training', '[
      {"key": "format", "label": "Format", "kind": "select", "options": [
        {"value": "open", "label": "Question ouverte"},
        {"value": "mcq", "label": "QCM"},
        {"value": "flashcard", "label": "Flashcard"},
        {"value": "translation", "label": "Traduction"},
        {"value": "recognition", "label": "Reconnaissance"},
        {"value": "handwriting", "label": "Écriture manuscrite"},
        {"value": "code", "label": "Code"},
        {"value": "reverse_explanation", "label": "Explication inverse"},
        {"value": "practical", "label": "Défi pratique"}
      ]},
      {"key": "generator", "label": "Générateur", "kind": "select", "options": [
        {"value": "ai", "label": "IA"},
        {"value": "local", "label": "Sans IA"}
      ]},
      {"key": "knowledge", "label": "Connaissance", "kind": "select", "options": [
        {"value": "base", "label": "Ta base"},
        {"value": "base_general", "label": "Connaissance générale"}
      ]},
      {"key": "status", "label": "Statut", "kind": "status", "options": [
        {"value": "in_progress", "label": "En cours"},
        {"value": "done", "label": "Terminé"}
      ]},
      {"key": "score", "label": "Score", "kind": "number", "unit": "%", "min": 0, "max": 100}
    ]'::jsonb);
end;
$$;

-- Exercises ----------------------------------------------------------------------------------------

create table public.training_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  training_id uuid not null,
  position integer not null,
  kind text not null check (kind in (
    'open', 'mcq', 'flashcard', 'translation', 'recognition', 'handwriting', 'code',
    'reverse_explanation', 'practical')),
  -- What is shown ({ text } for a reading), and what is expected ({ answers }).
  prompt jsonb not null check (jsonb_typeof(prompt) = 'object' and length(prompt::text) <= 20000),
  expected jsonb not null default '{}'::jsonb
    check (jsonb_typeof(expected) = 'object' and length(expected::text) <= 20000),
  rubric text check (rubric is null or char_length(rubric) <= 4000),
  -- The things to know aimed at (ids of skill_items), and the notions of the base cited.
  targets jsonb not null default '[]'::jsonb check (jsonb_typeof(targets) = 'array'),
  citations jsonb not null default '[]'::jsonb check (jsonb_typeof(citations) = 'array'),
  answer jsonb check (answer is null or length(answer::text) <= 20000),
  answer_file_id uuid,
  result text check (result in ('correct', 'partial', 'wrong', 'skipped')),
  self_assessed boolean not null default false,
  feedback text check (feedback is null or char_length(feedback) <= 4000),
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (training_id, position),
  foreign key (training_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  foreign key (answer_file_id, owner_id) references public.files (id, owner_id)
    on delete set null (answer_file_id)
);
create index training_items_file_idx on public.training_items (answer_file_id)
  where answer_file_id is not null;

create trigger set_updated_at before update on public.training_items
  for each row execute function public.set_updated_at();

-- Only a training has exercises; once it is finished, they stay as they were.
create function private.check_training_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.training_id is distinct from old.training_id then
    if not exists (
      select 1 from public.entries as e
      join public.entry_types as t on t.id = e.type_id
      where e.id = new.training_id and t.system_kind = 'training'
    ) then
      raise exception 'Exercises belong to a training' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from public.entries as e
    where e.id = old.training_id and e.fields ->> 'status' = 'done'
  ) then
    raise exception 'This training is finished' using errcode = '23514', hint = 'training_done';
  end if;
  if new.result is not null and (tg_op = 'INSERT' or old.result is null) then
    new.answered_at := coalesce(new.answered_at, now());
  elsif new.result is null then
    new.answered_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.check_training_item() from public;
grant execute on function private.check_training_item() to authenticated, service_role;

create trigger check_training_item before insert or update on public.training_items
  for each row execute function private.check_training_item();

alter table public.training_items enable row level security;
revoke all on public.training_items from anon;
grant all on public.training_items to service_role;
grant select, insert, update, delete on public.training_items to authenticated;
create policy "Owner reads" on public.training_items for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.training_items for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.training_items for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.training_items for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Starting ----------------------------------------------------------------------------------------

-- A training in a space, aiming at p_target_ids, with its exercises in order. Its fields keep the
-- format, the generator and the knowledge given; it starts in progress.
create function public.start_training(
  p_space_id uuid,
  p_title text,
  p_fields jsonb,
  p_target_ids uuid[],
  p_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type_id uuid;
  v_id uuid;
  v_count integer;
begin
  if p_space_id is null then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;
  if coalesce(btrim(p_title), '') = '' or char_length(p_title) > 300 then
    raise exception 'A training needs a title' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_fields, '{}'::jsonb)) <> 'object' then
    raise exception 'The fields are an object' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'The exercises are a list' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count = 0 or v_count > 50 then
    raise exception 'A training holds 1 to 50 exercises' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) as i where jsonb_typeof(i) <> 'object') then
    raise exception 'An exercise is an object' using errcode = '22023';
  end if;

  -- RLS shows the caller's own training type only.
  select id into v_type_id from public.entry_types where system_kind = 'training';
  if v_type_id is null then
    raise exception 'Training type not found' using errcode = 'P0002';
  end if;

  insert into public.entries (type_id, title, fields)
  values (
    v_type_id,
    btrim(p_title),
    coalesce((
      select jsonb_object_agg(f.key, f.value)
      from jsonb_each(coalesce(p_fields, '{}'::jsonb)) as f
      where f.key in ('format', 'generator', 'knowledge') and jsonb_typeof(f.value) = 'string'
    ), '{}'::jsonb) || '{"status": "in_progress"}'::jsonb
  )
  returning id into v_id;

  insert into public.entry_spaces (entry_id, space_id) values (v_id, p_space_id);

  insert into public.relations (from_id, to_id, kind)
  select distinct v_id, t, 'mentions'
  from unnest(coalesce(p_target_ids, '{}'::uuid[])) as t
  where t is not null and t <> v_id;

  insert into public.training_items (training_id, position, kind, prompt, expected, rubric, targets)
  select
    v_id,
    n::integer,
    i ->> 'kind',
    i -> 'prompt',
    coalesce(i -> 'expected', '{}'::jsonb),
    nullif(btrim(i ->> 'rubric'), ''),
    case when jsonb_typeof(i -> 'targets') = 'array' then i -> 'targets' else '[]'::jsonb end
  from jsonb_array_elements(p_items) with ordinality as e (i, n);

  return v_id;
end;
$$;

revoke execute on function public.start_training(uuid, text, jsonb, uuid[], jsonb) from public, anon;
grant execute on function public.start_training(uuid, text, jsonb, uuid[], jsonb) to authenticated;

-- Finishing ---------------------------------------------------------------------------------------

-- How a training went: its exercises, the points (1 when right, ½ when partly) and the sentence
-- that tells it, « 8 sur 10 justes ».
create function private.training_tally(p_training_id uuid, out total integer, out points numeric,
  out summary text)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*)::integer,
    coalesce(sum(case i.result when 'correct' then 1 when 'partial' then 0.5 else 0 end), 0),
    format('%s sur %s %s',
      replace(trim_scale(coalesce(sum(
        case i.result when 'correct' then 1 when 'partial' then 0.5 else 0 end), 0))::text, '.', ','),
      count(*),
      case when coalesce(sum(case i.result when 'correct' then 1 when 'partial' then 0.5 else 0 end), 0) >= 2
        then 'justes' else 'juste' end)
  from public.training_items as i
  where i.training_id = p_training_id;
$$;

revoke execute on function private.training_tally(uuid) from public;
grant execute on function private.training_tally(uuid) to authenticated, service_role;

-- The exercises not answered count as skipped; the score is kept; a session of the day tells the
-- training in the Journal, in its spaces, and mentions it. Returns the session's id.
create function public.finish_training(p_training_id uuid, p_date date, p_duration_min integer)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_title text;
  v_fields jsonb;
  v_session_type uuid;
  v_session_id uuid;
  v_tally record;
  v_score integer;
  v_fields_out jsonb;
begin
  select e.title, e.fields into v_title, v_fields
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = p_training_id and t.system_kind = 'training' and e.deleted_at is null
  for update of e;
  if not found then
    raise exception 'Training not found' using errcode = 'P0002';
  end if;
  if v_fields ->> 'status' = 'done' then
    raise exception 'This training is finished' using errcode = '23514', hint = 'training_done';
  end if;
  if p_duration_min is not null and p_duration_min not between 0 and 1440 then
    raise exception 'A duration goes from 0 to 1440 minutes' using errcode = '22023';
  end if;

  update public.training_items set result = 'skipped'
  where training_id = p_training_id and result is null;

  select * into v_tally from private.training_tally(p_training_id);
  v_score := round(100 * v_tally.points / greatest(v_tally.total, 1))::integer;

  select id into v_session_type from public.entry_types where system_kind = 'session';
  if v_session_type is null then
    raise exception 'Session type not found' using errcode = 'P0002';
  end if;

  v_fields_out := jsonb_build_object('date', to_char(coalesce(p_date, current_date), 'YYYY-MM-DD'));
  if p_duration_min is not null then
    v_fields_out := v_fields_out || jsonb_build_object('duration_min', p_duration_min);
  end if;

  insert into public.entries (type_id, title, fields, content, content_text)
  values (
    v_session_type,
    '',
    v_fields_out,
    jsonb_build_object('type', 'doc', 'content', jsonb_build_array(
      jsonb_build_object('type', 'paragraph', 'content', jsonb_build_array(
        jsonb_build_object('type', 'text', 'text', 'Entraînement '),
        jsonb_build_object('type', 'mention', 'attrs',
          jsonb_build_object('id', p_training_id, 'label', v_title)),
        jsonb_build_object('type', 'text', 'text', ' : ' || v_tally.summary || '.'))))),
    'Entraînement ' || v_title || ' : ' || v_tally.summary || '.'
  )
  returning id into v_session_id;

  insert into public.entry_spaces (entry_id, space_id)
  select v_session_id, s.space_id from public.entry_spaces as s where s.entry_id = p_training_id;

  update public.entries
  set fields = fields || jsonb_build_object(
    'status', 'done', 'score', v_score, 'session_id', v_session_id)
  where id = p_training_id;

  return v_session_id;
end;
$$;

revoke execute on function public.finish_training(uuid, date, integer) from public, anon;
grant execute on function public.finish_training(uuid, date, integer) to authenticated;

-- The review ---------------------------------------------------------------------------------------

-- What the person kept of the review (spec 6.6, point 6): the session proves each skill given,
-- with the score as its note, and proves each thing to know given, now checked. Once only. When
-- the session went to the trash, the training proves them itself.
create function public.review_training(p_training_id uuid, p_skill_ids uuid[], p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fields jsonb;
  v_proof uuid;
  v_note text;
begin
  select e.fields into v_fields
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = p_training_id and t.system_kind = 'training' and e.deleted_at is null
  for update of e;
  if not found then
    raise exception 'Training not found' using errcode = 'P0002';
  end if;
  if v_fields ->> 'status' is distinct from 'done' then
    raise exception 'The training is not finished' using errcode = '22023';
  end if;
  if (v_fields ->> 'reviewed') = 'true' then
    raise exception 'This review is already kept' using errcode = '23514', hint = 'training_done';
  end if;

  select e.id into v_proof
  from public.entries as e
  where e.id = case when (v_fields ->> 'session_id') ~* '^[0-9a-f-]{36}$'
      then (v_fields ->> 'session_id')::uuid end
    and e.deleted_at is null;
  v_proof := coalesce(v_proof, p_training_id);
  v_note := 'Entraînement : ' || (select summary from private.training_tally(p_training_id)) || '.';

  insert into public.relations (from_id, to_id, kind, note)
  select distinct v_proof, e.id, 'evidence_for', v_note
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = any(coalesce(p_skill_ids, '{}'::uuid[])) and t.system_kind = 'skill'
    and e.deleted_at is null
  on conflict (from_id, to_id, kind) do update set note = excluded.note;

  update public.skill_items
  set done = true, evidence_entry_id = v_proof
  where id = any(coalesce(p_item_ids, '{}'::uuid[])) and not done;

  update public.entries
  set fields = fields || '{"reviewed": true}'::jsonb
  where id = p_training_id;
end;
$$;

revoke execute on function public.review_training(uuid, uuid[], uuid[]) from public, anon;
grant execute on function public.review_training(uuid, uuid[], uuid[]) to authenticated;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270103000000_transcripts.sql), with the exercises after the files.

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
    'file_pages', 'transcripts', 'transcript_segments', 'training_items', 'views', 'captures',
    'ai_proposals', 'ai_usage', 'link_previews'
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

