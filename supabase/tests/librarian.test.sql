-- The Librarian (spec 6.1, 8.4, 8.5): search, filing with the AI, deciding, undoing, and each
-- account kept to its own proposals and AI usage. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(43);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: Guitare, the type Morceau, the entry Wonderwall, an entry in the trash, a capture.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare');
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-4000-8000-000000000010',
  'Morceau', '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
    {"value": "a_apprendre", "label": "À apprendre"}, {"value": "en_cours", "label": "En cours"},
    {"value": "appris", "label": "Appris"}]},
    {"key": "capo", "label": "Capo", "kind": "number"}, {"key": "bpm", "label": "BPM", "kind": "number"}]');
insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Wonderwall',
    '{"statut": "en_cours"}'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Blackbird', '{}');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000001');
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000012';
insert into public.captures (id, raw_text) values ('aaaaaaaa-0000-4000-8000-000000000020',
  'Séance de 45 min. J''ai enfin Wonderwall en entier : capo 2, à 87 bpm. Un pote m''a conseillé Hotel California et Blackbird.');

-- Search ----------------------------------------------------------------------------------------

select results_eq(
  $$ select id from public.search_entries(
       (select raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'), 10, true) $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000011'::uuid) $$,
  'Un seul mot suffit pour trouver ce dont parle une capture, hors corbeille');
select is(
  (select count(*)::int from public.search_entries('Wonderwall Hotel')), 0,
  'Par défaut, tous les mots doivent correspondre');
select is(
  (select count(*)::int from public.search_entries('a 2 87', 10, true)), 0,
  'Les mots courts et les nombres seuls ne comptent pas');

-- Filing with the AI ----------------------------------------------------------------------------

select throws_ok(
  $$ select public.file_capture_with_ai('aaaaaaaa-0000-4000-8000-000000000020', 'Autre texte',
       '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-13"}') $$,
  '23514', null, 'Rien n’est rangé si le texte a changé pendant que l’IA le lisait');
select throws_ok(
  $$ select public.file_capture_with_ai('aaaaaaaa-0000-4000-8000-000000000020',
       (select raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
       '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001"}',
       '[{"op": "set_level", "payload": {}}]') $$,
  '22023', null, 'Une opération pas encore prise en charge est refusée');

select lives_ok(
  $q$ select public.file_capture_with_ai(
       'aaaaaaaa-0000-4000-8000-000000000020',
       (select raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
       '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-12", "duration_min": 45,
         "content": {"type": "doc", "content": [{"type": "paragraph", "content": [
           {"type": "text", "text": "Wonderwall en entier."}]}]},
         "content_text": "Wonderwall en entier."}',
       '[{"id": "aaaaaaaa-0000-4000-8000-000000000031", "op": "create_entry", "reason": "Conseil",
          "quote": "Un pote m’a conseillé Hotel California",
          "payload": {"type_id": "aaaaaaaa-0000-4000-8000-000000000010",
            "space_ids": ["aaaaaaaa-0000-4000-8000-000000000001"], "title": "Hotel California",
            "fields": {"statut": "a_apprendre"},
            "content": {"type": "doc", "content": [{"type": "paragraph", "content": [
              {"type": "text", "text": "Conseillé par un ami."}]}]},
            "content_text": "Conseillé par un ami."}},
         {"id": "aaaaaaaa-0000-4000-8000-000000000032", "op": "update_entry",
          "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000011",
          "payload": {"fields": {"statut": "appris", "capo": 2, "bpm": 87}}},
         {"id": "aaaaaaaa-0000-4000-8000-000000000033", "op": "link",
          "payload": {"from": {"session": true},
            "to": {"entry_id": "aaaaaaaa-0000-4000-8000-000000000011"}, "kind": "mentions"}},
         {"id": "aaaaaaaa-0000-4000-8000-000000000034", "op": "link",
          "payload": {"from": {"session": true},
            "to": {"proposal_id": "aaaaaaaa-0000-4000-8000-000000000031"}, "kind": "mentions"}}]'
     ) $q$,
  'L’IA range la capture');

do $$
begin
  perform set_config('test.session', (select session_entry_id::text from public.captures
    where id = 'aaaaaaaa-0000-4000-8000-000000000020'), true);
