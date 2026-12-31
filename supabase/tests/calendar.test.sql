-- The calendar of days (step 14 lot 1): the mark and the words of a day; what changed in the state
-- of the entries, kept by the base whatever made the change, dated by the session that told it,
-- and gone when undone; a period read in one go. Each account sees only its own days. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(46);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

-- The mark and the words of a day -----------------------------------------------------------------

insert into public.day_notes (day, rating) values ('2026-12-30', 4);
insert into public.day_notes (day, note) values ('2026-12-30', 'Enfin le barré.')
  on conflict (owner_id, day) do update set note = excluded.note;
select results_eq(
  $$ select rating::int, note from public.day_notes where day = '2026-12-30' $$,
  $$ values (4, 'Enfin le barré.'::text) $$,
  'La note et le mot d''un jour s''écrivent l''un sans l''autre');
select throws_ok($$ insert into public.day_notes (day, rating) values ('2026-12-29', 6) $$,
  '23514', null, 'Une note va de 1 à 5');
select throws_ok($$ insert into public.day_notes (day, rating) values ('2026-12-29', 0) $$,
  '23514', null, 'Pas de note à 0 : un jour sans note n''en a pas');
select throws_ok($$ insert into public.day_notes (day, note) values ('2026-12-29', repeat('a', 1001)) $$,
  '23514', null, 'Un petit mot, pas une page');

-- What changes in the state of an entry -----------------------------------------------------------

insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Jeux'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Japonais');
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Jeu',
  '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
      {"value": "a_jouer", "label": "À jouer"}, {"value": "en_cours", "label": "En cours"},
      {"value": "fini", "label": "Fini"}]},
    {"key": "heures", "label": "Heures", "kind": "number", "unit": "h"},
    {"key": "platine", "label": "Platiné", "kind": "checkbox"},
    {"key": "studio", "label": "Studio", "kind": "text"},
    {"key": "avis", "label": "Avis", "kind": "rating20"}]');

insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Hollow Knight',
   '{"statut": "a_jouer", "heures": 2, "studio": "Team Cherry", "platine": false}');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001');
select results_eq(
  $$ select field, value_before, value_after from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  $$ values ('statut'::text, null::jsonb, '"a_jouer"'::jsonb) $$,
  'Une fiche créée avec un statut le garde ; ses nombres de départ ne sont pas un changement');

update public.entries
set fields = '{"statut": "en_cours", "heures": 5, "studio": "Team Cherry (AU)", "avis": 17, "platine": true}'
where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select results_eq(
  $$ select field, value_before, value_after from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' and value_before is not null
     order by field $$,
  $$ values ('heures'::text, '2'::jsonb, '5'::jsonb),
       ('platine', 'false'::jsonb, 'true'::jsonb),
       ('statut', '"a_jouer"'::jsonb, '"en_cours"'::jsonb) $$,
  'Un statut, un nombre et une case qui changent sont gardés ; un texte et une note sur 20 non');

update public.entries set title = 'Hollow Knight (2017)', content_text = 'Hallownest'
where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is((select count(*)::int from public.entry_changes), 4,
  'Un titre ou un texte changé n''ajoute rien');

select throws_ok(
  $$ insert into public.entry_changes (entry_id, field, value_after)
     values ('aaaaaaaa-0000-4000-8000-000000000011', 'statut', '"fini"') $$,
  '42501', null, 'L''app lit ces changements, elle ne les écrit pas');
select throws_ok($$ delete from public.entry_changes $$, '42501', null, '… ni ne les supprime');

-- A type with fields that are not some: nothing breaks.
reset role;
update public.entry_types
set fields = '[42, {"kind": "status"}, {"key": "", "kind": "number"}]'
where id = 'aaaaaaaa-0000-4000-8000-000000000010';
set local role authenticated;
select lives_ok(
  $$ update public.entries set fields = fields || '{"studio": "Team Cherry"}'
     where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  'Un type illisible n''empêche jamais d''enregistrer');
