-- Step 5, lot 2: the formats of a space, and what start_training keeps of an exercise made by the
-- AI. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare');

select is(
  (select training_formats from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  '{}'::text[],
  'a space has no formats at first'
);

update public.spaces set training_formats = array['practical', 'mcq']
where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select is(
  (select training_formats from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001'),
  array['practical', 'mcq'],
  'its formats are kept in their order'
);

select throws_ok(
  $$update public.spaces set training_formats = array['dance']
    where id = 'aaaaaaaa-0000-4000-8000-000000000001'$$,
  '23514',
  null,
  'an unknown format is refused'
);

-- The guided creation.
create temp table ids (space uuid, training uuid) on commit drop;
grant all on ids to authenticated;
insert into ids (space) select public.create_space_with_types(
  '{"name": "Japonais", "training_formats": ["mcq", "dance", "flashcard", "mcq"]}'::jsonb);
select is(
  (select training_formats from public.spaces where id = (select space from ids)),
  array['mcq', 'flashcard'],
  'the guided creation keeps the known formats, each once'
);
insert into ids (space) select public.create_space_with_types('{"name": "Jeux"}'::jsonb);
select is(
  (select training_formats from public.spaces where name = 'Jeux'),
  '{}'::text[],
  'without formats, a new space has none'
);

-- A training made by the AI.
insert into ids (training) select public.start_training(
  'aaaaaaaa-0000-4000-8000-000000000001',
  'Défi : Changements d''accords',
  '{"format": "practical", "generator": "ai", "knowledge": "base_general", "difficulty": "medium", "other": "x"}'::jsonb,
  '{}'::uuid[],
  '[{"kind": "practical", "prompt": {"text": "Enchaîne Em7 → G 20 fois à 70 bpm."},
     "expected": {"answer": "20 fois sans t''arrêter"}, "rubric": "Sans s''arrêter",
     "citations": [{"entry_id": "aaaaaaaa-0000-4000-8000-000000000009", "label": "Leçon 3"}]},
    {"kind": "mcq", "prompt": {"text": "?", "choices": ["a", "b"]}, "expected": {"choice": 1},
     "citations": "not a list"}]'::jsonb);

select is(
  (select fields from public.entries where id = (select training from ids where training is not null)),
  '{"format": "practical", "generator": "ai", "knowledge": "base_general", "difficulty": "medium", "status": "in_progress"}'::jsonb,
  'the difficulty is kept with the other fields'
);
select is(
  (select citations from public.training_items
   where training_id = (select training from ids where training is not null) and position = 1),
  '[{"entry_id": "aaaaaaaa-0000-4000-8000-000000000009", "label": "Leçon 3"}]'::jsonb,
  'the citations of an exercise are kept'
);
select is(
  (select citations from public.training_items
   where training_id = (select training from ids where training is not null) and position = 2),
  '[]'::jsonb,
  'citations that are not a list read as none'
);

select * from finish();
rollback;