end
$$;

select results_eq(
  $$ select status, mode from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  $$ values ('proposed', 'ai') $$,
  'La capture attend la validation des propositions');
select results_eq(
  $$ select fields, content_text, raw_text from public.entries
     where id = current_setting('test.session')::uuid $$,
  $$ select '{"date": "2026-12-12", "duration_min": 45}'::jsonb, 'Wonderwall en entier.',
       raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  'La séance est créée tout de suite : jour, durée, texte propre et texte d’origine');
select results_eq(
  $$ select space_id from public.entry_spaces where entry_id = current_setting('test.session')::uuid $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000001'::uuid) $$,
  'Elle est dans l’espace choisi');
select results_eq(
  $$ select op, status, position from public.ai_proposals
     where capture_id = 'aaaaaaaa-0000-4000-8000-000000000020' order by position $$,
  $$ values ('create_entry', 'pending', 1), ('update_entry', 'pending', 2), ('link', 'pending', 3),
       ('link', 'pending', 4) $$,
  'Les autres opérations attendent, dans l’ordre proposé');
select results_eq(
  $$ select id from public.search_entries('Wonderwall') $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000011'::uuid) $$,
  'La recherche ne renvoie pas les séances');
select throws_ok(
  $$ select public.file_capture_with_ai('aaaaaaaa-0000-4000-8000-000000000020',
       (select raw_text from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
       '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001"}') $$,
  '23514', null, 'Une capture déjà rangée ne se range pas deux fois');
select throws_ok(
  $$ select public.file_capture_as_session('aaaaaaaa-0000-4000-8000-000000000020',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-13') $$,
  '23514', null, 'Ni à la main');
select throws_ok(
  $$ update public.captures set raw_text = 'Autre' where id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  '23514', null, 'Son texte ne change plus');

-- Deciding: three accepted, one refused, a title changed ----------------------------------------

select lives_ok(
  $$ select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000020',
       array['aaaaaaaa-0000-4000-8000-000000000031', 'aaaaaaaa-0000-4000-8000-000000000032',
             'aaaaaaaa-0000-4000-8000-000000000034']::uuid[],
       '{"aaaaaaaa-0000-4000-8000-000000000031": {"title": "Hotel California (Eagles)"}}') $$,
  'A valide trois propositions et en refuse une');

do $$
begin
  perform set_config('test.hotel', (select result ->> 'entry_id' from public.ai_proposals
    where id = 'aaaaaaaa-0000-4000-8000-000000000031'), true);
end
$$;

select results_eq(
  $$ select title, fields, content_text from public.entries where id = current_setting('test.hotel')::uuid $$,
  $$ values ('Hotel California (Eagles)', '{"statut": "a_apprendre"}'::jsonb, 'Conseillé par un ami.') $$,
  'La fiche proposée est créée, avec le titre modifié');
select results_eq(
  $$ select space_id from public.entry_spaces where entry_id = current_setting('test.hotel')::uuid $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000001'::uuid) $$,
  'Dans l’espace proposé');
select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  '{"statut": "appris", "capo": 2, "bpm": 87}'::jsonb, 'Wonderwall est modifiée');
select results_eq(
  $$ select snapshot -> 'fields', actor, reason from public.entry_versions
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  $$ values ('{"statut": "en_cours"}'::jsonb, 'ai_app', 'librarian') $$,
  'Son état d’avant reste dans son historique');
select results_eq(
  $$ select to_id from public.relations where from_id = current_setting('test.session')::uuid $$,
  $$ select current_setting('test.hotel')::uuid $$,
  'La séance est reliée à la fiche créée, pas à celle du lien refusé');
select results_eq(
  $$ select id::text, status from public.ai_proposals
     where capture_id = 'aaaaaaaa-0000-4000-8000-000000000020' order by position $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000031', 'applied'),
       ('aaaaaaaa-0000-4000-8000-000000000032', 'applied'),
       ('aaaaaaaa-0000-4000-8000-000000000033', 'rejected'),
       ('aaaaaaaa-0000-4000-8000-000000000034', 'applied') $$,
  'Chaque proposition garde sa décision');
