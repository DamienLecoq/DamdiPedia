-- DamdiPedia v2, step 7 lot 4: automations (spec 8.11). A rule « quand… alors… » on the entries
-- of a type changes one of their fields that holds a choice (a select, a status, a checkbox, the
-- level of a skill):
-- - when the entry is worked on ('worked_on'): a session or a training links to it (a mention, a
--   piece of evidence), or one of its things to know is checked;
-- - or when another of its fields takes a value ('field_set').
-- It changes the field only when it holds one of `only_from` (JSON null: empty), if given. The
-- base runs the rules, whatever made the change (the app, the Librarian, Claude); a change they
-- make keeps a version (reason 'automation') and may set off other rules, a few levels deep at
-- most. A rule never notifies. Importing a backup runs none: the rows come back as they were.
-- The app gives one rule (skill_started: a skill worked on goes from « Pas commencé » to « En
-- cours »), which runs until changed: a row is written, with its `builtin` key, when it is first
-- changed or removed (`hidden`). The app reads fields the same way (packages/shared,
-- automations.ts).

create table public.automations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type_id uuid not null,
  trigger text not null check (trigger in ('worked_on', 'field_set')),
  when_field text check (when_field is null or char_length(when_field) between 1 and 40),
  when_value jsonb check (when_value is null or jsonb_typeof(when_value) in ('string', 'number', 'boolean')),
  field text not null check (char_length(field) between 1 and 40),
  value jsonb not null check (jsonb_typeof(value) in ('string', 'number', 'boolean')),
  only_from jsonb check (only_from is null
    or (jsonb_typeof(only_from) = 'array' and jsonb_array_length(only_from) between 1 and 20)),
  builtin text check (builtin is null or builtin in ('skill_started')),
  hidden boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((trigger = 'field_set') = (when_field is not null and when_value is not null)),
  check (when_field is null or when_field <> field),
  -- Only the app's own rules can be hidden: the user's are deleted.
  check (not hidden or builtin is not null),
  unique (owner_id, builtin),
  foreign key (type_id, owner_id) references public.entry_types (id, owner_id) on delete cascade
);
create index automations_type_idx on public.automations (type_id, trigger);
create index automations_owner_idx on public.automations (owner_id, position);

create trigger set_updated_at before update on public.automations
  for each row execute function public.set_updated_at();

alter table public.automations enable row level security;
revoke all on public.automations from anon;
grant all on public.automations to service_role;
grant select, insert, update, delete on public.automations to authenticated;
create policy "Owner reads" on public.automations for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.automations for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.automations for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.automations for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Running the rules ------------------------------------------------------------------------------