reset role;
update public.entry_types set fields =
  '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
      {"value": "a_jouer", "label": "À jouer"}, {"value": "en_cours", "label": "En cours"},
      {"value": "fini", "label": "Fini"}]},
    {"key": "heures", "label": "Heures", "kind": "number", "unit": "h"},
    {"key": "platine", "label": "Platiné", "kind": "checkbox"}]'
where id = 'aaaaaaaa-0000-4000-8000-000000000010';
set local role authenticated;

-- A version restored: what it takes back is gone.
insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Celeste',
   '{"statut": "a_jouer"}');
update public.entries set fields = '{"statut": "en_cours", "heures": 1}'
where id = 'aaaaaaaa-0000-4000-8000-000000000012';
update public.entries set fields = '{"statut": "fini", "heures": 9}'
where id = 'aaaaaaaa-0000-4000-8000-000000000012';
insert into public.entry_versions (id, entry_id, snapshot, actor, reason) values
  ('aaaaaaaa-0000-4000-8000-0000000000f1', 'aaaaaaaa-0000-4000-8000-000000000012',
   '{"title": "Celeste", "fields": {"statut": "a_jouer"}, "content": null, "content_text": ""}',
   'user', 'edit');
select public.restore_entry_version('aaaaaaaa-0000-4000-8000-0000000000f1');
select results_eq(
  $$ select field, value_after from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000012' order by created_at $$,
  $$ values ('statut'::text, '"a_jouer"'::jsonb) $$,
  'Revenir à une version retire les changements faits depuis, sans en ajouter');

-- Told in a session -------------------------------------------------------------------------------

insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-4000-8000-000000000021', t.id, 'Katakana', '{"level": 0}'
  from public.entry_types t where t.system_kind = 'skill';
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000002');
insert into public.skill_items (id, skill_id, label, position) values
  ('aaaaaaaa-0000-4000-8000-000000000022', 'aaaaaaaa-0000-4000-8000-000000000021', 'ligne ア', 1),
  ('aaaaaaaa-0000-4000-8000-000000000023', 'aaaaaaaa-0000-4000-8000-000000000021', 'ligne カ', 2);
insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000013', 'aaaaaaaa-0000-4000-8000-000000000010', 'Hades',
   '{"statut": "a_jouer"}');
-- Made before, as the session's changes are those of its own transaction.
reset role;
update public.entry_changes set created_at = now() - interval '1 day'
where entry_id = 'aaaaaaaa-0000-4000-8000-000000000013';
set local role authenticated;

insert into public.captures (id, raw_text) values
  ('cccccccc-0000-4000-8000-000000000001', 'Hier : fini Hades, joué à Tunic, et les katakana.');
create temporary table filed (id uuid) on commit drop;
insert into filed select public.file_capture_with_ai(
  'cccccccc-0000-4000-8000-000000000001', 'Hier : fini Hades, joué à Tunic, et les katakana.',
  '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-20", "duration_min": 90,
    "content": {"type": "doc"}, "content_text": "Fini Hades, joué à Tunic, et les katakana."}',
  '[{"id": "dddddddd-0000-4000-8000-000000000001", "op": "update_entry",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000013",
     "payload": {"fields": {"statut": "fini"}}},
    {"id": "dddddddd-0000-4000-8000-000000000002", "op": "create_entry",
     "payload": {"type_id": "aaaaaaaa-0000-4000-8000-000000000010", "title": "Tunic",
       "space_ids": ["aaaaaaaa-0000-4000-8000-000000000001"], "fields": {"statut": "en_cours"}}},
    {"id": "dddddddd-0000-4000-8000-000000000003", "op": "add_evidence",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000021",
     "payload": {"skill_id": "aaaaaaaa-0000-4000-8000-000000000021", "note": "Première ligne vue."}},
    {"id": "dddddddd-0000-4000-8000-000000000004", "op": "check_item",
     "target_entry_id": "aaaaaaaa-0000-4000-8000-000000000021",
     "payload": {"item_id": "aaaaaaaa-0000-4000-8000-000000000022"}}]');
select is(
  (select count(*)::int from public.entry_changes where session_id is not null), 0,
  'Rien ne change tant que les propositions attendent');