select is(
  (select status from public.captures where id = 'aaaaaaaa-0000-4000-8000-000000000020'),
  'done', 'La capture est rangée');
select throws_ok(
  $$ select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000020', '{}'::uuid[]) $$,
  '23514', null, 'Les décisions ne se prennent qu’une fois');

-- Undoing the decisions -------------------------------------------------------------------------

select lives_ok(
  $$ select public.undo_decisions('aaaaaaaa-0000-4000-8000-000000000020') $$,
  'A annule ses décisions');
select is(
  (select count(*)::int from public.entries where id = current_setting('test.hotel')::uuid), 0,
  'La fiche créée disparaît');
select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  '{"statut": "en_cours"}'::jsonb, 'Wonderwall revient à son état d’avant');
select is(
  (select count(*)::int from public.relations), 0, 'Le lien disparaît');
select results_eq(
  $$ select distinct status from public.ai_proposals
     where capture_id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  $$ values ('pending') $$,
  'Toutes les propositions attendent de nouveau');
select results_eq(
  $$ select c.status, (select count(*)::int from public.entries as e where e.id = c.session_entry_id)
     from public.captures as c where c.id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  $$ values ('proposed', 1) $$,
  'La séance reste, la capture attend de nouveau la validation');

-- A link to an entry that is not created is refused with it -------------------------------------

select lives_ok(
  $$ select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000020',
       array['aaaaaaaa-0000-4000-8000-000000000032', 'aaaaaaaa-0000-4000-8000-000000000034']::uuid[]) $$,
  'A refuse la création mais garde le lien vers elle');
select is(
  (select status from public.ai_proposals where id = 'aaaaaaaa-0000-4000-8000-000000000034'),
  'rejected', 'Le lien est refusé avec la fiche qu’il visait');

insert into public.ai_usage (feature, model, input_tokens, output_tokens, ok)
values ('librarian', 'gemini-test', 1200, 300, true);

-- Account B ------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::int from public.ai_proposals) + (select count(*)::int from public.ai_usage)
    + (select count(*)::int from public.search_entries('Wonderwall')),
  0, 'B ne voit ni les propositions, ni la consommation, ni les fiches de A');
select throws_ok(
  $$ select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000020', '{}'::uuid[]) $$,
  'P0002', null, 'B ne décide pas pour A');
select throws_ok(
  $$ insert into public.ai_usage (owner_id, feature, ok)
     values ('11111111-1111-4111-8111-111111111111', 'librarian', true) $$,
  '42501', null, 'B n’écrit pas dans la consommation de A');
select throws_ok(
  $$ update public.ai_usage set ok = false $$,
  '42501', null, 'La consommation ne se modifie pas');
select throws_ok(
  $$ insert into public.ai_proposals (capture_id, op) values ('aaaaaaaa-0000-4000-8000-000000000020', 'link') $$,
  '23503', null, 'B n’ajoute pas de proposition à une capture de A');
select throws_ok(
  $$ select public.unfile_capture('aaaaaaaa-0000-4000-8000-000000000020') $$,
  'P0002', null, 'B ne défait pas le rangement de A');

-- Back to account A.
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- Undoing the whole filing ----------------------------------------------------------------------

select lives_ok(
  $$ select public.unfile_capture('aaaaaaaa-0000-4000-8000-000000000020') $$,
  'A défait tout le rangement');
select results_eq(
  $$ select status, mode, session_entry_id from public.captures
     where id = 'aaaaaaaa-0000-4000-8000-000000000020' $$,
  $$ values ('new', 'manual', null::uuid) $$,
  'La capture attend de nouveau dans « À ranger »');
select is(
  (select count(*)::int from public.entries where id = current_setting('test.session')::uuid)
    + (select count(*)::int from public.ai_proposals), 0,
  'La séance et les propositions disparaissent');
select is(
  (select fields from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  '{"statut": "en_cours"}'::jsonb, 'Wonderwall revient à son état d’avant');
select throws_ok(
  $$ select public.undo_decisions('aaaaaaaa-0000-4000-8000-000000000020') $$,
  '23514', null, 'Il n’y a plus rien à annuler');

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select * from public.search_entries('Wonderwall') $$,
  '42501', null, 'Un visiteur ne cherche rien');

select * from finish();
rollback;
