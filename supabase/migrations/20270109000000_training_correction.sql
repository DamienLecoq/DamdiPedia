-- DamdiPedia v2, step 5 lot 3: the correction by the AI (spec 6.6, point 5; 8.10).
--
-- An open exercise (translation, open question, code, explanation, writing by hand) is answered by
-- keyboard or on paper: its answer is kept without a result, then the AI corrects them all at the
-- end, in one call, photos of the paper included. correct_training keeps what it said, in one go.

-- p_corrections: [{ item_id, result, feedback, read, file_id }], as the Worker checked them. Only
-- the exercises of that training still waiting for a result take one; what the AI read on a photo
-- joins the answer, and the photo becomes the answer's file. Returns how many were corrected.
create function public.correct_training(p_training_id uuid, p_corrections jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fields jsonb;
  v_count integer;
begin
  select e.fields into v_fields
  from public.entries as e
  join public.entry_types as t on t.id = e.type_id
  where e.id = p_training_id and t.system_kind = 'training' and e.deleted_at is null
  for update of e;
  if not found then
    raise exception 'Training not found' using errcode = 'P0002';
  end if;
  if v_fields ->> 'status' = 'done' then
    raise exception 'This training is finished' using errcode = '23514', hint = 'training_done';
  end if;
  if jsonb_typeof(p_corrections) is distinct from 'array' then
    raise exception 'The corrections are a list' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_corrections) as c
    where jsonb_typeof(c) <> 'object'
      or coalesce(c ->> 'result', '') not in ('correct', 'partial', 'wrong', 'skipped')
      or coalesce(c ->> 'item_id', '') !~* '^[0-9a-f-]{36}$'
      or (c ->> 'file_id' is not null and (c ->> 'file_id') !~* '^[0-9a-f-]{36}$')
  ) then
    raise exception 'A correction gives an exercise and a result' using errcode = '22023';
  end if;

  with given as (
    select distinct on ((c ->> 'item_id')::uuid)
      (c ->> 'item_id')::uuid as item_id,
      c ->> 'result' as result,
      left(nullif(btrim(c ->> 'feedback'), ''), 4000) as feedback,
      left(nullif(btrim(c ->> 'read'), ''), 4000) as read,
      (c ->> 'file_id')::uuid as file_id
    from jsonb_array_elements(p_corrections) as c
  )
  update public.training_items as i
  set
    result = g.result,
    feedback = g.feedback,
    answer = case when g.read is null then i.answer
      else coalesce(i.answer, '{}'::jsonb) || jsonb_build_object('read', g.read) end,
    -- A file of the training only: RLS and the foreign key keep it the caller's own.
    answer_file_id = coalesce(
      (select f.id from public.files as f where f.id = g.file_id and f.entry_id = p_training_id),
      i.answer_file_id)
  from given as g
  where i.id = g.item_id and i.training_id = p_training_id and i.result is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.correct_training(uuid, jsonb) from public, anon;
grant execute on function public.correct_training(uuid, jsonb) to authenticated;
