-- DamdiPedia v2, step 3 lot 1: skills, their "things to know" and their level (spec 6.4, 8.7,
-- 10.1). A skill is an entry of the system type 'skill' (spec 10.2): its title, its spaces, its
-- content and its links are those of any entry. What it adds:
-- - skill_items: the things to know, in their order, each checked or not;
-- - its level (fields.level, 0 to 4) and the day it was chosen (fields.level_set_at), set
--   together by set_skill_level;
-- - list_skills: every skill with what the screens show of it (items checked, evidence).
-- The suggested level (spec 8.7) is computed from these by the app, never stored: it follows the
-- items at once and needs nothing kept in step.

-- Things to know ----------------------------------------------------------------------------------

create table public.skill_items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  skill_id uuid not null,
  label text not null check (length(trim(label)) > 0 and char_length(label) <= 300),
  position integer not null default 0,
  done boolean not null default false,
  done_at timestamptz,
  -- The session, entry or training that proves it (step 3 lot 3); the item stays if it goes.
  evidence_entry_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (skill_id, owner_id) references public.entries (id, owner_id) on delete cascade,
  foreign key (evidence_entry_id, owner_id) references public.entries (id, owner_id)
    on delete set null (evidence_entry_id)
);
create index skill_items_skill_idx on public.skill_items (skill_id, position);
create index skill_items_evidence_idx on public.skill_items (evidence_entry_id)
  where evidence_entry_id is not null;

create trigger set_updated_at before update on public.skill_items
  for each row execute function public.set_updated_at();

-- Only a skill has things to know; done_at follows done.
create function private.check_skill_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.skill_id is distinct from old.skill_id then
    if not exists (
      select 1 from public.entries as e
      join public.entry_types as t on t.id = e.type_id
      where e.id = new.skill_id and t.system_kind = 'skill'
    ) then
      raise exception 'Things to know belong to a skill' using errcode = '23514', hint = 'not_a_skill';
    end if;
  end if;
  if new.done and (tg_op = 'INSERT' or not old.done) then
    new.done_at := coalesce(new.done_at, now());
  elsif not new.done then
    new.done_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.check_skill_item() from public;
grant execute on function private.check_skill_item() to authenticated, service_role;

create trigger check_skill_item before insert or update on public.skill_items
  for each row execute function private.check_skill_item();

alter table public.skill_items enable row level security;
revoke all on public.skill_items from anon;
grant all on public.skill_items to service_role;
grant select, insert, update, delete on public.skill_items to authenticated;
create policy "Owner reads" on public.skill_items for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.skill_items for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.skill_items for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.skill_items for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Puts the things to know of a skill in the order given; the others keep theirs, after them.
create function public.reorder_skill_items(p_skill_id uuid, p_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.skill_items as i
  set position = o.ord
  from unnest(p_ids) with ordinality as o (id, ord)
  where i.id = o.id and i.skill_id = p_skill_id and i.position is distinct from o.ord;
$$;

revoke execute on function public.reorder_skill_items(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_skill_items(uuid, uuid[]) to authenticated;

-- The level ---------------------------------------------------------------------------------------
-- The level the user chose, and their day, kept with the other fields of the skill.

create function public.set_skill_level(p_skill_id uuid, p_level integer, p_day date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_level is null or p_level not between 0 and 4 then
    raise exception 'A level goes from 0 to 4' using errcode = '22023';
  end if;
  update public.entries as e
  set fields = e.fields || jsonb_build_object('level', p_level, 'level_set_at', p_day::text)
  from public.entry_types as t
  where e.id = p_skill_id and t.id = e.type_id and t.system_kind = 'skill';
  if not found then
    raise exception 'No such skill' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.set_skill_level(uuid, integer, date) from public, anon;
grant execute on function public.set_skill_level(uuid, integer, date) to authenticated;

-- Every skill outside the trash, the first created first, with its spaces, its things to know
-- checked and in all, and its evidence: the links "evidence_for" from entries outside the trash.
create function public.list_skills()
returns table (
  id uuid,
  title text,
  fields jsonb,
  space_ids uuid[],
  items_done integer,
  items_total integer,
  evidence_count integer,
  created_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    e.id,
    e.title,
    e.fields,
    coalesce(
      (select array_agg(s.space_id order by s.created_at, s.space_id)
       from public.entry_spaces as s where s.entry_id = e.id),
      '{}'::uuid[]),
    (select count(*) filter (where i.done) from public.skill_items as i where i.skill_id = e.id)::integer,
    (select count(*) from public.skill_items as i where i.skill_id = e.id)::integer,
    (select count(*) from public.relations as r
     join public.entries as p on p.id = r.from_id and p.deleted_at is null
     where r.to_id = e.id and r.kind = 'evidence_for')::integer,
    e.created_at,
    e.updated_at
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where t.system_kind = 'skill' and e.deleted_at is null
  order by e.created_at, e.id;
$$;

revoke execute on function public.list_skills() from public, anon;
grant execute on function public.list_skills() to authenticated;

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20261225000000_import.sql), with the things to know, after the entries.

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
    'entry_spaces', 'relations', 'skill_items', 'entry_versions', 'files', 'file_pages', 'views',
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