-- What a field holds, as a rule reads it: a level is 0 until chosen, a checkbox unchecked until
-- checked, an empty value JSON null.
create function private.automation_value(p_type public.entry_types, p_fields jsonb, p_key text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_type.system_kind = 'skill' and p_key = 'level' then
      case when jsonb_typeof(p_fields -> 'level') = 'number' then p_fields -> 'level' else '0'::jsonb end
    when jsonb_typeof(p_type.fields) = 'array' and exists (
      select 1 from jsonb_array_elements(p_type.fields) as f
      where f ->> 'key' = p_key and f ->> 'kind' = 'checkbox'
    ) then to_jsonb(coalesce(p_fields -> p_key = 'true'::jsonb, false))
    when jsonb_typeof(p_fields -> p_key) in ('number', 'boolean') then p_fields -> p_key
    when jsonb_typeof(p_fields -> p_key) = 'string' and p_fields ->> p_key <> '' then p_fields -> p_key
    else 'null'::jsonb
  end;
$$;

revoke execute on function private.automation_value(public.entry_types, jsonb, text) from public;
grant execute on function private.automation_value(public.entry_types, jsonb, text)
  to authenticated, service_role;

-- Runs the rules of an entry's type for an event ('worked_on', or 'field_set' with the fields it
-- had before), in their order, each on what the ones before it left. With the owner's rows only:
-- the API Worker may write with the service role.
create function private.run_automations(p_entry_id uuid, p_trigger text, p_before jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entry public.entries;
  v_type public.entry_types;
  v_rule record;
  v_fields jsonb;
  v_current jsonb;
begin
  if coalesce(current_setting('damdipedia.automations', true), '') = 'off' or pg_trigger_depth() > 6 then
    return;
  end if;
  select * into v_entry from public.entries where id = p_entry_id and deleted_at is null;
  if not found then
    return;
  end if;
  select * into v_type from public.entry_types where id = v_entry.type_id;
  if not found then
    return;
  end if;

  v_fields := v_entry.fields;
  for v_rule in
    select a.when_field, a.when_value, a.field, a.value, a.only_from,
      a.builtin is null as own, a.position, a.created_at
    from public.automations as a
    where a.owner_id = v_entry.owner_id and a.type_id = v_type.id and a.trigger = p_trigger
      and not a.hidden
    union all
    -- The app's rule, until changed.
    select null, null, 'level', '2'::jsonb, '[0]'::jsonb, false, 0, null
    where v_type.system_kind = 'skill' and p_trigger = 'worked_on'
      and not exists (
        select 1 from public.automations as a
        where a.owner_id = v_entry.owner_id and a.builtin = 'skill_started'
      )
    order by own, position, created_at
  loop
    if p_trigger = 'field_set' and (
      private.automation_value(v_type, v_entry.fields, v_rule.when_field) is distinct from v_rule.when_value
      or private.automation_value(v_type, p_before, v_rule.when_field) = v_rule.when_value
    ) then
      continue;
    end if;
    v_current := private.automation_value(v_type, v_fields, v_rule.field);
    if v_rule.only_from is not null and not v_rule.only_from @> jsonb_build_array(v_current) then
      continue;
    end if;
    if v_current = v_rule.value then
      continue;
    end if;
    v_fields := v_fields || jsonb_build_object(v_rule.field, v_rule.value);
  end loop;

  if v_fields = v_entry.fields then
    return;
  end if;
  -- The state before, kept with its own version: the history says a rule changed it.
  insert into public.entry_versions (owner_id, entry_id, snapshot, actor, reason)
  values (v_entry.owner_id, v_entry.id,
    jsonb_build_object('title', v_entry.title, 'fields', v_entry.fields, 'content', v_entry.content,
      'content_text', v_entry.content_text, 'raw_text', v_entry.raw_text),
    'user', 'automation');
  update public.entries set fields = v_fields where id = v_entry.id;
end;
$$;

revoke execute on function private.run_automations(uuid, text, jsonb) from public;
grant execute on function private.run_automations(uuid, text, jsonb) to authenticated, service_role;

-- A field changed. After keep_entry_version (triggers run in the order of their names).
create function private.automate_entry()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.run_automations(new.id, 'field_set', old.fields);
  return null;
end;
$$;

revoke execute on function private.automate_entry() from public;
grant execute on function private.automate_entry() to authenticated, service_role;

create trigger run_automations
  after update of fields on public.entries
  for each row
  when (old.fields is distinct from new.fields and new.deleted_at is null)
  execute function private.automate_entry();

-- A session or a training links to an entry: it is worked on.
create function private.automate_link()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.entries as e
    join public.entry_types as t on t.id = e.type_id
    where e.id = new.from_id and t.system_kind in ('session', 'training')
  ) then
    perform private.run_automations(new.to_id, 'worked_on', null);
  end if;
  return null;
end;
$$;

revoke execute on function private.automate_link() from public;
grant execute on function private.automate_link() to authenticated, service_role;

create trigger run_automations
  after insert on public.relations
  for each row
  when (new.kind in ('mentions', 'evidence_for'))
  execute function private.automate_link();

-- A thing to know is checked: its skill is worked on.
create function private.automate_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.done then
    return null;
  end if;
  perform private.run_automations(new.skill_id, 'worked_on', null);
  return null;
end;
$$;

revoke execute on function private.automate_item() from public;
grant execute on function private.automate_item() to authenticated, service_role;

create trigger run_automations
  after insert or update of done on public.skill_items
  for each row
  when (new.done)
  execute function private.automate_item();

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270116000000_ai_actions.sql), with the automations after the actions. The rules
-- do not run: the rows come back as they were.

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
    'file_pages', 'transcripts', 'transcript_segments', 'training_items', 'views',
    'tierlist_placements', 'dashboards', 'ai_actions', 'automations', 'captures', 'ai_proposals', 'ai_usage', 'link_previews'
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
  perform set_config('damdipedia.automations', 'off', true);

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

