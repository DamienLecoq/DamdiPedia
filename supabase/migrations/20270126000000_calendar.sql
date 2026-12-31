-- DamdiPedia v2, step 14 lot 1: the calendar of days. For each day: its sessions, what moved
-- forward, and what the user says of it, a mark out of 5 and a few words. The year's recap reads
-- the same (lot 2).
--
-- - day_notes: the mark and the words of a day, one row per day, both optional.
-- - entry_changes: what changed in the state of an entry, and when. The history of an entry
--   (entry_versions) keeps whole states, one per editing session, to go back to them; it does not
--   say what a day changed. Here, one small row per change of: the level of a skill, the status of
--   a goal, and, for the user's own types, a status, a checkbox, a number or a duration. The base
--   writes it, whatever made the change (the app, the Librarian, a rule, Claude); the app only
--   reads it, and chooses what it shows (packages/shared, days.ts).
-- - A change told in a session belongs to the day of that session, even validated later: the row
--   keeps the session. Undoing a change, or going back to an older version, removes its rows.
-- - read_days gives a period in one go, in one value: PostgREST would cut a list at 1000 rows.

-- The mark and the words of a day -----------------------------------------------------------------

create table public.day_notes (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  rating smallint check (rating between 1 and 5),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, day)
);

create trigger set_updated_at before update on public.day_notes
  for each row execute function public.set_updated_at();

alter table public.day_notes enable row level security;
revoke all on public.day_notes from anon;
grant all on public.day_notes to service_role;
grant select, insert, update, delete on public.day_notes to authenticated;
create policy "Owner reads" on public.day_notes for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.day_notes for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.day_notes for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.day_notes for delete to authenticated
  using (owner_id = (select auth.uid()));

-- What changed in the state of an entry -----------------------------------------------------------

create table public.entry_changes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_id uuid not null,
  -- The key of the field: 'level' for a skill, 'status' for a goal.
  field text not null,
  -- Null: the field was, or became, empty.
  value_before jsonb,
  value_after jsonb,
  -- The session that told it: the change belongs to its day.
  session_id uuid,
  -- Not now(): two changes of one transaction keep their order.
  created_at timestamptz not null default clock_timestamp(),
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  foreign key (session_id, owner_id) references public.entries (id, owner_id)
    on delete set null (session_id)
);
create index entry_changes_entry_idx on public.entry_changes (entry_id, field, created_at);
create index entry_changes_owner_idx on public.entry_changes (owner_id, created_at);
create index entry_changes_session_idx on public.entry_changes (session_id)
  where session_id is not null;

-- Read by its owner, written by the triggers below only.
alter table public.entry_changes enable row level security;
revoke all on public.entry_changes from anon, authenticated;
grant all on public.entry_changes to service_role;
grant select on public.entry_changes to authenticated;
create policy "Owner reads" on public.entry_changes for select to authenticated
  using (owner_id = (select auth.uid()));

-- The fields of a type whose changes are kept.
create function private.tracked_fields(p_type public.entry_types)
returns text[]
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_type.system_kind = 'skill' then array['level']
    when p_type.system_kind = 'goal' then array['status']
    when p_type.system_kind is null and jsonb_typeof(p_type.fields) = 'array' then array(
      select f ->> 'key' from jsonb_array_elements(p_type.fields) as f
      where f ->> 'kind' in ('status', 'checkbox', 'number', 'duration') and f ->> 'key' <> ''
    )
    else '{}'::text[]
  end;
$$;

revoke execute on function private.tracked_fields(public.entry_types) from public;

