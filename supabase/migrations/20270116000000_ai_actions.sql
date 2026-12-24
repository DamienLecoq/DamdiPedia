-- DamdiPedia v2, step 7 lot 1: custom AI actions (spec 8.11, annex A6). An action is a button the
-- user makes: a name, an instruction, the entries it applies to (all, those of a type, or those of
-- a space), and what the AI may use (its base, or its base and general knowledge). The Memory runs
-- it, focused on the entry, and its answer shows on the entry with its citations.
-- Actions given by the app (Résumer…) are shown until changed: a row is written, with their
-- `builtin` key, when one is first changed or removed (`hidden`).

create table public.ai_actions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  icon text check (icon is null or char_length(icon) <= 40),
  instruction text not null check (char_length(btrim(instruction)) between 1 and 500),
  -- The entries it applies to: of this type, or in this space; all of them without either.
  type_id uuid,
  space_id uuid,
  knowledge text not null default 'base' check (knowledge in ('base', 'base_general')),
  -- What it gives: an answer shown (lot 1), a new entry or proposals (lot 2).
  output text not null default 'answer' check (output in ('answer', 'new_entry', 'proposals')),
  builtin text check (builtin is null or builtin in ('summarize', 'revision_sheet', 'month_review')),
  hidden boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (num_nonnulls(type_id, space_id) <= 1),
  -- Only the app's own actions can be hidden: the user's are deleted.
  check (not hidden or builtin is not null),
  unique (owner_id, builtin),
  foreign key (type_id, owner_id) references public.entry_types (id, owner_id) on delete cascade,
  foreign key (space_id, owner_id) references public.spaces (id, owner_id) on delete cascade
);
create index ai_actions_owner_idx on public.ai_actions (owner_id, position);
create index ai_actions_type_idx on public.ai_actions (type_id);
create index ai_actions_space_idx on public.ai_actions (space_id);

create trigger set_updated_at before update on public.ai_actions
  for each row execute function public.set_updated_at();

alter table public.ai_actions enable row level security;
revoke all on public.ai_actions from anon;
grant all on public.ai_actions to service_role;
grant select, insert, update, delete on public.ai_actions to authenticated;
create policy "Owner reads" on public.ai_actions for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.ai_actions for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.ai_actions for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.ai_actions for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270113000000_dashboards.sql), with the actions after the dashboards.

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
    'tierlist_placements', 'dashboards', 'ai_actions', 'captures', 'ai_proposals', 'ai_usage', 'link_previews'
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
