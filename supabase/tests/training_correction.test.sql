-- Step 5, lot 3: answers waiting for the AI, then its correction kept in one go. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');

create temp table ids (training uuid, other uuid) on commit drop;
grant all on ids to authenticated;
insert into ids (training) select public.start_training(
  'aaaaaaaa-0000-4000-8000-000000000001',
  'Phrases à traduire',
  '{"format": "translation", "generator": "ai", "knowledge": "base"}'::jsonb,
  '{}'::uuid[],
  '[
    {"kind": "translation", "prompt": {"text": "Traduis : je suis étudiant."}, "expected": {"answer": "わたしはがくせいです"}, "rubric": "は et です", "targets": []},
    {"kind": "translation", "prompt": {"text": "Traduis : c''est un chat."}, "expected": {"answer": "ねこです"}, "targets": []},
    {"kind": "handwriting", "prompt": {"text": "Écris en hiragana : sakura"}, "expected": {"answer": "さくら"}, "targets": []},
    {"kind": "open", "prompt": {"text": "À quoi sert は ?"}, "expected": {"answer": "Le thème"}, "targets": []}
  ]'::jsonb);

-- A photo of the paper, a file of the training; another of another entry.
insert into public.files (id, entry_id, bucket, path, name, mime, size_bytes, kind)
select 'aaaaaaaa-0000-4000-8000-0000000000f1', training, 'files',
  '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f1', 'feuille.jpg',
  'image/jpeg', 1000, 'image'
from ids;

-- Answers waiting for the AI: typed, or on paper.
update public.training_items set answer = '{"text": "watashi wa gakusei desu"}'
where training_id = (select training from ids) and position = 1;
update public.training_items set answer = '{"text": "", "paper": true}'
where training_id = (select training from ids) and position = 3;
select is(
  (select count(*)::integer from public.training_items
   where training_id = (select training from ids) and answer is not null and result is null
     and answered_at is null),
  2,
  'an answer may wait for its correction, without a result'
);

select is(
  public.correct_training((select training from ids), (
    select jsonb_build_array(
      jsonb_build_object('item_id', (select id from public.training_items
        where training_id = (select training from ids) and position = 1),
        'result', 'partial', 'feedback', '  Il manque は.  ', 'read', null, 'file_id', null),
      jsonb_build_object('item_id', (select id from public.training_items
        where training_id = (select training from ids) and position = 3),
        'result', 'correct', 'feedback', 'Bien écrit.', 'read', 'さくら',
        'file_id', 'aaaaaaaa-0000-4000-8000-0000000000f1'),
      jsonb_build_object('item_id', (select id from public.training_items
        where training_id = (select training from ids) and position = 3),
        'result', 'wrong', 'feedback', 'Twice', 'read', null, 'file_id', null)
    ))),
  2,
  'correct_training corrects the exercises given, each once'
);

select is(
  (select result || ' / ' || feedback from public.training_items
   where training_id = (select training from ids) and position = 1),
  'partial / Il manque は.',
  'the result and the feedback are kept'
);
select is(
  (select answer from public.training_items
   where training_id = (select training from ids) and position = 1),
  '{"text": "watashi wa gakusei desu"}'::jsonb,
  'a typed answer stays as it was'
);
select is(
  (select answer ->> 'read' from public.training_items
   where training_id = (select training from ids) and position = 3),
  'さくら',
  'what the AI read on the photo joins the answer'
);
select is(
  (select answer_file_id from public.training_items
   where training_id = (select training from ids) and position = 3),
  'aaaaaaaa-0000-4000-8000-0000000000f1'::uuid,
  'the photo becomes the file of the answer'
);
select isnt(
  (select answered_at from public.training_items
   where training_id = (select training from ids) and position = 3),
  null,
  'a corrected answer has its time'
);

select is(
  public.correct_training((select training from ids), (
    select jsonb_build_array(jsonb_build_object('item_id', id, 'result', 'wrong',
      'feedback', 'Again', 'file_id', null))
    from public.training_items where training_id = (select training from ids) and position = 1)),
  0,
  'an exercise corrected already stays as it is'
);

select throws_ok(
  format($$select public.correct_training(%L, '[{"item_id": "x", "result": "correct"}]')$$,
    (select training from ids)),
  '22023',
  null,
  'a correction names an exercise'
);
select throws_ok(
  format($$select public.correct_training(%L, '[{"item_id": "aaaaaaaa-0000-4000-8000-000000000009", "result": "great"}]')$$,
    (select training from ids)),
  '22023',
  null,
  'a result is correct, partial, wrong or skipped'
);

-- Another account sees nothing of it.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select throws_ok(
  format($$select public.correct_training(%L, '[]')$$, (select training from ids)),
  'P0002',
  null,
  'another account cannot correct it'
);

-- Once finished, nothing changes.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
select public.finish_training((select training from ids), '2026-12-22', 10);
select throws_ok(
  format($$select public.correct_training(%L, '[]')$$, (select training from ids)),
  '23514',
  null,
  'a finished training is not corrected any more'
);

-- Its photo can still be removed: the answer keeps everything else.
select lives_ok(
  $$ delete from public.files where id = (
       select answer_file_id from public.training_items where answer_file_id is not null limit 1) $$,
  'the photo of an answer of a finished training can be removed'
);
select throws_ok(
  format($$update public.training_items set feedback = 'Autre' where training_id = %L$$,
    (select training from ids)),
  '23514',
  null,
  'the rest of a finished training still does not change'
);

select * from finish();
rollback;
