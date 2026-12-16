-- DamdiPedia v2, step 3 lot 2: prerequisites, the tree and the path of a space, goals (spec 6.4,
-- 14). The links are those of any entry (relations, made with link_entries, which refuses a loop):
-- - A prerequisite_of B: A comes before B;
-- - A part_of B: A is a part of the skill B, shown under it;
-- - a goal related_to a skill: the skill serves the goal.
-- What this adds: the links between skills and goals in one read, and the day each skill was last
-- worked on, for the bubble « Tu en es là » of the path.

-- Every skill as before, with the moment it was last worked on: a thing to know checked, its level
-- chosen, or a piece of evidence linked to it.
drop function public.list_skills();

create function public.list_skills()
returns table (
  id uuid,
  title text,
  fields jsonb,
  space_ids uuid[],
  items_done integer,
  items_total integer,
  evidence_count integer,
  last_worked_at timestamptz,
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
    greatest(
      (select max(i.done_at) from public.skill_items as i where i.skill_id = e.id),
      (select max(r.created_at) from public.relations as r
       join public.entries as p on p.id = r.from_id and p.deleted_at is null
       where r.to_id = e.id and r.kind = 'evidence_for'),
      case when e.fields ->> 'level_set_at' ~ '^\d{4}-\d{2}-\d{2}$'
        then (e.fields ->> 'level_set_at')::date::timestamptz end
    ),
    e.created_at,
    e.updated_at
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where t.system_kind = 'skill' and e.deleted_at is null
  order by e.created_at, e.id;
$$;

revoke execute on function public.list_skills() from public, anon;
grant execute on function public.list_skills() to authenticated;

-- Every goal outside the trash, the first created first, with its spaces.
create function public.list_goals()
returns table (
  id uuid,
  title text,
  fields jsonb,
  space_ids uuid[],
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
    e.created_at,
    e.updated_at
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where t.system_kind = 'goal' and e.deleted_at is null
  order by e.created_at, e.id;
$$;

revoke execute on function public.list_goals() from public, anon;
grant execute on function public.list_goals() to authenticated;

-- The links between skills and goals outside the trash: prerequisites, parts, goals served.
create function public.skill_links()
returns table (id uuid, from_id uuid, to_id uuid, kind text)
language sql
stable
security invoker
set search_path = ''
as $$
  select r.id, r.from_id, r.to_id, r.kind
  from public.relations as r
  join public.entries as a on a.id = r.from_id and a.deleted_at is null
  join public.entry_types as ta on ta.id = a.type_id
  join public.entries as b on b.id = r.to_id and b.deleted_at is null
  join public.entry_types as tb on tb.id = b.type_id
  where r.kind in ('prerequisite_of', 'part_of', 'related_to')
    and ta.system_kind in ('skill', 'goal')
    and tb.system_kind in ('skill', 'goal')
  order by r.created_at, r.id;
$$;

revoke execute on function public.skill_links() from public, anon;
grant execute on function public.skill_links() to authenticated;
