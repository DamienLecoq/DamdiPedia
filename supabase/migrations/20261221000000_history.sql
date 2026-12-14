-- DamdiPedia v2, step 1 lot 6: the history of an entry and the trash (spec 12, P10).
--
-- Versions. The app saves an entry about once a second while it is typed: a version per save would
-- bury the history. A version keeps the state an entry had before a change:
-- - made after a pause of 10 minutes or more (a new editing session);
-- - made right after the AI, a restore or an undo changed it: what they wrote is kept too.
-- The AI, a restore and an undo keep their own version (with their actor and reason) in the same
-- transaction as their change: the trigger then keeps nothing more.
--
-- Trash. An entry in the trash (deleted_at) can be restored or deleted for good; 30 days after it
-- went there, it is deleted every night (pg_cron).

create function private.keep_entry_version()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_latest record;
begin
  select created_at, reason into v_latest
  from public.entry_versions
  where entry_id = old.id
  order by created_at desc, id desc
  limit 1;

  -- The change kept its own version (the AI, a restore, an undo).
  if v_latest.created_at = now() then
    return null;
  end if;
  -- Within an editing session, unless the change before it kept a version (it came from the AI,
  -- a restore or an undo: the state it left is worth keeping).
  if old.updated_at > now() - interval '10 minutes'
    and (v_latest.created_at is distinct from old.updated_at or v_latest.reason = 'edit') then
    return null;
  end if;

  -- The owner's id, not auth.uid(): the API Worker may write with the service role.
  insert into public.entry_versions (owner_id, entry_id, snapshot, actor, reason)
  values (old.owner_id, old.id,
    jsonb_build_object('title', old.title, 'fields', old.fields, 'content', old.content,
      'content_text', old.content_text, 'raw_text', old.raw_text),
    'user', 'edit');
  return null;
end;
$$;

revoke execute on function private.keep_entry_version() from public;
grant execute on function private.keep_entry_version() to authenticated, service_role;

create trigger keep_entry_version
  after update of title, fields, content, raw_text on public.entries
  for each row
  when (old.title is distinct from new.title
    or old.fields is distinct from new.fields
    or old.content is distinct from new.content
    or old.raw_text is distinct from new.raw_text)
  execute function private.keep_entry_version();

-- Puts an entry back as a version holds it. The state it had stays in the history: a restore is
-- undone by restoring that one. An entry in the trash is restored from the trash first.
create function public.restore_entry_version(p_version_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_version record;
begin
  select entry_id, snapshot into v_version from public.entry_versions where id = p_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'P0002';
  end if;

  insert into public.entry_versions (entry_id, snapshot, actor, reason)
  select e.id,
    jsonb_build_object('title', e.title, 'fields', e.fields, 'content', e.content,
      'content_text', e.content_text, 'raw_text', e.raw_text),
    'user', 'restore'
  from public.entries as e
  where e.id = v_version.entry_id and e.deleted_at is null;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;

  update public.entries
  set title = coalesce(v_version.snapshot ->> 'title', ''),
    fields = coalesce(v_version.snapshot -> 'fields', '{}'::jsonb),
    content = nullif(v_version.snapshot -> 'content', 'null'::jsonb),
    content_text = coalesce(v_version.snapshot ->> 'content_text', ''),
    raw_text = v_version.snapshot ->> 'raw_text'
  where id = v_version.entry_id;
end;
$$;

revoke execute on function public.restore_entry_version(uuid) from public, anon;
grant execute on function public.restore_entry_version(uuid) to authenticated;

-- The trash is emptied of what has been there 30 days, for every account: run by pg_cron, as the
-- owner of the tables. Deleting an entry deletes its versions, links and proposals with it.
create function private.purge_trash()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.entries
    where deleted_at is not null and deleted_at < now() - interval '30 days'
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke execute on function private.purge_trash() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule('purge-trash', '17 3 * * *', 'select private.purge_trash()');
