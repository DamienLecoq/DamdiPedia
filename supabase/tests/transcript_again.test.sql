-- Lot added to step 4: a transcript made again, and what led to its moments (exact_times,
-- replace_transcript). Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Leçon');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Leçon 1'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Leçon 2');
insert into public.transcripts (id, entry_id, name, source_kind, source_ref, duration_s) values
  ('aaaaaaaa-0000-4000-8000-0000000000a1', 'aaaaaaaa-0000-4000-8000-000000000011',
   'Leçon 1', 'youtube', 'aaaaaaaaaa1', 4000),
  ('aaaaaaaa-0000-4000-8000-0000000000a2', 'aaaaaaaa-0000-4000-8000-000000000012',
   'Leçon 2', 'youtube', 'aaaaaaaaaa2', 300);

-- Who tells the times right ------------------------------------------------------------------------

select is((select exact_times from public.transcripts where name = 'Leçon 1'), null,
  'Rien de transcrit : personne ne sait si les horaires sont justes');
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 0, '[]', 100, false, 'fr', true);
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 100, '[]', 200, false, 'fr', true);
select is((select exact_times from public.transcripts where name = 'Leçon 2'), true,
  'Chaque morceau vient d’un modèle qui dit juste');
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 200, '[]', 250, false, 'fr', false);
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 250, '[]', 300, true, 'fr', true);
select is((select exact_times from public.transcripts where name = 'Leçon 2'), false,
  'Un seul morceau moins juste suffit');
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 0, '[]', 300, true, 'fr', true);
select is((select exact_times from public.transcripts where name = 'Leçon 2'), true,
  'Repris du début, c’est le nouveau qui compte');
select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a2', 0, '[]', 300, true, 'fr');
select is((select exact_times from public.transcripts where name = 'Leçon 2'), null,
  'Une app pas encore à jour ne le dit pas');

-- A transcript made again --------------------------------------------------------------------------

select public.save_transcript_part('aaaaaaaa-0000-4000-8000-0000000000a1', 0, '[
  {"start_s": 0, "end_s": 5, "text": "Bonjour."},
  {"start_s": 60, "end_s": 70, "text": "Le matin, ohayo."},
  {"start_s": 75, "end_s": 80, "text": "Ohayo gozaimasu, plus poli."},
  {"start_s": 200, "end_s": 210, "text": "Le soir, konbanwa."},
  {"start_s": 3700, "end_s": 3720, "text": "À bientôt."}
]'::jsonb, 4000, true, 'fr', false);

select public.create_entry(
  (select id from public.entry_types where system_kind = 'skill'),
  array['aaaaaaaa-0000-4000-8000-000000000001']::uuid[], 'Salutations', '{"level": 0}'::jsonb);
insert into public.skill_items (id, skill_id, label, position)
  select 'aaaaaaaa-0000-4000-8000-0000000000b1'::uuid, id, 'Dire bonjour', 1
  from public.entries where title = 'Salutations';
insert into public.skill_item_resources (item_id, entry_id, transcript_id, start_s, position) values
  ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000011',
   'aaaaaaaa-0000-4000-8000-0000000000a1', 60, 0),
  ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000011',
   'aaaaaaaa-0000-4000-8000-0000000000a1', 75, 1),
  ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000011',
   'aaaaaaaa-0000-4000-8000-0000000000a1', 200, 2),
  -- The lesson itself, and a moment of another one: neither moves.
  ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000011', null, null, 3),
  ('aaaaaaaa-0000-4000-8000-0000000000b1', 'aaaaaaaa-0000-4000-8000-000000000012',
   'aaaaaaaa-0000-4000-8000-0000000000a2', 200, 4);

