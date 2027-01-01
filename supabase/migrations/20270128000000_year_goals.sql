-- DamdiPedia v2, step 15: the goals of a year (spec 5 and 6.9).
--
-- What the user would like to do in a year (a skill, a wish, something to learn or to get) is a
-- goal like any other: an entry of the system type 'goal'. What it adds:
-- - the field `year`: a goal may be for a whole year, with no day to meet;
-- - a goal may be in no space (« passer le permis »). Every other entry keeps at least one
--   (20261214000000_entries_in_spaces.sql);
-- - create_goals: one or several goals at once, in the order they are given.

-- The year of a goal -----------------------------------------------------------------------------

update public.entry_types as t
set fields = '[{"key": "year", "label": "Année", "kind": "number", "min": 1900, "max": 2999}]'::jsonb
  || t.fields
where t.system_kind = 'goal'
  and not exists (
    select 1 from jsonb_array_elements(t.fields) as f where f ->> 'key' = 'year');

-- As before (20270105000000_trainings.sql), with the year of a goal.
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
      {"key": "year", "label": "Année", "kind": "number", "min": 1900, "max": 2999},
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

-- A goal may be in no space ------------------------------------------------------------------------

-- Whether the entries of a type belong to at least one space: all but the goals. A type the caller
-- does not see needs one: it is refused like an unknown type.
create function private.needs_a_space(p_type_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select not exists (
    select 1 from public.entry_types as t where t.id = p_type_id and t.system_kind = 'goal');
$$;

revoke execute on function private.needs_a_space(uuid) from public;
grant execute on function private.needs_a_space(uuid) to authenticated, service_role;

-- As before (20270111000000_type_templates.sql), but for the goals.
create or replace function public.create_entry(
  p_type_id uuid,
  p_space_ids uuid[],
  p_title text default '',
  p_fields jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  new_id uuid;
begin
  if coalesce(cardinality(p_space_ids), 0) = 0 and private.needs_a_space(p_type_id) then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;

  -- The type's template, if it has one: its blocks are empty, its text is not worth searching.
  insert into public.entries (type_id, title, fields, content)
  values (
    p_type_id,
    coalesce(p_title, ''),
    coalesce(p_fields, '{}'::jsonb),
    (select t.template from public.entry_types as t where t.id = p_type_id)
  )
  returning id into new_id;

  insert into public.entry_spaces (entry_id, space_id)
  select distinct new_id, space_id from unnest(p_space_ids) as space_id;

  -- A type used in a space is proposed there for the next entries.
  insert into public.type_spaces (type_id, space_id)
  select distinct p_type_id, space_id from unnest(p_space_ids) as space_id
  on conflict (type_id, space_id) do nothing;

  return new_id;
end;
$$;

create or replace function public.set_entry_spaces(p_entry_id uuid, p_space_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_space_ids uuid[] := coalesce(p_space_ids, '{}'::uuid[]);
  v_type_id uuid;
begin
  select e.type_id into v_type_id from public.entries as e where e.id = p_entry_id;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  if cardinality(v_space_ids) = 0 and private.needs_a_space(v_type_id) then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;

  -- Add before removing: the entry never goes through a moment without a space.
  insert into public.entry_spaces (entry_id, space_id)
  select distinct p_entry_id, space_id from unnest(v_space_ids) as space_id
  on conflict (entry_id, space_id) do nothing;

  delete from public.entry_spaces
  where entry_id = p_entry_id and space_id <> all (v_space_ids);
end;
$$;

-- A space that goes leaves its goals, in no space when it was their only one.
create or replace function public.check_entry_keeps_a_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
      select 1 from public.entries as e
      where e.id = old.entry_id and private.needs_a_space(e.type_id))
    and not exists (select 1 from public.entry_spaces where entry_id = old.entry_id) then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;
  return null;
end;
$$;

-- Several goals at once --------------------------------------------------------------------------

-- Open goals, one per title, in their order: for a year or not, in a space or in none. All of them
-- or none. They are made at the same moment: a microsecond apart, they keep their order.
create function public.create_goals(
  p_titles text[],
  p_year integer default null,
  p_space_id uuid default null
)
returns uuid[]
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_type public.entry_types;
  v_ids uuid[];
begin
  if coalesce(cardinality(p_titles), 0) not between 1 and 100
    or exists (select 1 from unnest(p_titles) as t (title) where btrim(coalesce(t.title, '')) = '') then
    raise exception 'From 1 to 100 goals, each with a title' using errcode = '22023';
  end if;
  if p_year is not null and p_year not between 1900 and 2999 then
    raise exception 'Not a year' using errcode = '22023';
  end if;
  select * into v_type from public.entry_types where system_kind = 'goal';
  if not found then
    raise exception 'No type for the goals' using errcode = 'P0002';
  end if;

  with added as (
    insert into public.entries (type_id, title, fields, content, created_at)
    select
      v_type.id,
      btrim(t.title),
      jsonb_strip_nulls(jsonb_build_object('status', 'open', 'year', p_year)),
      v_type.template,
      now() + t.n * interval '1 microsecond'
    from unnest(p_titles) with ordinality as t (title, n)
    returning id, created_at
  )
  select array_agg(a.id order by a.created_at) into v_ids from added as a;

  if p_space_id is not null then
    insert into public.entry_spaces (entry_id, space_id)
    select id, p_space_id from unnest(v_ids) as id;
    insert into public.type_spaces (type_id, space_id) values (v_type.id, p_space_id)
    on conflict (type_id, space_id) do nothing;
  end if;
  return v_ids;
end;
$$;

revoke execute on function public.create_goals(text[], integer, uuid) from public, anon;
grant execute on function public.create_goals(text[], integer, uuid) to authenticated;