select public.decide_proposals('cccccccc-0000-4000-8000-000000000001', array[
  'dddddddd-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002',
  'dddddddd-0000-4000-8000-000000000003', 'dddddddd-0000-4000-8000-000000000004']::uuid[]);
select results_eq(
  $$ select e.title, c.field, c.value_after from public.entry_changes as c
     join public.entries as e on e.id = c.entry_id
     where c.session_id = (select id from filed) order by e.title $$,
  $$ values ('Hades'::text, 'statut'::text, '"fini"'::jsonb),
       ('Katakana', 'level', '2'::jsonb),
       ('Tunic', 'statut', '"en_cours"'::jsonb) $$,
  'Ce que raconte une séance lui est rattaché : fiche changée, fiche créée, compétence travaillée');

-- A period ----------------------------------------------------------------------------------------

create temporary table days (name text, data jsonb) on commit drop;
insert into days values ('20', public.read_days('2026-12-20', '2026-12-20', 'Europe/Paris'));
select is(
  (select jsonb_agg(s - 'id' - 'created_at') from days, jsonb_array_elements(data -> 'sessions') as s
   where name = '20'),
  '[{"day": "2026-12-20", "title": "", "duration_min": 90, "picture_id": null,
     "space_ids": ["aaaaaaaa-0000-4000-8000-000000000001"],
     "text": "Fini Hades, joué à Tunic, et les katakana."}]'::jsonb,
  'La séance est au jour qu''elle raconte');
select is(
  (select jsonb_agg(c - 'entry_id' order by c ->> 'field', c ->> 'after') from days,
     jsonb_array_elements(data -> 'changes') as c where name = '20'),
  '[{"day": "2026-12-20", "field": "level", "before": 0, "after": 2, "now": 2},
    {"day": "2026-12-20", "field": "statut", "before": null, "after": "en_cours", "now": "en_cours"},
    {"day": "2026-12-20", "field": "statut", "before": "a_jouer", "after": "fini", "now": "fini"}]'::jsonb,
  'Ses changements aussi, même validés un autre jour');
select is(
  (select jsonb_agg(i ->> 'label') from days, jsonb_array_elements(data -> 'items') as i
   where name = '20'),
  '["ligne ア"]'::jsonb, 'La chose à savoir qu''elle prouve aussi');
select is(
  (select jsonb_agg(w ->> 'note') from days, jsonb_array_elements(data -> 'worked') as w
   where name = '20'),
  '["Première ligne vue."]'::jsonb, 'La compétence qu''elle travaille, avec ce qu''elle en dit');
select is(
  (select jsonb_agg(e ->> 'title') from days, jsonb_array_elements(data -> 'added') as a
   join jsonb_array_elements((select data -> 'entries' from days where name = '20')) as e
     on e ->> 'id' = a ->> 'entry_id'
   where name = '20'),
  '["Tunic"]'::jsonb, 'La fiche qu''elle a fait créer aussi');
select is(
  (select jsonb_agg(e ->> 'title' order by e ->> 'title') from days,
     jsonb_array_elements(data -> 'entries') as e where name = '20'),
  '["Hades", "Katakana", "Tunic"]'::jsonb, 'Les fiches nommées sont données une fois');

-- Days as the user lives them: 23:30 UTC is already the next day in Paris.
reset role;
update public.entry_changes set created_at = '2026-12-21T23:30:00Z'
where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' and value_before is not null;
update public.entries set created_at = '2026-12-15T10:00:00Z', updated_at = '2026-12-15T10:00:00Z'
where id = 'aaaaaaaa-0000-4000-8000-000000000011';
update public.entry_changes set created_at = '2026-12-15T10:00:00Z'
where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' and value_before is null;
insert into public.entry_changes (owner_id, entry_id, field, value_before, value_after, created_at) values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000011', 'heures', '5', '8', '2026-12-22T09:00:00Z'),
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000011', 'heures', '8', '7', '2026-12-22T12:00:00Z'),
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000011', 'statut', '"en_cours"', '"fini"', '2026-12-22T13:00:00Z'),
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-0000-4000-8000-000000000011', 'statut', '"fini"', '"a_jouer"', '2026-12-22T14:00:00Z');
update public.entries set fields = fields || '{"platine": false}'
where id = 'aaaaaaaa-0000-4000-8000-000000000011';
delete from public.entry_changes where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'
  and value_before = 'true';