create temp table ids (going uuid, done uuid) on commit drop;
grant all on ids to authenticated;
insert into ids (going, done) select
  public.start_training('aaaaaaaa-0000-4000-8000-000000000001', 'En cours', '{"format": "mcq"}', '{}',
    '[{"kind": "flashcard", "prompt": {"text": "Le soir ?"}, "expected": {"answer": "konbanwa"},
       "citations": [
         {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1, 3:24",
          "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a1", "start_s": 204.5},
         {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1"},
         {"entry_id": "aaaaaaaa-0000-4000-8000-000000000012", "label": "Leçon 2, 3:20",
          "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a2", "start_s": 200}]},
      {"kind": "flashcard", "prompt": {"text": "Sans source"}, "expected": {"answer": "rien"}}]'::jsonb),
  public.start_training('aaaaaaaa-0000-4000-8000-000000000001', 'Finie', '{"format": "mcq"}', '{}',
    '[{"kind": "flashcard", "prompt": {"text": "La fin ?"}, "expected": {"answer": "à bientôt"},
       "citations": [{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011",
         "label": "Leçon 1, 1:01:40", "start_s": 3700}]},
      {"kind": "flashcard", "prompt": {"text": "Le début ?"}, "expected": {"answer": "bonjour"},
       "citations": [{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1, 0:00",
         "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a1", "start_s": 0}]},
      {"kind": "flashcard", "prompt": {"text": "En tout ?"}, "expected": {"answer": "une leçon"},
       "citations": [{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1"}]}]'::jsonb);
update public.entries set fields = fields || '{"status": "done"}' where id = (select done from ids);

select is(
  public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[
    {"start_s": 0, "end_s": 4, "text": "Bonjour."},
    {"start_s": 48.6, "end_s": 62, "text": "Le matin, ohayo. Ohayo gozaimasu, plus poli."},
    {"start_s": 171.5, "end_s": 180, "text": "Le soir, konbanwa."},
    {"start_s": 3599, "end_s": 3610, "text": "À bientôt."}
  ]'::jsonb, 'fr', true, '[
    {"from_s": 0, "to_s": 0}, {"from_s": 60, "to_s": 48.6}, {"from_s": 75, "to_s": 48.6},
    {"from_s": 200, "to_s": 171.5}, {"from_s": 3700, "to_s": 3599}
  ]'::jsonb),
  4, 'Les nouvelles lignes prennent la place des anciennes');
select results_eq(
  $$ select start_s from public.transcript_segments
     where transcript_id = 'aaaaaaaa-0000-4000-8000-0000000000a1' order by start_s $$,
  $$ values (0::double precision), (48.6), (171.5), (3599) $$, '… toutes à la fois');
select is(
  (select status || ' ' || done_s || ' ' || exact_times from public.transcripts where name = 'Leçon 1'),
  'done 4000 true', 'Elle est complète, et dit que ses horaires sont justes');

select results_eq(
  $$ select entry_id, transcript_id, start_s, position from public.skill_item_resources order by position $$,
  $$ values
    ('aaaaaaaa-0000-4000-8000-000000000011'::uuid, 'aaaaaaaa-0000-4000-8000-0000000000a1'::uuid, 48, 0),
    ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-0000000000a1', 171, 2),
    ('aaaaaaaa-0000-4000-8000-000000000011', null, null, 3),
    ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-0000000000a2', 200, 4) $$,
  'Une chose à savoir suit ses phrases ; deux moments devenus le même n’en font qu’un');

select is(
  (select citations from public.training_items where training_id = (select going from ids) and position = 1),
  '[{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1, 2:51",
     "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a1", "start_s": 171.5},
    {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1"},
    {"entry_id": "aaaaaaaa-0000-4000-8000-000000000012", "label": "Leçon 2, 3:20",
     "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a2", "start_s": 200}]'::jsonb,
  'La source d’un exercice suit sa phrase, et son nom dit le nouvel horaire');
select is(
  (select citations from public.training_items
   where training_id = (select done from ids) and position = 1),
  '[{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1, 59:59",
     "transcript_id": "aaaaaaaa-0000-4000-8000-0000000000a1", "start_s": 3599}]'::jsonb,
  'Dans un entraînement fini aussi, même quand il ne nommait pas la transcription');
select results_eq(
  $$ select citations #>> '{0,label}' from public.training_items
     where training_id = (select done from ids) and position > 1 order by position $$,
  $$ values ('Leçon 1, 0:00'), ('Leçon 1') $$,
  '… ce qui n’y bouge pas n’empêche rien : une phrase restée à sa place, la leçon sans son moment');
select is(private.clock(3723.9), '1:02:03', 'Un horaire au-delà d’une heure');
select is(
  private.moved_moment(385, '[{"from_s": 380.2, "to_s": 1}, {"from_s": 385.7, "to_s": 2}, {"from_s": 386, "to_s": 3}]'),
  2::double precision, 'Une seconde entière mène à la ligne qui commence dans cette seconde');

-- What stays refused -------------------------------------------------------------------------------

select throws_ok(
  $$ update public.training_items set citations = '[]', result = 'correct'
     where training_id = (select done from ids) $$,
  '23514', null, 'Un entraînement fini ne change pas autrement');
select throws_ok(
  $$ update public.training_items set expected = '{"answer": "autre"}'
     where training_id = (select done from ids) $$,
  '23514', null, '… ni ses réponses attendues');
select throws_ok(
  $$ select public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[]', 'fr', true, '{}') $$,
  '22023', null, 'Les déplacements sont une liste');
select throws_ok(
  $$ select public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[]', 'fr', true,
    '[{"from_s": 1, "to_s": "2"}]') $$,
  '22023', null, '… d’un horaire à un autre');

-- A second transcript on the entry: a source that does not say which one stays as it is.
insert into public.transcripts (id, entry_id, name, source_kind, duration_s) values
  ('aaaaaaaa-0000-4000-8000-0000000000a3', 'aaaaaaaa-0000-4000-8000-000000000011', 'cours.mp4', 'mp4', 60);
update public.training_items
  set citations = '[{"entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "label": "Leçon 1, 0:10", "start_s": 10}]'
  where training_id = (select going from ids) and position = 1;
select public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[]', 'fr', true,
  '[{"from_s": 0, "to_s": 5}]');
select is(
  (select citations -> 0 ->> 'label' from public.training_items
   where training_id = (select going from ids) and position = 1),
  'Leçon 1, 0:10', 'Deux transcriptions sur la fiche : une source qui ne dit pas laquelle ne bouge pas');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select throws_ok(
  $$ select public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[]', 'fr', true, '[]') $$,
  'P0002', null, 'Un autre compte ne la trouve pas');
set local role anon;
select throws_ok(
  $$ select public.replace_transcript('aaaaaaaa-0000-4000-8000-0000000000a1', '[]', 'fr', true, '[]') $$,
  '42501', null, 'Sans compte, rien');

select * from finish();
rollback;
