-- Automations (spec 8.11, step 7 lot 4): the base runs the rules of a type, whatever made the
-- change; the app's rule starts a skill; a change keeps a version; each account sees only its own
-- rules, and an import runs none.
begin;
create extension if not exists pgtap with schema extensions;

select plan(16);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

-- A skill, worked on: the app's rule takes it from « Pas commencé » to « En cours ».
insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-0000-0000-000000000001', t.id, 'Katakana', '{"level": 0}'
  from public.entry_types t where t.system_kind = 'skill';
insert into public.skill_items (id, skill_id, label)
  values ('aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'ア');
select is(
  (select fields -> 'level' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '0'::jsonb, 'Une chose à savoir non cochée ne commence rien');
update public.skill_items set done = true where id = 'aaaaaaaa-0000-0000-0000-000000000002';
select is(
  (select fields -> 'level' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  '2'::jsonb, 'Cocher une chose à savoir passe la compétence « En cours »');
select is(
  (select reason from public.entry_versions where entry_id = 'aaaaaaaa-0000-0000-0000-000000000001'
   order by created_at desc, id desc limit 1),
  'automation', 'Le changement garde une version');

-- Only from « Pas commencé »: a level chosen stays.
insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-0000-0000-000000000003', t.id, 'Kanji', '{"level": 3}'
  from public.entry_types t where t.system_kind = 'skill';
insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-0000-0000-000000000004', t.id, 'Séance', '{"date": "2026-12-24"}'
  from public.entry_types t where t.system_kind = 'session';
insert into public.relations (from_id, to_id, kind)
  values ('aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000003', 'evidence_for');
select is(
  (select fields -> 'level' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '3'::jsonb, 'Un niveau déjà choisi ne change pas');

-- The app's rule, removed: it no longer runs.
insert into public.automations (type_id, trigger, field, value, only_from, builtin, hidden)
  select t.id, 'worked_on', 'level', '2', '[0]', 'skill_started', true
  from public.entry_types t where t.system_kind = 'skill';
insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-0000-0000-000000000005', t.id, 'Kana', '{}'
  from public.entry_types t where t.system_kind = 'skill';
insert into public.skill_items (skill_id, label, done)
  values ('aaaaaaaa-0000-0000-0000-000000000005', 'あ', true);
select is(
  (select fields -> 'level' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000005'),
  null, 'La règle fournie retirée ne tourne plus');

-- The user's rules on a type: a session mentions a song, its status changes; a status set sets
-- off another rule.
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-0000-0000-000000000010', 'Morceau',
  '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
     {"value": "a_apprendre", "label": "À apprendre"}, {"value": "en_cours", "label": "En cours"},
     {"value": "appris", "label": "Appris"}]},
    {"key": "joue", "label": "Je le joue", "kind": "checkbox"}]');
insert into public.automations (type_id, trigger, field, value, only_from)
  values ('aaaaaaaa-0000-0000-0000-000000000010', 'worked_on', 'statut', '"en_cours"', '[null, "a_apprendre"]');
insert into public.automations (type_id, trigger, when_field, when_value, field, value)
  values ('aaaaaaaa-0000-0000-0000-000000000010', 'field_set', 'statut', '"appris"', 'joue', 'true');
insert into public.entries (id, type_id, title, fields)
  values ('aaaaaaaa-0000-0000-0000-000000000011', 'aaaaaaaa-0000-0000-0000-000000000010', 'Wonderwall',
    '{"statut": "a_apprendre"}');
insert into public.entries (id, type_id, title, fields)
  values ('aaaaaaaa-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000010', 'Hotel California',
    '{"statut": "appris"}');

-- A link from an entry that is not a session does nothing.
insert into public.relations (from_id, to_id, kind)
  values ('aaaaaaaa-0000-0000-0000-000000000012', 'aaaaaaaa-0000-0000-0000-000000000011', 'mentions');
select is(
  (select fields ->> 'statut' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000011'),
  'a_apprendre', 'Un lien depuis une fiche qui n’est pas une séance ne change rien');

insert into public.relations (from_id, to_id, kind)
  values ('aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000011', 'mentions');
select is(
  (select fields ->> 'statut' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000011'),
  'en_cours', 'Une séance qui parle du morceau le passe « En cours »');
insert into public.relations (from_id, to_id, kind)
  values ('aaaaaaaa-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000012', 'mentions');
select is(
  (select fields ->> 'statut' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000012'),
  'appris', 'Un morceau appris reste appris');

update public.entries set fields = fields || '{"statut": "appris"}'
  where id = 'aaaaaaaa-0000-0000-0000-000000000011';
select is(
  (select fields -> 'joue' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000011'),
  'true'::jsonb, 'Un statut qui devient « Appris » coche « Je le joue »');

-- Another change of the same entry does not set the rule off again.
update public.entries set fields = fields || '{"joue": false}'
  where id = 'aaaaaaaa-0000-0000-0000-000000000011';
update public.entries set title = 'Wonderwall (Oasis)'
  where id = 'aaaaaaaa-0000-0000-0000-000000000011';
update public.entries set fields = fields || '{"note": "capo 2"}'
  where id = 'aaaaaaaa-0000-0000-0000-000000000011';
select is(
  (select fields -> 'joue' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000011'),
  'false'::jsonb, 'La règle ne joue qu’au moment où le statut devient « Appris »');

-- A rule set off from the change it makes stops: two rules that undo each other.
insert into public.automations (type_id, trigger, when_field, when_value, field, value)
  values ('aaaaaaaa-0000-0000-0000-000000000010', 'field_set', 'joue', 'true', 'statut', '"en_cours"'),
    ('aaaaaaaa-0000-0000-0000-000000000010', 'field_set', 'statut', '"en_cours"', 'joue', 'false');
select lives_ok(
  $$update public.entries set fields = fields || '{"joue": true}'
    where id = 'aaaaaaaa-0000-0000-0000-000000000012'$$,
  'Des règles qui se défont l’une l’autre s’arrêtent');

select throws_ok(
  $$insert into public.automations (type_id, trigger, field, value)
    values ('aaaaaaaa-0000-0000-0000-000000000010', 'field_set', 'statut', '"appris"')$$,
  '23514', null, 'Une règle sur un champ dit lequel et sa valeur');
select throws_ok(
  $$insert into public.automations (type_id, trigger, field, value, hidden)
    values ('aaaaaaaa-0000-0000-0000-000000000010', 'worked_on', 'statut', '"appris"', true)$$,
  '23514', null, 'Seule une règle fournie peut être masquée');

-- Each account its own.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.automations), 0, 'B ne voit pas les règles de A');
delete from public.automations;

set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is((select count(*)::int from public.automations), 5, 'B ne supprime pas les règles de A');

-- An import runs no rule.
delete from public.automations where builtin = 'skill_started';
update public.entries set fields = '{"level": 0}' where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select public.import_backup('add', jsonb_build_object('skill_items', jsonb_build_array(
  jsonb_build_object('id', 'aaaaaaaa-0000-0000-0000-000000000021', 'owner_id',
    '11111111-1111-1111-1111-111111111111', 'skill_id', 'aaaaaaaa-0000-0000-0000-000000000003',
    'label', 'Écriture', 'done', true, 'position', 1,
    'created_at', now(), 'updated_at', now()))));
select is(
  (select fields -> 'level' from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000003'),
  '0'::jsonb, 'Une sauvegarde importée ne fait tourner aucune règle');

select * from finish();
rollback;