update public.skill_items set done = true, done_at = '2026-12-21T23:15:00Z'
where id = 'aaaaaaaa-0000-4000-8000-000000000023';
set local role authenticated;

insert into days values ('21', public.read_days('2026-12-21', '2026-12-21', 'Europe/Paris'));
insert into days values ('22', public.read_days('2026-12-22', '2026-12-22', 'Europe/Paris'));
insert into days values ('21utc', public.read_days('2026-12-21', '2026-12-21', 'UTC'));
select is((select jsonb_array_length(data -> 'changes') + jsonb_array_length(data -> 'items')
    from days where name = '21'),
  0, 'Le 21 à 23 h 30 UTC, il est déjà le 22 à Paris');
select is((select jsonb_array_length(data -> 'changes') from days where name = '21utc'), 3,
  '… et encore le 21 en temps universel');
select is(
  (select jsonb_agg(c - 'entry_id' - 'day' order by c ->> 'field') from days,
     jsonb_array_elements(data -> 'changes') as c where name = '22'),
  '[{"field": "heures", "before": 2, "after": 7, "now": 5},
    {"field": "platine", "before": false, "after": true, "now": false}]'::jsonb,
  'Plusieurs changements d''un jour n''en font qu''un, du premier au dernier ; revenu au départ, aucun');
select is(
  (select jsonb_agg(i ->> 'label') from days, jsonb_array_elements(data -> 'items') as i
   where name = '22'),
  '["ligne カ"]'::jsonb, 'Une chose cochée sans séance est au jour où elle l''a été');

insert into days values ('15', public.read_days('2026-12-15', '2026-12-15', 'Europe/Paris'));
select is((select jsonb_array_length(data -> 'added') from days where name = '15'), 1,
  'Une fiche créée à la main est au jour de sa création');

-- The marks and words of the period; an empty one is not told.
insert into public.day_notes (day, note) values ('2026-12-28', '');
insert into days values ('mois', public.read_days('2026-12-01', '2026-12-31', 'Europe/Paris'));
select is((select data -> 'notes' from days where name = 'mois'),
  '[{"day": "2026-12-30", "rating": 4, "note": "Enfin le barré."}]'::jsonb,
  'Les notes et les mots de la période, sans les jours vides');
select is(
  (select jsonb_agg(distinct s ->> 'text') from jsonb_array_elements(
     public.read_days('2026-12-01', '2026-12-31', 'Europe/Paris', false) -> 'sessions') as s),
  '[""]'::jsonb, 'Une année se lit sans les textes');
select throws_ok($$ select public.read_days('2026-12-31', '2026-12-01', 'Europe/Paris') $$,
  '22023', null, 'Une période va d''un jour à un autre plus tard');
select throws_ok($$ select public.read_days('2024-01-01', '2026-12-01', 'Europe/Paris') $$,
  '22023', null, '… et dure un an au plus');
select throws_ok($$ select public.read_days('2026-12-01', '2026-12-31', 'Mars/Olympus') $$,
  '22023', null, 'Un fuseau inconnu est refusé');

-- A session without a date, or with one that is not a day, is at the day it was told.
insert into public.entries (id, type_id, title, fields, created_at)
  select 'aaaaaaaa-0000-4000-8000-000000000031', t.id, '', '{"date": "hier"}', '2026-12-24T22:59:00Z'
  from public.entry_types t where t.system_kind = 'session';
select is(
  (select count(*)::int from jsonb_array_elements(
     public.read_days('2026-12-24', '2026-12-24', 'Europe/Paris') -> 'sessions')),
  1, 'Une séance sans date lisible est au jour où elle a été racontée');

-- In the trash: neither the session nor the entries; what the session told goes to its own day.
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000013';
insert into days values ('20b', public.read_days('2026-12-20', '2026-12-20', 'Europe/Paris'));
select is(
  (select jsonb_agg(e ->> 'title' order by e ->> 'title') from days,
     jsonb_array_elements(data -> 'entries') as e where name = '20b'),
  '["Katakana", "Tunic"]'::jsonb, 'Une fiche à la corbeille n''est plus dans ses jours');
