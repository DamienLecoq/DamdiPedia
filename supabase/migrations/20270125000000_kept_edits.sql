-- Step 13, lot 1: changing an entry without a network. The app keeps the changes made offline on
-- the device, with the entry as it was when they began (its title, fields and text: the base).
-- Back online, they are applied here in one go:
-- - a field changed offline takes its new value; a field changed only elsewhere keeps the other
--   value (an automation, Claude, another device);
-- - the title and the text changed offline replace those of the base, even if they changed
--   elsewhere meanwhile: then the state they replace is kept in the history first (reason
--   'offline'), and the app says so.
-- A field changed both here and elsewhere, to different values, counts as such a conflict too.

create function public.apply_kept_edit(p_id uuid, p_base jsonb, p_patch jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_entry public.entries;
  v_base_fields jsonb := coalesce(p_base -> 'fields', '{}'::jsonb);
  v_local_fields jsonb := p_patch -> 'fields';
  v_fields jsonb;
  v_key text;
  v_conflict boolean := false;
begin
  select * into v_entry from public.entries where id = p_id for update;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;

  -- The fields changed offline, one by one.
  v_fields := v_entry.fields;
  if jsonb_typeof(v_local_fields) = 'object' then
    for v_key in select jsonb_object_keys(v_base_fields || v_local_fields) loop
      continue when (v_local_fields -> v_key) is not distinct from (v_base_fields -> v_key);
      if (v_entry.fields -> v_key) is distinct from (v_base_fields -> v_key)
        and (v_entry.fields -> v_key) is distinct from (v_local_fields -> v_key) then
        v_conflict := true;
      end if;
      if v_local_fields ? v_key then
        v_fields := v_fields || jsonb_build_object(v_key, v_local_fields -> v_key);
      else
        v_fields := v_fields - v_key;
      end if;
    end loop;
  end if;

  if p_patch ? 'title'
    and v_entry.title is distinct from (p_base ->> 'title')
    and v_entry.title is distinct from (p_patch ->> 'title') then
    v_conflict := true;
  end if;
  if p_patch ? 'content'
    and v_entry.content is distinct from nullif(p_base -> 'content', 'null'::jsonb)
    and v_entry.content is distinct from nullif(p_patch -> 'content', 'null'::jsonb) then
    v_conflict := true;
  end if;

  -- What changed elsewhere stays in the history. Kept now, the change below keeps nothing more
  -- (private.keep_entry_version).
  if v_conflict then
    insert into public.entry_versions (owner_id, entry_id, snapshot, actor, reason)
    values (v_entry.owner_id, v_entry.id,
      jsonb_build_object('title', v_entry.title, 'fields', v_entry.fields,
        'content', v_entry.content, 'content_text', v_entry.content_text,
        'raw_text', v_entry.raw_text),
      'user', 'offline');
  end if;

  update public.entries
  set title = case when p_patch ? 'title' then coalesce(p_patch ->> 'title', '') else title end,
    fields = v_fields,
    content = case when p_patch ? 'content' then nullif(p_patch -> 'content', 'null'::jsonb)
      else content end,
    content_text = case when p_patch ? 'content_text' then coalesce(p_patch ->> 'content_text', '')
      else content_text end
  where id = p_id;

  -- The rules of its type ran after the change: what they left.
  select fields into v_fields from public.entries where id = p_id;
  return jsonb_build_object('conflict', v_conflict, 'fields', v_fields);
end;
$$;

revoke execute on function public.apply_kept_edit(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.apply_kept_edit(uuid, jsonb, jsonb) to authenticated;
