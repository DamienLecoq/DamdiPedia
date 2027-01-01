-- DamdiPedia v2, lot added to step 4: a video opens at the right moment (spec 8.8).
--
-- Not every model tells well when a sentence is said: the fast one is late by a few seconds, at
-- times by a minute. A transcript now says whether all its times come from a model that tells them
-- right (exact_times); null when nobody knows, as for those made before. The app offers to
-- transcribe the others again. import_backup reads the columns of each table: it takes the new one
-- as it is, and an older backup leaves it null.

alter table public.transcripts add column exact_times boolean;
grant update (exact_times) on public.transcripts to authenticated;

-- As before (20270103000000_transcripts.sql), and p_exact_times says it of the chunk saved: the
-- first chunk decides, each one after can only take it back. An app not updated yet does not say.
drop function public.save_transcript_part(
  uuid, double precision, jsonb, double precision, boolean, text
);

create function public.save_transcript_part(
  p_transcript_id uuid,
  p_from_s double precision,
  p_segments jsonb,
  p_done_s double precision,
  p_last boolean,
  p_language text default null,
  p_exact_times boolean default null
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_saved integer;
begin
  if p_from_s is null or p_from_s < 0 or p_done_s is null or p_done_s < p_from_s then
    raise exception 'invalid times' using errcode = '22023';
  end if;
  if jsonb_typeof(p_segments) is distinct from 'array' then
    raise exception 'The segments are a list' using errcode = '22023';
  end if;
  -- The owner's rights apply: another account's transcript is not found.
  perform 1 from public.transcripts where id = p_transcript_id for update;
  if not found then
    raise exception 'transcript not found' using errcode = 'P0002';
  end if;

  delete from public.transcript_segments
  where transcript_id = p_transcript_id and start_s >= p_from_s;
  insert into public.transcript_segments (transcript_id, start_s, end_s, "text")
  select p_transcript_id, s.start_s, greatest(s.end_s, s.start_s), left(btrim(s.segment_text), 5000)
  from (
    select (x.value ->> 'start_s')::double precision as start_s,
      (x.value ->> 'end_s')::double precision as end_s,
      x.value ->> 'text' as segment_text
    from jsonb_array_elements(p_segments) as x
    where jsonb_typeof(x.value -> 'start_s') = 'number'
      and jsonb_typeof(x.value -> 'end_s') = 'number'
      and jsonb_typeof(x.value -> 'text') = 'string'
  ) as s
  where s.start_s >= p_from_s and btrim(s.segment_text) <> '';
  get diagnostics v_saved = row_count;

  update public.transcripts
  set done_s = p_done_s,
    status = case when p_last then 'done' else 'pending' end,
    language = coalesce(language, nullif(left(btrim(coalesce(p_language, '')), 20), '')),
    exact_times = case when p_from_s = 0 then p_exact_times else exact_times and p_exact_times end
  where id = p_transcript_id;
  return v_saved;
end;
$$;

revoke execute on function public.save_transcript_part(
  uuid, double precision, jsonb, double precision, boolean, text, boolean
) from public, anon;
grant execute on function public.save_transcript_part(
  uuid, double precision, jsonb, double precision, boolean, text, boolean
) to authenticated;
