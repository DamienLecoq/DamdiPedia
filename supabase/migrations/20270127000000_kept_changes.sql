-- Step 13, lot 2: checking and moving without a network. A thing to know checked, the level of a
-- skill, a card moved in a columns view or a tier list are kept on the device first, then sent:
-- - the changes of an entry's fields (a level, a card moved in a columns view) as in lot 1, with
--   apply_kept_edit; it now takes the time they were made, so that the calendar puts them on their
--   day, not on the day the network came back;
-- - the things to know checked and the entries placed in tier lists in one go, with
--   apply_kept_changes. What no longer exists is passed over: a gesture never fails for it.
-- A field a rule of its type changed meanwhile (« compétence travaillée → En cours ») is no longer
-- a conflict with the user's own choice: nobody chose otherwise.

-- The time a change was made, as the device tells it: null when it cannot be (a clock that is
-- wrong, a change of several months ago), and the change is then dated from now.
create function private.made_at(p_at timestamptz)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select p_at where p_at between now() - interval '60 days' and now();
$$;

revoke execute on function private.made_at(timestamptz) from public;
grant execute on function private.made_at(timestamptz) to authenticated, service_role;

-- As before (20270126000000_calendar.sql), with the time of a change made earlier, without a
-- network (damdipedia.changed_at, set by the functions below for their transaction). Never before
-- the last change of the entry: its changes stay in the order they were applied, which is what
-- reading a period and undoing a change rely on.
create or replace function private.keep_entry_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type public.entry_types;
  v_undone boolean := false;
  v_session_id uuid;
  -- Not now(): two changes of one transaction keep their order.
  v_at timestamptz := clock_timestamp();
  v_made_at text := coalesce(current_setting('damdipedia.changed_at', true), '');
begin
  -- A backup brings back its own rows (import_backup).
  if coalesce(current_setting('damdipedia.automations', true), '') = 'off' then
    return null;
  end if;
  select * into v_type from public.entry_types where id = new.type_id;
  if not found or cardinality(private.tracked_fields(v_type)) = 0 then
    return null;
  end if;

  if v_made_at <> '' then
    select greatest(v_made_at::timestamptz, max(c.created_at) + interval '1 microsecond')
    into v_at
    from public.entry_changes as c
    where c.entry_id = new.id;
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
    v_undone, v_session_id, v_at);
  return null;
end;
$$;

-- Whether a rule of its type, and nothing else since, took a field of an entry from one value to
-- another: the rule kept the state before (run_automations), and every state kept after it holds
-- the value it gave. The change that follows a rule's always keeps one (keep_entry_version).
create function private.changed_by_rule(p_entry_id uuid, p_key text, p_from jsonb, p_to jsonb)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from public.entry_versions as v
    where v.entry_id = p_entry_id
      and v.reason = 'automation'
      and (v.snapshot -> 'fields' -> p_key) is not distinct from p_from
      and not exists (
        select 1 from public.entry_versions as later
        where later.entry_id = p_entry_id
          and later.created_at > v.created_at
          and (later.snapshot -> 'fields' -> p_key) is distinct from p_to
      )
  );
$$;

revoke execute on function private.changed_by_rule(uuid, text, jsonb, jsonb) from public;
grant execute on function private.changed_by_rule(uuid, text, jsonb, jsonb)
  to authenticated, service_role;

-- The changes of an entry -------------------------------------------------------------------------
-- As before (20270125000000_kept_edits.sql), with the time they were made. An app not updated yet
-- calls it without that time.

drop function public.apply_kept_edit(uuid, jsonb, jsonb);

create function public.apply_kept_edit(
  p_id uuid,
  p_base jsonb,
  p_patch jsonb,
  p_at timestamptz default null
)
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
        and (v_entry.fields -> v_key) is distinct from (v_local_fields -> v_key)
        and not private.changed_by_rule(
          p_id, v_key, v_base_fields -> v_key, v_entry.fields -> v_key) then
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

  perform set_config('damdipedia.changed_at', coalesce(private.made_at(p_at)::text, ''), true);
  update public.entries
  set title = case when p_patch ? 'title' then coalesce(p_patch ->> 'title', '') else title end,
    fields = v_fields,
    content = case when p_patch ? 'content' then nullif(p_patch -> 'content', 'null'::jsonb)
      else content end,
    content_text = case when p_patch ? 'content_text' then coalesce(p_patch ->> 'content_text', '')
      else content_text end
  where id = p_id;
  perform set_config('damdipedia.changed_at', '', true);

  -- The rules of its type ran after the change: what they left.
  select fields into v_fields from public.entries where id = p_id;
  return jsonb_build_object('conflict', v_conflict, 'fields', v_fields);
end;
$$;

revoke execute on function public.apply_kept_edit(uuid, jsonb, jsonb, timestamptz) from public, anon;
grant execute on function public.apply_kept_edit(uuid, jsonb, jsonb, timestamptz) to authenticated;

-- The things to know checked, the entries placed --------------------------------------------------
-- p_checks: [{ id, done, at }], a thing to know checked or not, and when.
-- p_places: [{ view_id, entry_id, tier, rank }], an entry in a tier list, without a tier when it
-- waits again under the tiers.

create function public.apply_kept_changes(
  p_checks jsonb default '[]'::jsonb,
  p_places jsonb default '[]'::jsonb
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_check record;
  v_place record;
begin
  -- In the order they were made: the rules they set off follow it.
  for v_check in
    select c.id, c.done, private.made_at(c.at) as at
    from jsonb_to_recordset(coalesce(p_checks, '[]'::jsonb))
      as c (id uuid, done boolean, at timestamptz)
    where c.done is not null
    order by c.at, c.id
  loop
    perform set_config('damdipedia.changed_at', coalesce(v_check.at::text, ''), true);
    update public.skill_items as i
    set done = v_check.done,
      done_at = case when v_check.done then coalesce(v_check.at, now()) end
    where i.id = v_check.id
      and i.done is distinct from v_check.done
      -- Checked elsewhere since then: an older gesture does not undo it. The clocks of two
      -- devices, or of a device and the base, may differ by a few minutes.
      and (v_check.done or i.done_at is null
        or i.done_at <= coalesce(v_check.at, now()) + interval '5 minutes');
  end loop;
  perform set_config('damdipedia.changed_at', '', true);

  for v_place in
    select p.view_id, p.entry_id, nullif(p.tier, '') as tier, coalesce(p.rank, 0) as rank
    from jsonb_to_recordset(coalesce(p_places, '[]'::jsonb))
      as p (view_id uuid, entry_id uuid, tier text, rank double precision)
  loop
    if v_place.tier is null then
      delete from public.tierlist_placements as t
      where t.view_id = v_place.view_id and t.entry_id = v_place.entry_id;
    else
      insert into public.tierlist_placements (view_id, entry_id, tier, rank)
      select v.id, e.id, v_place.tier, v_place.rank
      from public.views as v
      cross join public.entries as e
      where v.id = v_place.view_id and v.layout = 'tierlist' and e.id = v_place.entry_id
      on conflict (view_id, entry_id) do update set tier = excluded.tier, rank = excluded.rank;
    end if;
  end loop;
end;
$$;

revoke execute on function public.apply_kept_changes(jsonb, jsonb) from public, anon;
grant execute on function public.apply_kept_changes(jsonb, jsonb) to authenticated;
