-- The AI and the skills (step 3 lot 3): a guided space created with the skills of annex A2, a
-- capture filed with its difficulties, evidence and a thing to know checked, then undone, and the
-- timeline of a skill. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

-- Sessions keep their difficulties ----------------------------------------------------------------

select ok(
  (select fields @> '[{"key": "difficulties", "kind": "long_text"}]'::jsonb
   from public.entry_types where system_kind = 'session'),
  'Une séance a un champ « Difficultés »');

-- A guided space with the skills of annex A2 --------------------------------------------------------

create temporary table created on commit drop as
select public.create_space_with_types(
  '{"name": "Japonais", "color": "teal"}'::jsonb,
  p_skills => '[
    {"id": "k-kana", "title": "Kana", "items": ["Allongements", "Combinaisons"], "part_of": null, "after": []},
    {"id": "k-hira", "title": "Hiragana", "items": ["présentation"], "part_of": "k-kana", "after": []},
    {"id": "k-kata", "title": "Katakana",
     "items": ["présentation", "règles de katakanisation", " ", "noms propres étrangers"],
     "part_of": "k-kana", "after": ["k-hira"]},
    {"id": "k-kanji", "title": "Kanji", "items": ["présentation", "les deux lectures"], "part_of": null,
     "after": ["k-kana", "k-unknown"]}
  ]'::jsonb) as space_id;
grant select on created to authenticated;

select results_eq(
  $$ select title, items_total, space_ids from public.list_skills() $$,
  $$ values ('Kana'::text, 2, array[(select space_id from created)]),
            ('Hiragana', 1, array[(select space_id from created)]),
            ('Katakana', 3, array[(select space_id from created)]),
            ('Kanji', 2, array[(select space_id from created)]) $$,
  'Les compétences, dans l''ordre proposé, avec leurs choses à savoir, dans l''espace');

select results_eq(
  $$ select i.label from public.skill_items as i
     join public.entries as e on e.id = i.skill_id and e.title = 'Katakana' order by i.position $$,
  $$ values ('présentation'::text), ('règles de katakanisation'), ('noms propres étrangers') $$,
  'Les choses à savoir gardent leur ordre, sans les vides');

select set_eq(
  $$ select a.title as from_title, l.kind, b.title as to_title from public.skill_links() as l
     join public.entries as a on a.id = l.from_id join public.entries as b on b.id = l.to_id $$,
  $$ values ('Hiragana'::text, 'part_of'::text, 'Kana'::text),
            ('Katakana', 'part_of', 'Kana'),
            ('Hiragana', 'prerequisite_of', 'Katakana'),
            ('Kana', 'prerequisite_of', 'Kanji') $$,
  'Les unités et les prérequis, sans la compétence inconnue');

select is(
  (select fields from public.entries where title = 'Kanji'), '{"level": 0}'::jsonb,
  'Une compétence créée n''est pas commencée');

select throws_ok(
  $$ select public.create_space_with_types('{"name": "Boucle"}'::jsonb, p_skills => '[
       {"id": "a", "title": "A", "items": [], "part_of": null, "after": ["b"]},
       {"id": "b", "title": "B", "items": [], "part_of": null, "after": ["a"]}]'::jsonb) $$,
  '23514', null, 'Une boucle de prérequis est refusée, et rien n''est créé');

-- A capture filed with evidence and a thing to know checked ----------------------------------------

insert into public.captures (id, raw_text) values
  ('cccccccc-0000-0000-0000-000000000001', 'Leçon : présentation des katakana vue. Je bloque sur ツ.');

create temporary table skill_ids on commit drop as
  select e.title, e.id, i.id as item_id, i.label
  from public.entries as e join public.skill_items as i on i.skill_id = e.id
  where e.title = 'Katakana';
grant select on skill_ids to authenticated;

select lives_ok(
  $$ select public.file_capture_with_ai(
       'cccccccc-0000-0000-0000-000000000001',
       'Leçon : présentation des katakana vue. Je bloque sur ツ.',
       jsonb_build_object('space_id', (select space_id from created), 'date', '2026-12-16',
         'content', '{"type": "doc"}'::jsonb, 'content_text', 'Leçon.',
         'difficulties', 'différence entre ツ et シ'),
       jsonb_build_array(
         jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000001', 'op', 'add_evidence',
           'target_entry_id', (select id from skill_ids limit 1),
           'payload', jsonb_build_object('skill_id', (select id from skill_ids limit 1),
             'note', 'Présentation vue.')),
         jsonb_build_object('id', 'dddddddd-0000-0000-0000-000000000002', 'op', 'check_item',
           'target_entry_id', (select id from skill_ids limit 1),
           'payload', jsonb_build_object(
             'item_id', (select item_id from skill_ids where label = 'présentation'),
             'skill_id', (select id from skill_ids limit 1))))) $$,
  'Le Bibliothécaire range une séance avec une preuve et une case à cocher');

select is(
  (select e.fields ->> 'difficulties' from public.entries as e
   join public.captures as c on c.session_entry_id = e.id
   where c.id = 'cccccccc-0000-0000-0000-000000000001'),
  'différence entre ツ et シ', 'La séance garde la difficulté notée');

select is(
  (select count(*)::int from public.ai_proposals where status = 'pending'), 2,
  'La preuve et la case attendent la validation');

select lives_ok(
  $$ select public.decide_proposals('cccccccc-0000-0000-0000-000000000001',
       array['dddddddd-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000002']::uuid[]) $$,
  'Tout valider');

select results_eq(
  $$ select system_kind, day, note from public.skill_evidence((select id from skill_ids limit 1)) $$,
  $$ values ('session'::text, '2026-12-16'::date, 'Présentation vue.'::text) $$,
  'La frise montre la séance, à sa date, avec la note');

select results_eq(
  $$ select i.done, i.evidence_entry_id = c.session_entry_id
     from public.skill_items as i, public.captures as c
     where i.label = 'présentation' and i.skill_id = (select id from skill_ids limit 1)
       and c.id = 'cccccccc-0000-0000-0000-000000000001' $$,
  $$ values (true, true) $$,
  'La chose à savoir est cochée, la séance pour preuve');

select lives_ok(
  $$ select public.undo_decisions('cccccccc-0000-0000-0000-000000000001') $$, 'Annuler');

select results_eq(
  $$ select (select count(*)::int from public.skill_evidence((select id from skill_ids limit 1))),
            (select done from public.skill_items
             where id = (select item_id from skill_ids where label = 'présentation')) $$,
  $$ values (0, false) $$,
  'Annulé, la preuve s''en va et la case se décoche');

-- Account B sees nothing of A.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is(
  (select count(*)::int from public.skill_evidence((select id from skill_ids limit 1))), 0,
  'B ne voit aucune preuve de A');

select ok(
  (select fields @> '[{"key": "difficulties"}]'::jsonb
   from public.entry_types where system_kind = 'session'),
  'Un nouveau compte a aussi le champ « Difficultés »');

select * from finish();
rollback;
