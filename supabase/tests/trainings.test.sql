-- Step 5, lot 1: a training, its exercises, its end (a session) and its review (evidence, things
-- to know checked). Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(20);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
select public.create_entry(
  (select id from public.entry_types where system_kind = 'skill'),
  array['aaaaaaaa-0000-4000-8000-000000000001']::uuid[], 'Katakana', '{"level": 0}'::jsonb);
insert into public.skill_items (id, skill_id, label, position)
  select 'aaaaaaaa-0000-4000-8000-0000000000a1'::uuid, id, 'ア', 1 from public.entries where title = 'Katakana'
  union all
  select 'aaaaaaaa-0000-4000-8000-0000000000a2', id, 'カ', 2 from public.entries where title = 'Katakana';

select is(
  (select f -> 'unit' from public.entry_types as t, jsonb_array_elements(t.fields) as f
   where t.system_kind = 'training' and f ->> 'key' = 'score'),
  '"%"'::jsonb,
  'the score of a training is a percentage'
);

-- Starting.
create temp table ids (training uuid, session uuid) on commit drop;
grant all on ids to authenticated;
insert into ids (training) select public.start_training(
  'aaaaaaaa-0000-4000-8000-000000000001',
  'Reconnaissance : Katakana',
  '{"format": "recognition", "generator": "local", "knowledge": "base", "status": "done", "score": 100}'::jsonb,
  array[(select id from public.entries where title = 'Katakana')],
  '[
    {"kind": "recognition", "prompt": {"text": "ア"}, "expected": {"answers": ["a"]},
     "targets": ["aaaaaaaa-0000-4000-8000-0000000000a1"]},
    {"kind": "recognition", "prompt": {"text": "カ"}, "expected": {"answers": ["ka"]},
     "targets": ["aaaaaaaa-0000-4000-8000-0000000000a2"]},
    {"kind": "recognition", "prompt": {"text": "サ"}, "expected": {"answers": ["sa"]}}
  ]'::jsonb);

select is(
  (select fields from public.entries where id = (select training from ids)),
  '{"format": "recognition", "generator": "local", "knowledge": "base", "status": "in_progress"}'::jsonb,
  'a training starts in progress, with the fields it may be given'
);
select is(
  (select array_agg(space_id) from public.entry_spaces where entry_id = (select training from ids)),
  array['aaaaaaaa-0000-4000-8000-000000000001']::uuid[],
  'it is in the space given'
);
select is(
  (select count(*)::integer from public.relations
   where from_id = (select training from ids) and kind = 'mentions'
     and to_id = (select id from public.entries where title = 'Katakana')),
  1,
  'it mentions the skill it aims at'
);
select results_eq(
  $$ select position, kind, prompt ->> 'text', targets from public.training_items
     where training_id = (select training from ids) order by position $$,
  $$ values (1, 'recognition'::text, 'ア'::text, '["aaaaaaaa-0000-4000-8000-0000000000a1"]'::jsonb),
            (2, 'recognition', 'カ', '["aaaaaaaa-0000-4000-8000-0000000000a2"]'::jsonb),
            (3, 'recognition', 'サ', '[]'::jsonb) $$,
  'its exercises, in order'
);
select throws_ok(
  $$ select public.start_training('aaaaaaaa-0000-4000-8000-000000000001', 'Vide', '{}'::jsonb,
       '{}'::uuid[], '[]'::jsonb) $$,
  '22023', null, 'a training holds at least one exercise'
);
select throws_ok(
  $$ insert into public.training_items (training_id, position, kind, prompt)
     select id, 9, 'recognition', '{"text": "x"}'::jsonb from public.entries where title = 'Katakana' $$,
  '23514', null, 'only a training has exercises'
);

-- Answering.
update public.training_items set answer = '{"text": "a"}', result = 'correct'
  where training_id = (select training from ids) and position = 1;
update public.training_items set answer = '{"text": "ta"}', result = 'wrong'
  where training_id = (select training from ids) and position = 2;
select isnt(
  (select answered_at from public.training_items
   where training_id = (select training from ids) and position = 1),
  null,
  'an answer keeps its time'
);

-- Finishing.
update ids set session = public.finish_training((select training from ids), '2026-12-21', 4);
select is(
  (select result from public.training_items
   where training_id = (select training from ids) and position = 3),
  'skipped',
  'an exercise left counts as skipped'
);
select is(
  (select fields - 'session_id' from public.entries where id = (select training from ids)),
  '{"format": "recognition", "generator": "local", "knowledge": "base", "status": "done", "score": 33}'::jsonb,
  'the training is done, with its score in percent'
);
select is(
  (select fields ->> 'session_id' from public.entries where id = (select training from ids)),
  (select session::text from ids),
  'it keeps its session'
);
select is(
  (select fields from public.entries where id = (select session from ids)),
  '{"date": "2026-12-21", "duration_min": 4}'::jsonb,
  'the session is of the day given, with its duration'
);
select is(
  (select content_text from public.entries where id = (select session from ids)),
  'Entraînement Reconnaissance : Katakana : 1 sur 3 juste.',
  'the session tells the score'
);
select is(
  (select count(*)::integer from public.relations
   where from_id = (select session from ids) and to_id = (select training from ids)
     and kind = 'mentions'),
  1,
  'the session mentions the training'
);
select throws_ok(
  $$ select public.finish_training((select training from ids), '2026-12-21', 4) $$,
  '23514', null, 'a training finishes once'
);
select throws_ok(
  $$ update public.training_items set result = 'correct'
     where training_id = (select training from ids) and position = 2 $$,
  '23514', null, 'the exercises of a finished training stay as they were'
);

-- The review.
select public.review_training(
  (select training from ids),
  array[(select id from public.entries where title = 'Katakana')],
  array['aaaaaaaa-0000-4000-8000-0000000000a1']::uuid[]);
select is(
  (select note from public.relations
   where from_id = (select session from ids) and kind = 'evidence_for'
     and to_id = (select id from public.entries where title = 'Katakana')),
  'Entraînement : 1 sur 3 juste.',
  'the session proves the skill, with the score as its note'
);
select results_eq(
  $$ select label, done, evidence_entry_id = (select session from ids) from public.skill_items
     order by position $$,
  $$ values ('ア'::text, true, true), ('カ', false, null::boolean) $$,
  'the thing to know kept is checked, the session as its evidence'
);
select throws_ok(
  $$ select public.review_training((select training from ids), '{}'::uuid[], '{}'::uuid[]) $$,
  '23514', null, 'a review is kept once'
);

-- Account B sees nothing of it.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is(
  (select count(*)::integer from public.training_items),
  0,
  'another account sees none of the exercises'
);

select * from finish();
rollback;