-- Guided creation of a space -------------------------------------------------------------------
-- As before (20270118000000_space_actions.sql), with the automations kept from the proposal, each on
-- one of the space's types.
create or replace function public.create_space_with_types(
  p_space jsonb,
  p_types jsonb default '[]'::jsonb,
  p_type_ids uuid[] default '{}'::uuid[],
  p_views jsonb default '[]'::jsonb,
  p_skills jsonb default '[]'::jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_space_id uuid;
  v_type jsonb;
  v_type_id uuid;
  v_view jsonb;
  v_position double precision := 0;
  v_skill jsonb;
  v_skill_type_id uuid;
  v_skill_id uuid;
  v_skill_ids jsonb := '{}'::jsonb;
  v_other text;
  v_formats text[];
  v_action jsonb;
  v_action_type_id uuid;
  v_rule jsonb;
begin
  if jsonb_typeof(p_space) is distinct from 'object'
    or jsonb_typeof(coalesce(p_types, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_views, '[]'::jsonb)) <> 'array'
    or jsonb_typeof(coalesce(p_skills, '[]'::jsonb)) <> 'array' then
    raise exception 'A space is an object, its types, views and skills lists'
      using errcode = '22023';
  end if;

  select coalesce(array_agg(f.value order by f.first), '{}'::text[]) into v_formats
  from (
    select e.value, min(e.n) as first
    from jsonb_array_elements_text(
      case when jsonb_typeof(p_space -> 'training_formats') = 'array'
        then p_space -> 'training_formats' else '[]'::jsonb end
    ) with ordinality as e (value, n)
    where e.value in ('open', 'mcq', 'flashcard', 'translation', 'recognition', 'handwriting',
      'code', 'reverse_explanation', 'practical')
    group by e.value
  ) as f;

  -- Last in the sidebar, like a space created by hand. RLS counts the caller's spaces only.
  insert into public.spaces (name, color, description, position, training_formats)
  values (
    btrim(coalesce(p_space ->> 'name', '')),
    nullif(p_space ->> 'color', ''),
    nullif(btrim(coalesce(p_space ->> 'description', '')), ''),
    coalesce((select max(s.position) from public.spaces as s), 0) + 1,
    v_formats
  )
  returning id into v_space_id;

  for v_type in
    select t.value from jsonb_array_elements(coalesce(p_types, '[]'::jsonb)) with ordinality as t
    order by t.ordinality
  loop
    -- clock_timestamp(), not now(): the types keep the proposal's order in the lists.
    insert into public.entry_types (id, name, icon, fields, template, created_at, updated_at)
    values (
      coalesce((v_type ->> 'id')::uuid, gen_random_uuid()),
      btrim(coalesce(v_type ->> 'name', '')),
      nullif(v_type ->> 'icon', ''),
      coalesce(v_type -> 'fields', '[]'::jsonb),
      case when jsonb_typeof(v_type -> 'template') = 'object' then v_type -> 'template' end,
      clock_timestamp(),
      clock_timestamp()
    )
    returning id into v_type_id;
    insert into public.type_spaces (type_id, space_id) values (v_type_id, v_space_id);
  end loop;

  -- RLS shows the caller's own types only. System types keep their own screens (spec 14).
  insert into public.type_spaces (type_id, space_id)
  select t.id, v_space_id
  from public.entry_types as t
  where t.id = any(coalesce(p_type_ids, '{}'::uuid[])) and t.system_kind is null
  on conflict (type_id, space_id) do nothing;

  for v_view in
    select v.value from jsonb_array_elements(coalesce(p_views, '[]'::jsonb)) with ordinality as v
    order by v.ordinality
  loop
    v_type_id := (v_view ->> 'type_id')::uuid;
    if not exists (
      select 1 from public.type_spaces as ts
      where ts.space_id = v_space_id and ts.type_id = v_type_id
    ) then
      raise exception 'A view shows a type of its space' using errcode = '22023';
    end if;
    v_position := v_position + 1;
    insert into public.views (space_id, type_id, name, layout, config, position)
    values (
      v_space_id,
      v_type_id,
      btrim(coalesce(v_view ->> 'name', '')),
      coalesce(v_view ->> 'layout', ''),
      coalesce(v_view -> 'config', '{}'::jsonb),
      v_position
    );
  end loop;

  if jsonb_array_length(coalesce(p_skills, '[]'::jsonb)) > 0 then
    select t.id into v_skill_type_id from public.entry_types as t where t.system_kind = 'skill';
    if v_skill_type_id is null then
      raise exception 'Skill type not found' using errcode = 'P0002';
    end if;
  end if;

  for v_skill in
    select k.value from jsonb_array_elements(coalesce(p_skills, '[]'::jsonb)) with ordinality as k
    order by k.ordinality
  loop
    v_skill_id := public.create_entry(
      v_skill_type_id, array[v_space_id], btrim(coalesce(v_skill ->> 'title', '')),
      '{"level": 0}'::jsonb);
    -- The skills keep the proposal's order: the path breaks its ties by it (spec 6.4).
    update public.entries set created_at = clock_timestamp() where id = v_skill_id;
    v_skill_ids := v_skill_ids || jsonb_build_object(coalesce(v_skill ->> 'id', ''), v_skill_id);
    insert into public.skill_items (skill_id, label, position)
    select v_skill_id, btrim(i.value), (i.n - 1)::integer
    from jsonb_array_elements_text(coalesce(v_skill -> 'items', '[]'::jsonb))
      with ordinality as i(value, n)
    where btrim(i.value) <> '';
  end loop;

  -- The links, once every skill exists: "A is part of B", "A comes before B".
  for v_skill in
    select k.value from jsonb_array_elements(coalesce(p_skills, '[]'::jsonb)) as k
  loop
    v_skill_id := (v_skill_ids ->> coalesce(v_skill ->> 'id', ''))::uuid;
    v_other := v_skill ->> 'part_of';
    if v_other is not null and v_skill_ids ? v_other then
      perform public.link_entries(v_skill_id, (v_skill_ids ->> v_other)::uuid, 'part_of');
    end if;
    for v_other in
      select a.value from jsonb_array_elements_text(coalesce(v_skill -> 'after', '[]'::jsonb)) as a
    loop
      if v_skill_ids ? v_other then
        perform public.link_entries((v_skill_ids ->> v_other)::uuid, v_skill_id, 'prerequisite_of');
      end if;
    end loop;
  end loop;

  -- Its dashboard, when widgets were kept; without, the app shows its usual one.
  if jsonb_typeof(p_space -> 'dashboard') = 'array'
    and jsonb_array_length(p_space -> 'dashboard') > 0 then
    insert into public.dashboards (space_id, widgets) values (v_space_id, p_space -> 'dashboard');
  end if;

  -- Its actions, when some were kept: an action on the entries of a type names one of the space.
  if jsonb_typeof(p_space -> 'actions') = 'array' then
    for v_action in select value from jsonb_array_elements(p_space -> 'actions') loop
      v_action_type_id := nullif(v_action ->> 'type_id', '')::uuid;
      if v_action_type_id is not null and not exists (
        select 1 from public.type_spaces as ts
        where ts.space_id = v_space_id and ts.type_id = v_action_type_id
      ) then
        raise exception 'Action on a type outside the space' using errcode = '22023';
      end if;
      v_position := v_position + 1;
      insert into public.ai_actions (
        name, instruction, target, type_id, space_id, knowledge, output, period_days, position
      ) values (
        btrim(coalesce(v_action ->> 'name', '')),
        btrim(coalesce(v_action ->> 'instruction', '')),
        coalesce(nullif(v_action ->> 'target', ''), 'entry'),
        v_action_type_id,
        case when v_action_type_id is null then v_space_id end,
        coalesce(nullif(v_action ->> 'knowledge', ''), 'base'),
        coalesce(nullif(v_action ->> 'output', ''), 'answer'),
        nullif(v_action ->> 'period_days', '')::integer,
        extract(epoch from clock_timestamp()) + v_position
      );
    end loop;
  end if;

  -- Its automations, when some were kept: each on a type of the space.
  if jsonb_typeof(p_space -> 'automations') = 'array' then
    for v_rule in select value from jsonb_array_elements(p_space -> 'automations') loop
      if not exists (
        select 1 from public.type_spaces as ts
        where ts.space_id = v_space_id and ts.type_id = nullif(v_rule ->> 'type_id', '')::uuid
      ) then
        raise exception 'Automation on a type outside the space' using errcode = '22023';
      end if;
      v_position := v_position + 1;
      insert into public.automations (
        type_id, trigger, when_field, when_value, field, value, only_from, position
      ) values (
        (v_rule ->> 'type_id')::uuid,
        coalesce(nullif(v_rule ->> 'trigger', ''), 'worked_on'),
        nullif(v_rule ->> 'when_field', ''),
        nullif(v_rule -> 'when_value', 'null'::jsonb),
        v_rule ->> 'field',
        v_rule -> 'value',
        nullif(v_rule -> 'only_from', 'null'::jsonb),
        extract(epoch from clock_timestamp()) + v_position
      );
    end loop;
  end if;

  return v_space_id;
end;
$$;
