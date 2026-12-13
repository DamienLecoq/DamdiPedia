-- DamdiPedia v2, step 1: an entry belongs to at least one space (spec 5, "Appartenance").
-- create_entry and set_entry_spaces write an entry and its spaces in a single transaction. They
-- run with the caller's rights: RLS and the composite foreign keys still decide what the caller may
-- touch. A deferred constraint trigger keeps the rule for every other path (deleting a space,
-- removing a link directly). Breaking the rule raises a check_violation (23514) with the hint
-- 'needs_a_space': the app tells it apart from the CHECK constraints of the tables by that hint.

create function public.create_entry(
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
  if coalesce(cardinality(p_space_ids), 0) = 0 then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;

  insert into public.entries (type_id, title, fields)
  values (p_type_id, coalesce(p_title, ''), coalesce(p_fields, '{}'::jsonb))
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

create function public.set_entry_spaces(p_entry_id uuid, p_space_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if coalesce(cardinality(p_space_ids), 0) = 0 then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;
  if not exists (select 1 from public.entries where id = p_entry_id) then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;

  -- Add before removing: the entry never goes through a moment without a space.
  insert into public.entry_spaces (entry_id, space_id)
  select distinct p_entry_id, space_id from unnest(p_space_ids) as space_id
  on conflict (entry_id, space_id) do nothing;

  delete from public.entry_spaces
  where entry_id = p_entry_id and space_id <> all (p_space_ids);
end;
$$;

revoke execute on function public.create_entry(uuid, uuid[], text, jsonb) from public, anon;
revoke execute on function public.set_entry_spaces(uuid, uuid[]) from public, anon;
grant execute on function public.create_entry(uuid, uuid[], text, jsonb) to authenticated;
grant execute on function public.set_entry_spaces(uuid, uuid[]) to authenticated;

-- Checked at commit, so that a link can be replaced within a transaction. Security definer: the
-- check must also run when Supabase Auth deletes an account and the deletion cascades here.
create function public.check_entry_keeps_a_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.entries where id = old.entry_id)
    and not exists (select 1 from public.entry_spaces where entry_id = old.entry_id) then
    raise exception 'An entry belongs to at least one space'
      using errcode = '23514', hint = 'needs_a_space';
  end if;
  return null;
end;
$$;

revoke execute on function public.check_entry_keeps_a_space() from public, anon, authenticated;

create constraint trigger entry_spaces_keep_one
  after delete on public.entry_spaces
  deferrable initially deferred
  for each row execute function public.check_entry_keeps_a_space();