update public.entries set deleted_at = now() where id = (select id from filed);
insert into days values ('20c', public.read_days('2026-12-20', '2026-12-20', 'Europe/Paris'));
select is(
  (select jsonb_array_length(data -> 'sessions') + jsonb_array_length(data -> 'changes')
     + jsonb_array_length(data -> 'items') + jsonb_array_length(data -> 'worked') from days
   where name = '20c'),
  0, 'La séance à la corbeille, son jour est vide');
update public.entries set deleted_at = null
where id in ((select id from filed), 'aaaaaaaa-0000-4000-8000-000000000013');

-- Undoing the decisions takes back what they changed.
select public.undo_decisions('cccccccc-0000-4000-8000-000000000001');
insert into days values ('20d', public.read_days('2026-12-20', '2026-12-20', 'Europe/Paris'));
select is(
  (select jsonb_agg(c ->> 'field') from days, jsonb_array_elements(data -> 'changes') as c
   where name = '20d'),
  '["level"]'::jsonb, 'Annuler retire les changements du jour ; le niveau de la compétence reste');
select is(
  (select jsonb_array_length(data -> 'items') + jsonb_array_length(data -> 'worked')
     + jsonb_array_length(data -> 'added') from days where name = '20d'),
  0, '… et ce qu''elle prouvait, et la fiche créée');

-- Another account ---------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.day_notes), 0, 'B ne voit pas les notes de A');
select is((select count(*)::int from public.entry_changes), 0, '… ni ses changements');
select is(
  public.read_days('2026-12-01', '2026-12-31', 'Europe/Paris'),
  '{"sessions": [], "items": [], "changes": [], "worked": [], "added": [], "entries": [], "notes": []}'::jsonb,
  '… et sa période est vide');
insert into public.day_notes (day, rating) values ('2026-12-30', 2);
select is((select count(*)::int from public.day_notes), 1, 'B note ses propres jours');
select throws_ok(
  $$ insert into public.day_notes (owner_id, day, rating)
     values ('11111111-1111-4111-8111-111111111111', '2026-12-31', 1) $$,
  '42501', null, 'B ne note pas un jour de A');

reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select count(*) from public.day_notes $$, '42501', null,
  'Un visiteur sans compte n''a aucun accès aux jours');
select throws_ok($$ select public.read_days('2026-12-01', '2026-12-31', 'UTC') $$, '42501', null,
  '… ni à leur lecture');

-- A backup ----------------------------------------------------------------------------------------

reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
create temporary table backup (tables jsonb) on commit drop;
insert into backup select jsonb_build_object(
  'spaces', (select jsonb_agg(to_jsonb(s)) from public.spaces as s),
  'entry_types', (select jsonb_agg(to_jsonb(t)) from public.entry_types as t),
  'entries', (select jsonb_agg(to_jsonb(e) - 'search') from public.entries as e),
  'entry_changes', (select jsonb_agg(to_jsonb(c)) from public.entry_changes as c),
  'day_notes', (select jsonb_agg(to_jsonb(d)) from public.day_notes as d));
create temporary table before on commit drop as select * from public.entry_changes;
select lives_ok($$ select public.import_backup('replace', (select tables from backup)) $$,
  'Une sauvegarde se remet');
select results_eq(
  $$ select id, entry_id, field, value_before, value_after, created_at
     from public.entry_changes order by id $$,
  $$ select id, entry_id, field, value_before, value_after, created_at from before order by id $$,
  'Les changements reviennent tels quels, sans doublon');
select is((select count(*)::int from public.day_notes), 2, 'Les notes des jours aussi');
select is(
  (public.import_backup('add', (select tables from backup)) ->> 'day_notes')::int, 0,
  'La remettre une seconde fois n''ajoute rien');

-- An entry deleted for good takes its changes with it.
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000011';
delete from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is(
  (select count(*)::int from public.entry_changes
   where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  0, 'Une fiche supprimée définitivement emporte ses changements');

select * from finish();
rollback;
