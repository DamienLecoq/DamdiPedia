-- DamdiPedia v2: « Importer une sauvegarde » (docs/plan.md). The rows of `data.json`, from the
-- app's ZIP or from the weekly backup, come back into the caller's account, in one transaction:
-- - 'add': only the rows the account no longer has come back; nothing is overwritten;
-- - 'replace': the account's rows go first (its profile stays), then every row of the backup
--   comes back. The app exports the current state before asking for it.
-- A backup holds the rows of one account: every row must belong to the caller, or nothing is
-- written (check_violation, hint 'other_account'). The function runs with the owner's rights
-- because the app cannot delete versions, captures or AI usage itself; it touches the caller's
-- rows only. Columns the base computes (search) are left out; the triggers run as usual: the
-- links that contents mention are made again, and a duplicate is skipped.
-- Returns, for each table, how many rows came back: { "entries": 3, … }.

create function public.import_backup(p_mode text, p_tables jsonb)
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
    'entry_spaces', 'relations', 'entry_versions', 'files', 'file_pages', 'views', 'captures',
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

revoke execute on function public.import_backup(text, jsonb) from public, anon;
grant execute on function public.import_backup(text, jsonb) to authenticated;