-- Keeps what changed between two states of an entry. `p_before` is null for an entry just made:
-- the numbers it starts with are no change, its status is one. When the change undoes others
-- (`p_undone`), these go: every row since the value that comes back was left.
create function private.log_entry_changes(
  p_entry public.entries,
  p_type public.entry_types,
  p_before jsonb,
  p_after jsonb,
  p_undone boolean,
  p_session_id uuid,
  p_at timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_before jsonb;
  v_after jsonb;
begin
  foreach v_key in array private.tracked_fields(p_type) loop
    v_before := nullif(private.automation_value(p_type, coalesce(p_before, '{}'::jsonb), v_key), 'null'::jsonb);
    v_after := nullif(private.automation_value(p_type, p_after, v_key), 'null'::jsonb);
    continue when v_before is not distinct from v_after;
    continue when p_before is null and jsonb_typeof(v_after) = 'number';
    if p_undone then
      delete from public.entry_changes as c
      where c.entry_id = p_entry.id and c.field = v_key
        and c.created_at >= (
          select max(b.created_at) from public.entry_changes as b
          where b.entry_id = p_entry.id and b.field = v_key
            and b.value_before is not distinct from v_after
        );
    else
      insert into public.entry_changes
        (owner_id, entry_id, field, value_before, value_after, session_id, created_at)
      values (p_entry.owner_id, p_entry.id, v_key, v_before, v_after, p_session_id, p_at);
    end if;
  end loop;
end;
$$;

revoke execute on function private.log_entry_changes(
  public.entries, public.entry_types, jsonb, jsonb, boolean, uuid, timestamptz) from public;

create function private.keep_entry_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.entry_types;
  v_undone boolean := false;
  v_session_id uuid;
begin
  -- A backup brings back its own rows (import_backup).
  if coalesce(current_setting('damdipedia.automations', true), '') = 'off' then
    return null;
  end if;
  select * into v_type from public.entry_types where id = new.type_id;
  if not found or cardinality(private.tracked_fields(v_type)) = 0 then
    return null;
  end if;

  if tg_op = 'UPDATE' then
    -- An undo and a restore keep the state they replace just before their change.
    v_undone := exists (
      select 1 from public.entry_versions as v
      where v.entry_id = new.id and v.created_at = now() and v.reason in ('undo', 'restore')
    );
    -- A session that has just linked to the entry, or checked one of its things to know: a rule
    -- of its type made the change (« compétence travaillée → En cours »).
    select s.id into v_session_id
    from (
      select r.from_id as id from public.relations as r
      where r.to_id = new.id and r.created_at = now()
      union all
      select i.evidence_entry_id from public.skill_items as i
      where i.skill_id = new.id and i.updated_at = now() and i.evidence_entry_id is not null
    ) as told
    join public.entries as s on s.id = told.id
    join public.entry_types as t on t.id = s.type_id and t.system_kind = 'session'
    limit 1;
  end if;

  perform private.log_entry_changes(
    new, v_type, case when tg_op = 'UPDATE' then old.fields end, new.fields,
    v_undone, v_session_id, clock_timestamp());
  return null;
end;
$$;

revoke execute on function private.keep_entry_changes() from public;
grant execute on function private.keep_entry_changes() to authenticated, service_role;

create trigger keep_entry_changes
  after insert on public.entries
  for each row
  when (new.fields <> '{}'::jsonb)
  execute function private.keep_entry_changes();
create trigger keep_entry_changes_updated
  after update of fields on public.entries
  for each row
  when (old.fields is distinct from new.fields)
  execute function private.keep_entry_changes();

-- A proposal of a session is applied, at once or validated later: what it changed belongs to the
-- session's day.
create function private.date_entry_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.entry_changes as c
  set session_id = k.session_entry_id
  from public.captures as k
  where k.id = new.capture_id
    and k.owner_id = new.owner_id
    and k.session_entry_id is not null
    and c.entry_id = coalesce(new.target_entry_id, nullif(new.result ->> 'entry_id', '')::uuid)
    and c.owner_id = new.owner_id
    and c.session_id is null
    -- Kept by this transaction.
    and c.created_at >= now();
  return null;
end;
$$;

revoke execute on function private.date_entry_changes() from public;
grant execute on function private.date_entry_changes() to authenticated, service_role;

create trigger date_entry_changes
  after update of status on public.ai_proposals
  for each row
  when (new.status = 'applied' and old.status is distinct from new.status
    and new.capture_id is not null and new.op in ('create_entry', 'update_entry'))
  execute function private.date_entry_changes();

-- What was done before today ----------------------------------------------------------------------
-- Rebuilt from the history: a version holds the state before a change, so the next version, or the
-- entry as it is, holds the state after. Two versions of one transaction have the same time: they
-- come in the order they were written (ctid).

do $$
declare
  v_entry public.entries;
  v_type public.entry_types;
  v_version record;
  v_before jsonb;
  v_undone boolean;
  v_session_id uuid;
  v_at timestamptz;
begin
  for v_entry in
    select e.* from public.entries as e
    join public.entry_types as t on t.id = e.type_id
    where t.system_kind is null or t.system_kind in ('skill', 'goal')
  loop
    select * into v_type from public.entry_types where id = v_entry.type_id;
    v_before := null;
    v_undone := false;
    v_at := v_entry.created_at;
    select k.session_entry_id into v_session_id
    from public.ai_proposals as p
    join public.captures as k on k.id = p.capture_id
    where p.op = 'create_entry' and p.status = 'applied'
      and p.result ->> 'entry_id' = v_entry.id::text
    limit 1;

    for v_version in
      select v.id, coalesce(v.snapshot -> 'fields', '{}'::jsonb) as fields, v.reason, v.created_at
      from public.entry_versions as v
      where v.entry_id = v_entry.id
      order by v.created_at, v.ctid
    loop
      perform private.log_entry_changes(
        v_entry, v_type, v_before, v_version.fields, v_undone, v_session_id, v_at);
      v_before := v_version.fields;
      v_undone := v_version.reason in ('undo', 'restore');
      v_at := greatest(v_version.created_at, v_at + interval '1 microsecond');
      -- The session that told the change: its capture's proposal, or the link a rule followed.
      select coalesce(
        (select k.session_entry_id
         from public.ai_proposals as p
         join public.captures as k on k.id = p.capture_id
         where p.op = 'update_entry' and p.status = 'applied'
           and p.result ->> 'version_id' = v_version.id::text
         limit 1),
        (select r.from_id
         from public.relations as r
         join public.entries as s on s.id = r.from_id
         join public.entry_types as t on t.id = s.type_id and t.system_kind = 'session'
         where v_version.reason = 'automation' and r.to_id = v_entry.id
           and r.created_at = v_version.created_at
         limit 1)
      ) into v_session_id;
    end loop;
    perform private.log_entry_changes(
      v_entry, v_type, v_before, v_entry.fields, v_undone, v_session_id, v_at);
  end loop;
end;
$$;

-- Reading a period --------------------------------------------------------------------------------
-- Every list of a period, both days included, as the user lives them (`p_time_zone`): the sessions,
-- the things to know checked, the changes of state (one per entry, field and day: from the first
-- value to the last), the skills a session is evidence for, the entries added, the marks and words
-- of the days; and the entries these name. Nothing of what is in the trash. A year is read without
-- the texts (`p_texts` false).

create function public.read_days(
  p_from date,
  p_to date,
  p_time_zone text,
  p_texts boolean default true
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_from text := to_char(p_from, 'YYYY-MM-DD');
  v_to text := to_char(p_to, 'YYYY-MM-DD');
  v_days jsonb;
begin
  if p_from is null or p_to is null or p_time_zone is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'A period goes from a day to a later one, about a year at most'
      using errcode = '22023';
  end if;

  with sessions as (
    select e.id, e.title, e.fields, e.created_at,
      case
        when e.fields ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$' then e.fields ->> 'date'
        else to_char(e.created_at at time zone p_time_zone, 'YYYY-MM-DD')
      end as day
    from public.entries as e
    join public.entry_types as t on t.id = e.type_id
    where t.system_kind = 'session' and e.deleted_at is null
  ),
  items as (
    select i.id, i.label, i.done_at, i.skill_id as entry_id,
      coalesce(s.day, to_char(i.done_at at time zone p_time_zone, 'YYYY-MM-DD')) as day
    from public.skill_items as i
    join public.entries as k on k.id = i.skill_id and k.deleted_at is null
    left join sessions as s on s.id = i.evidence_entry_id
    where i.done
  ),
  changes as (
    select c.entry_id, c.field, c.value_before, c.value_after, c.created_at,
      coalesce(s.day, to_char(c.created_at at time zone p_time_zone, 'YYYY-MM-DD')) as day
    from public.entry_changes as c
    left join sessions as s on s.id = c.session_id
  ),
  moved as (
    select c.entry_id, c.field, c.day,
      (array_agg(c.value_before order by c.created_at))[1] as value_before,
      (array_agg(c.value_after order by c.created_at desc))[1] as value_after,
      min(c.created_at) as created_at
    from changes as c
    join public.entries as e on e.id = c.entry_id and e.deleted_at is null
    where c.day between v_from and v_to
    group by c.entry_id, c.field, c.day
  ),
  worked as (
    select r.to_id as entry_id, r.note, r.created_at, s.id as session_id, s.day
    from public.relations as r
    join sessions as s on s.id = r.from_id
    join public.entries as k on k.id = r.to_id and k.deleted_at is null
    where r.kind = 'evidence_for' and s.day between v_from and v_to
  ),
  -- An entry made from what a session told belongs to its day, like its changes.
  told as (
    select distinct on (p.result ->> 'entry_id') p.result ->> 'entry_id' as entry_id, s.day
    from public.ai_proposals as p
    join public.captures as k on k.id = p.capture_id
    join sessions as s on s.id = k.session_entry_id
    where p.op = 'create_entry' and p.status = 'applied'
    order by p.result ->> 'entry_id'
  ),
  added as (
    select e.id as entry_id, e.created_at,
      coalesce(o.day, to_char(e.created_at at time zone p_time_zone, 'YYYY-MM-DD')) as day
    from public.entries as e
    join public.entry_types as t on t.id = e.type_id and t.system_kind is null
    left join told as o on o.entry_id = e.id::text
    where e.deleted_at is null
  ),
  named as (
    select entry_id from items where day between v_from and v_to
    union select entry_id from moved
    union select entry_id from worked
    union select entry_id from added where day between v_from and v_to
  )
  select jsonb_build_object(
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'day', s.day,
        'title', s.title,
        'duration_min', case when jsonb_typeof(s.fields -> 'duration_min') = 'number'
          then s.fields -> 'duration_min' end,
        'space_ids', (
          select coalesce(jsonb_agg(x.space_id order by x.created_at, x.space_id), '[]'::jsonb)
          from public.entry_spaces as x where x.entry_id = s.id),
        'text', case when p_texts then (
          select left(e.content_text, 400) from public.entries as e where e.id = s.id) else '' end,
        'picture_id', case when p_texts then (
          select f.id from public.files as f
          where f.entry_id = s.id and f.kind = 'image' and f.extract_status = 'skipped'
          order by f.created_at, f.id limit 1) end,
        'created_at', s.created_at
      ) order by s.day, s.created_at, s.id)
      from sessions as s where s.day between v_from and v_to), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'day', i.day, 'entry_id', i.entry_id, 'label', i.label
      ) order by i.day, i.done_at, i.id)
      from items as i where i.day between v_from and v_to), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', m.day, 'entry_id', m.entry_id, 'field', m.field,
        'before', m.value_before, 'after', m.value_after, 'now', e.fields -> m.field
      ) order by m.day, m.created_at, m.entry_id, m.field)
      from moved as m
      join public.entries as e on e.id = m.entry_id
      where m.value_before is distinct from m.value_after), '[]'::jsonb),
    'worked', coalesce((
      select jsonb_agg(jsonb_build_object(
        'day', w.day, 'entry_id', w.entry_id, 'session_id', w.session_id, 'note', w.note
      ) order by w.day, w.created_at, w.entry_id)
      from worked as w), '[]'::jsonb),
    'added', coalesce((
      select jsonb_agg(jsonb_build_object('day', a.day, 'entry_id', a.entry_id)
        order by a.day, a.created_at, a.entry_id)
      from added as a where a.day between v_from and v_to), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'title', e.title, 'type_id', e.type_id,
        'space_ids', (
          select coalesce(jsonb_agg(x.space_id order by x.created_at, x.space_id), '[]'::jsonb)
          from public.entry_spaces as x where x.entry_id = e.id)
      ) order by e.id)
      from named as n join public.entries as e on e.id = n.entry_id), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'rating', d.rating, 'note', d.note)
        order by d.day)
      from public.day_notes as d
      where d.day between p_from and p_to and (d.rating is not null or d.note <> '')), '[]'::jsonb)
  ) into v_days;
  return v_days;
end;
$$;

revoke execute on function public.read_days(date, date, text, boolean) from public, anon;
grant execute on function public.read_days(date, date, text, boolean) to authenticated;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270119000000_automations.sql), with the changes of the entries after their versions,
-- and the marks and words of the days.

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
    'entry_spaces', 'relations', 'skill_items', 'skill_item_resources', 'entry_versions',
    'entry_changes', 'files', 'file_pages', 'transcripts', 'transcript_segments', 'training_items',
    'views', 'tierlist_placements', 'dashboards', 'ai_actions', 'automations', 'day_notes',
    'captures', 'ai_proposals', 'ai_usage', 'link_previews'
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
