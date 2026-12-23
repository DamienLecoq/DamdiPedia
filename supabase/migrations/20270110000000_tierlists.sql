-- DamdiPedia v2, step 6 lot 1: tier lists (spec 10.1, annex A4). A tier list is a view of a space
-- (layout 'tierlist'); its tiers (S, A, B…) live in the view's settings, and where each entry sits
-- lives here: its tier and its rank in it. An entry without a row waits under the tiers, not yet
-- placed. A row whose tier is gone from the settings reads as not placed either.
-- Columns views (layout 'board') need nothing more: a card moved changes a field of its entry.

alter table public.views add constraint views_id_owner_id_key unique (id, owner_id);

create table public.tierlist_placements (
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  view_id uuid not null,
  entry_id uuid not null,
  tier text not null check (char_length(tier) between 1 and 40),
  rank double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (view_id, entry_id),
  foreign key (view_id, owner_id) references public.views (id, owner_id) on delete cascade,
  foreign key (entry_id, owner_id) references public.entries (id, owner_id) on delete cascade
);
create index tierlist_placements_entry_idx on public.tierlist_placements (entry_id);

create trigger set_updated_at before update on public.tierlist_placements
  for each row execute function public.set_updated_at();

-- Only a tier list places entries.
create function private.check_tierlist_placement()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not exists (select 1 from public.views as v where v.id = new.view_id and v.layout = 'tierlist')
  then
    raise exception 'Only a tier list places entries' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_tierlist_placement() from public;
grant execute on function private.check_tierlist_placement() to authenticated, service_role;

create trigger check_tierlist_placement before insert or update on public.tierlist_placements
  for each row execute function private.check_tierlist_placement();

alter table public.tierlist_placements enable row level security;
revoke all on public.tierlist_placements from anon;
grant all on public.tierlist_placements to service_role;
grant select, insert, update, delete on public.tierlist_placements to authenticated;
create policy "Owner reads" on public.tierlist_placements for select to authenticated
  using (owner_id = (select auth.uid()));
create policy "Owner inserts" on public.tierlist_placements for insert to authenticated
  with check (owner_id = (select auth.uid()));
create policy "Owner updates" on public.tierlist_placements for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "Owner deletes" on public.tierlist_placements for delete to authenticated
  using (owner_id = (select auth.uid()));

-- Import of a backup ------------------------------------------------------------------------------
-- As before (20270105000000_trainings.sql), with the placements after the views.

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
    'tierlist_placements', 'captures', 'ai_proposals', 'ai_usage', 'link_previews'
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
