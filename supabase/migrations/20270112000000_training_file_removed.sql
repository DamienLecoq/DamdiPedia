-- DamdiPedia v2: a photo kept as the answer of a finished training can still be removed.
--
-- A finished training does not change (step 5, lot 1). But removing the photo of an answer (a file
-- of the training, or the whole account's data) clears answer_file_id through its foreign key: that
-- update was refused, and so was the removal. Clearing the file alone is now let through.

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
