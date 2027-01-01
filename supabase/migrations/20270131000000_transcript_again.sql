-- DamdiPedia v2, lot added to step 4: a transcript made again keeps what leads to it (spec 8.8).
--
-- The things to know and the exercises lead to a moment of a transcript by its time. Made again by
-- a model that tells the times right, its sentences are elsewhere: replace_transcript takes the new
-- lines at once, and moves each of these times with its sentence. The app says where each old line
-- is in the new ones (followLines, packages/shared).

-- As before (20270112000000_training_file_removed.sql), and where its citations lead can change on
-- a finished training, or be written as it was: the exercise, its answer and its result stay.
create or replace function private.check_training_item()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.training_id is distinct from old.training_id then
    if not exists (
      select 1 from public.entries as e
      join public.entry_types as t on t.id = e.type_id
      where e.id = new.training_id and t.system_kind = 'training'
    ) then
      raise exception 'Exercises belong to a training' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE'
    and not (
      -- Only the photo goes: what its file's foreign key does when the file is removed.
      old.answer_file_id is not null and new.answer_file_id is null
      and to_jsonb(new) - 'answer_file_id' - 'updated_at'
        = to_jsonb(old) - 'answer_file_id' - 'updated_at'
    )
    and not (
      -- Only its citations move: a transcript was made again.
      to_jsonb(new) - 'citations' - 'updated_at' = to_jsonb(old) - 'citations' - 'updated_at'
    )
    and exists (
      select 1 from public.entries as e
      where e.id = old.training_id and e.fields ->> 'status' = 'done'
    ) then
    raise exception 'This training is finished' using errcode = '23514', hint = 'training_done';
  end if;
  if new.result is not null and (tg_op = 'INSERT' or old.result is null) then
    new.answered_at := coalesce(new.answered_at, now());
  elsif new.result is null then
    new.answered_at := null;
  end if;
  return new;
end;
$$;

-- 754 → « 12:34 », 3723 → « 1:02:03 »: as the app writes a moment (formatClock).
create function private.clock(p_seconds double precision)
returns text
language sql
immutable
security invoker
set search_path = ''
as $$
  select case when s >= 3600 then s / 3600 || ':' || lpad((s % 3600 / 60)::text, 2, '0')
      else (s / 60)::text end || ':' || lpad((s % 60)::text, 2, '0')
  from (select greatest(floor(p_seconds), 0)::integer as s) as whole;
$$;

-- Where a moment goes: with the line it falls in, the last one that begins at or before it. A
-- thing to know keeps whole seconds: the line that begins within that second is the one.
create function private.moved_moment(p_at double precision, p_moves jsonb)
returns double precision
language sql
immutable
security invoker
set search_path = ''
as $$
  select coalesce((
    select (m.value ->> 'to_s')::double precision
    from jsonb_array_elements(p_moves) with ordinality as m
    where floor((m.value ->> 'from_s')::double precision) <= p_at
    order by (m.value ->> 'from_s')::double precision desc, m.ordinality desc
    limit 1
  ), p_at);
$$;

revoke execute on function private.clock(double precision) from public;
revoke execute on function private.moved_moment(double precision, jsonb) from public;
grant execute on function private.clock(double precision) to authenticated, service_role;
grant execute on function private.moved_moment(double precision, jsonb) to authenticated, service_role;

-- The whole of a transcript, again. p_moves: where each line of the old one is said in the new one,
-- [{"from_s": 200, "to_s": 171.5}, …]. Returns how many segments it has.
create function public.replace_transcript(
  p_transcript_id uuid,
  p_segments jsonb,
  p_language text,
  p_exact_times boolean,
  p_moves jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_transcript public.transcripts;
  v_alone boolean;
  v_saved integer;
  v_resources jsonb;
begin
  if jsonb_typeof(p_moves) is distinct from 'array' then
    raise exception 'The moves are a list' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_moves) as m
    where jsonb_typeof(m.value -> 'from_s') is distinct from 'number'
      or jsonb_typeof(m.value -> 'to_s') is distinct from 'number'
  ) then
    raise exception 'A move goes from a time to another' using errcode = '22023';
  end if;
  -- The owner's rights apply: another account's transcript is not found.
  select * into v_transcript from public.transcripts where id = p_transcript_id for update;
  if not found then
    raise exception 'transcript not found' using errcode = 'P0002';
  end if;

  v_saved := public.save_transcript_part(
    p_transcript_id, 0, p_segments, v_transcript.duration_s, true, p_language, p_exact_times
  );

  -- The things to know: each leads once to a moment, two that meet become one.
  with gone as (
    delete from public.skill_item_resources as r
    where r.transcript_id = p_transcript_id and r.start_s is not null
    returning r.*
  )
  select jsonb_agg(
    to_jsonb(gone) || jsonb_build_object(
      'start_s', floor(greatest(private.moved_moment(gone.start_s, p_moves), 0))::integer
    )
    order by gone.item_id, gone.position, gone.id
  )
  into v_resources
  from gone;
  insert into public.skill_item_resources
  select r.*
  from jsonb_populate_recordset(
    null::public.skill_item_resources, coalesce(v_resources, '[]'::jsonb)
  ) as r
  on conflict do nothing;

  -- The exercises: those made before 2027 name the entry and the time only, and the app then looks
  -- in its only transcript.
  v_alone := not exists (
    select 1 from public.transcripts as t
    where t.entry_id = v_transcript.entry_id and t.id <> p_transcript_id
  );
  update public.training_items as i
  set citations = (
    select jsonb_agg(
      case when jsonb_typeof(c.value -> 'start_s') = 'number'
        and c.value ->> 'entry_id' = v_transcript.entry_id::text
        and (v_alone or c.value ->> 'transcript_id' = p_transcript_id::text)
      then (
        select c.value || jsonb_build_object(
          'transcript_id', p_transcript_id,
          'start_s', moved.at,
          'label', regexp_replace(
            c.value ->> 'label', '[0-9]+(:[0-9]{2}){1,2}$', private.clock(moved.at)
          )
        )
        from (
          select greatest(
            private.moved_moment((c.value ->> 'start_s')::double precision, p_moves), 0
          ) as at
        ) as moved
      )
      else c.value end
      order by c.ordinality
    )
    from jsonb_array_elements(i.citations) with ordinality as c
  )
  where i.citations @> jsonb_build_array(
    jsonb_build_object('entry_id', v_transcript.entry_id)
  );
  return v_saved;
end;
$$;

revoke execute on function public.replace_transcript(uuid, jsonb, text, boolean, jsonb)
  from public, anon;
grant execute on function public.replace_transcript(uuid, jsonb, text, boolean, jsonb)
  to authenticated;
