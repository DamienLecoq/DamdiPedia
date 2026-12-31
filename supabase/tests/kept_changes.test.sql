-- Checking and moving without a network (step 13 lot 2): a change sent later is dated from when it
-- was made, in the order of the entry's changes; a field a rule changed meanwhile is no conflict;
-- things to know checked and entries placed in tier lists go in one go, what no longer exists is
-- passed over. Another account sees none of it. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(34);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Jeux');
insert into public.entry_types (id, name, fields) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Jeu',
  '[{"key": "statut", "label": "Statut", "kind": "status", "options": [
      {"value": "a_jouer", "label": "À jouer"}, {"value": "en_cours", "label": "En cours"},
      {"value": "fini", "label": "Fini"}]},
    {"key": "platine", "label": "Platiné", "kind": "checkbox"}]');
insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Hades', '{}'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Celeste', '{}'),
  ('aaaaaaaa-0000-4000-8000-000000000013', 'aaaaaaaa-0000-4000-8000-000000000010', 'Tunic', '{}');
insert into public.entries (id, type_id, title, fields)
  select 'aaaaaaaa-0000-4000-8000-000000000021', t.id, 'Katakana', '{}'
  from public.entry_types t where t.system_kind = 'skill';
insert into public.skill_items (id, skill_id, label, position) values
  ('aaaaaaaa-0000-4000-8000-000000000031', 'aaaaaaaa-0000-4000-8000-000000000021', 'ligne ア', 1),
  ('aaaaaaaa-0000-4000-8000-000000000032', 'aaaaaaaa-0000-4000-8000-000000000021', 'ligne カ', 2),
  ('aaaaaaaa-0000-4000-8000-000000000033', 'aaaaaaaa-0000-4000-8000-000000000021', 'ligne サ', 3);

-- The changes of an entry, dated from when they were made -----------------------------------------

select is(
  (public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011',
     '{"title": "Hades", "fields": {}, "content": null}', '{"fields": {"statut": "en_cours"}}',
     now() - interval '3 days') -> 'conflict'),
  'false'::jsonb, 'Un champ changé sans réseau est appliqué');
select results_eq(
  $$ select field, value_after, created_at from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  $$ values ('statut'::text, '"en_cours"'::jsonb, now() - interval '3 days') $$,
  '… et daté du moment où il a été fait, pas de l''envoi');
select is(coalesce(current_setting('damdipedia.changed_at', true), ''), '',
  'Cette heure ne reste pas pour la suite');

-- Made before a change that went through meanwhile: after it all the same.
select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011',
  '{"title": "Hades", "fields": {"statut": "en_cours"}, "content": null}',
  '{"fields": {"statut": "fini"}}', now() - interval '5 days');
select results_eq(
  $$ select value_before, value_after, created_at from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011' order by created_at desc limit 1 $$,
  $$ values ('"en_cours"'::jsonb, '"fini"'::jsonb, now() - interval '3 days' + interval '1 microsecond') $$,
  'Les changements d''une fiche restent dans l''ordre où ils ont été appliqués');

-- A clock that is wrong.
select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000012',
  '{"title": "Celeste", "fields": {}, "content": null}', '{"fields": {"statut": "en_cours"}}',
  now() + interval '1 day');
select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000012',
  '{"title": "Celeste", "fields": {"statut": "en_cours"}, "content": null}',
  '{"fields": {"statut": "en_cours", "platine": true}}', '2020-01-01T00:00:00Z');
select is(
  (select count(*)::int from public.entry_changes
   where entry_id = 'aaaaaaaa-0000-4000-8000-000000000012' and created_at >= now()
     and created_at < now() + interval '1 minute'),
  2, 'Une heure à venir, ou vieille de plusieurs mois, n''est pas crue : l''envoi fait foi');

-- An app not updated yet does not tell the time.
select lives_ok(
  $$ select public.apply_kept_edit(p_id => 'aaaaaaaa-0000-4000-8000-000000000012',
       p_base => '{"title": "Celeste", "fields": {}, "content": null}',
       p_patch => '{"title": "Celeste (2018)"}') $$,
  'Sans heure, comme avant');

-- A rule changed the field meanwhile --------------------------------------------------------------

insert into public.automations (type_id, trigger, when_field, when_value, field, value) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'field_set', 'platine', 'true', 'statut', '"fini"');

-- Its change follows, at the same time as the one that set it off.
select is(
  (public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000013',
     '{"title": "Tunic", "fields": {}, "content": null}', '{"fields": {"platine": true}}',
     now() - interval '2 days') -> 'fields'),
  '{"platine": true, "statut": "fini"}'::jsonb, 'Les règles du type passent après le changement');
select results_eq(
  $$ select field, created_at from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000013' order by created_at $$,
  $$ values ('platine'::text, now() - interval '2 days'),
       ('statut', now() - interval '2 days' + interval '1 microsecond') $$,
  'Ce qu''une règle change ensuite est daté du même moment, à la suite');

-- As if that rule had run an hour ago, then the status chosen here from what it was before.
reset role;
update public.entry_versions set created_at = now() - interval '1 hour'
where entry_id = 'aaaaaaaa-0000-4000-8000-000000000013';
alter table public.entries disable trigger set_updated_at;
update public.entries set updated_at = now() - interval '1 hour'
where id = 'aaaaaaaa-0000-4000-8000-000000000013';
alter table public.entries enable trigger set_updated_at;
set local role authenticated;
select is(
  (public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000013',
     '{"title": "Tunic", "fields": {}, "content": null}', '{"fields": {"statut": "en_cours"}}',
     now() - interval '1 minute') - 'fields'),
  '{"conflict": false}'::jsonb,
  'Un champ qu''une règle a changé entre-temps n''est pas un conflit : personne n''a choisi autrement');
select is(
  (select fields ->> 'statut' from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000013'),
  'en_cours', '… et le choix fait ici l''emporte');
select is(
  (select count(*)::int from public.entry_versions
   where entry_id = 'aaaaaaaa-0000-4000-8000-000000000013' and reason = 'offline'),
  0, '… sans version « hors ligne »');

-- The rule, then someone else.
reset role;
update public.entry_versions set created_at = now() - interval '30 minutes'
where entry_id = 'aaaaaaaa-0000-4000-8000-000000000013' and reason = 'edit';
set local role authenticated;
select is(
  (public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000013',
     '{"title": "Tunic", "fields": {}, "content": null}', '{"fields": {"statut": "a_jouer"}}',
     now()) -> 'conflict'),
  'true'::jsonb, 'Une règle, puis un choix fait ailleurs : c''est un conflit');

-- The things to know checked ----------------------------------------------------------------------

select lives_ok(
  $$ select public.apply_kept_changes(jsonb_build_array(
       jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000032', 'done', true,
         'at', now() - interval '1 day'),
       jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000031', 'done', true,
         'at', now() - interval '2 days'),
       jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-0000000000ff', 'done', true,
         'at', now() - interval '2 days'))) $$,
  'Des choses à savoir cochées sans réseau s''envoient en une fois, une chose supprimée depuis est passée');
select results_eq(
  $$ select label, done, done_at from public.skill_items order by position $$,
  $$ values ('ligne ア'::text, true, now() - interval '2 days'),
       ('ligne カ', true, now() - interval '1 day'),
       ('ligne サ', false, null) $$,
  'Chacune garde le moment où elle a été cochée');
select results_eq(
  $$ select field, value_after, created_at from public.entry_changes
     where entry_id = 'aaaaaaaa-0000-4000-8000-000000000021' $$,
  $$ values ('level'::text, '2'::jsonb, now() - interval '2 days') $$,
  'La compétence passe « En cours » au moment de la première');
select is(
  (select jsonb_build_object(
     'items', (select jsonb_agg(i ->> 'label') from jsonb_array_elements(d.data -> 'items') as i),
     'changes', (select jsonb_agg(c ->> 'field') from jsonb_array_elements(d.data -> 'changes') as c
       where c ->> 'entry_id' = 'aaaaaaaa-0000-4000-8000-000000000021'))
   from (select public.read_days((now() at time zone 'UTC')::date - 2,
     (now() at time zone 'UTC')::date - 2, 'UTC') as data) as d),
  '{"items": ["ligne ア"], "changes": ["level"]}'::jsonb,
  'Le calendrier les montre à leur jour');

-- Checked again here, already checked elsewhere; unchecked here before it was checked elsewhere.
select public.apply_kept_changes(jsonb_build_array(
  jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000031', 'done', true, 'at', now()),
  jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000032', 'done', false,
    'at', now() - interval '3 days')));
select results_eq(
  $$ select done, done_at from public.skill_items where position < 3 order by position $$,
  $$ values (true, now() - interval '2 days'), (true, now() - interval '1 day') $$,
  'Déjà cochée, elle garde son moment ; décochée ici avant d''être cochée ailleurs, elle reste cochée');
select public.apply_kept_changes(jsonb_build_array(
  jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000032', 'done', false,
    'at', now() - interval '1 hour')));
select results_eq(
  $$ select done, done_at from public.skill_items where position = 2 $$,
  $$ values (false, null::timestamptz) $$, 'Décochée après, elle l''est');
select public.apply_kept_changes(jsonb_build_array(
  jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000032', 'done', true,
    'at', now() - interval '1 day')));
select public.apply_kept_changes(jsonb_build_array(
  jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-000000000032', 'done', false,
    'at', now() - interval '1 day' - interval '4 minutes')));
select is(
  (select done from public.skill_items where position = 2), false,
  'Une horloge en retard de quelques minutes n''empêche pas de décocher');
select public.apply_kept_changes(
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000033", "done": true}]');
select is(
  (select done_at from public.skill_items where position = 3), now(),
  'Sans heure, le moment de l''envoi');

-- The entries placed ------------------------------------------------------------------------------

insert into public.views (id, space_id, name, layout, config, position) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'Mes jeux',
   'tierlist', '{"tiers": ["S", "A"]}', 1),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'Liste',
   'table', '{}', 2);
insert into public.tierlist_placements (view_id, entry_id, tier, rank) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000011', 'A', 1),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000012', 'A', 2);
select lives_ok(
  $$ select public.apply_kept_changes('[]',
       '[{"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "tier": "S", "rank": 0.5},
         {"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-000000000012", "tier": null, "rank": 0},
         {"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-000000000013", "tier": "S", "rank": 1.5},
         {"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-0000000000ff", "tier": "S", "rank": 3},
         {"view_id": "bbbbbbbb-0000-4000-8000-000000000002", "entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "tier": "S", "rank": 1},
         {"view_id": "bbbbbbbb-0000-4000-8000-0000000000ff", "entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "tier": "S", "rank": 1}]') $$,
  'Une fiche ou une tier list supprimée depuis est passée, une vue qui n''en est pas une aussi');
select results_eq(
  $$ select e.title, p.tier, p.rank from public.tierlist_placements as p
     join public.entries as e on e.id = p.entry_id order by p.rank $$,
  $$ values ('Hades'::text, 'S'::text, 0.5::double precision), ('Tunic', 'S', 1.5) $$,
  'Déplacée, retirée, placée : la tier list suit');
select lives_ok($$ select public.apply_kept_changes(null, null) $$, 'Rien à envoyer ne change rien');

-- Another account ---------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select lives_ok(
  $$ select public.apply_kept_changes(
       '[{"id": "aaaaaaaa-0000-4000-8000-000000000031", "done": false}]',
       '[{"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-000000000012", "tier": "S", "rank": 1},
         {"view_id": "bbbbbbbb-0000-4000-8000-000000000001", "entry_id": "aaaaaaaa-0000-4000-8000-000000000011", "tier": null}]') $$,
  'Pour un autre compte, rien de tout cela n''existe');
select throws_ok(
  $$ select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011',
       '{"title": "x", "fields": {}, "content": null}', '{"title": "Piraté"}', now()) $$,
  'P0002', 'Entry not found', '… ni la fiche');

reset role;
select results_eq(
  $$ select done from public.skill_items where id = 'aaaaaaaa-0000-4000-8000-000000000031' $$,
  $$ values (true) $$, 'La chose cochée le reste');
select is((select count(*)::int from public.tierlist_placements), 2, '… et la tier list n''a pas bougé');

-- Without an account ------------------------------------------------------------------------------

set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok($$ select public.apply_kept_changes('[]', '[]') $$, '42501', null,
  'Sans compte, l''envoi est refusé');
select throws_ok(
  $$ select public.apply_kept_edit('aaaaaaaa-0000-4000-8000-000000000011', '{}', '{}', now()) $$,
  '42501', null, '… celui d''une fiche aussi');

reset role;
select is(has_function_privilege('anon', 'private.changed_by_rule(uuid, text, jsonb, jsonb)', 'execute'),
  false, 'Les fonctions internes ne sont pas ouvertes');
select is(has_function_privilege('anon', 'private.made_at(timestamptz)', 'execute'),
  false, '… ni celle qui lit l''heure');

-- A backup --------------------------------------------------------------------------------------

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';
create temporary table before on commit drop as select * from public.entry_changes;
create temporary table backup (tables jsonb) on commit drop;
insert into backup select jsonb_build_object(
  'spaces', (select jsonb_agg(to_jsonb(s)) from public.spaces as s),
  'entry_types', (select jsonb_agg(to_jsonb(t)) from public.entry_types as t),
  'entries', (select jsonb_agg(to_jsonb(e) - 'search') from public.entries as e),
  'skill_items', (select jsonb_agg(to_jsonb(i)) from public.skill_items as i),
  'entry_changes', (select jsonb_agg(to_jsonb(c)) from public.entry_changes as c));
create temporary table checked on commit drop as select id, done, done_at from public.skill_items;
select lives_ok($$ select public.import_backup('replace', (select tables from backup)) $$,
  'Une sauvegarde se remet');
select results_eq(
  $$ select id, created_at from public.entry_changes order by id $$,
  $$ select id, created_at from before order by id $$, '… avec les moments des changements');
select results_eq(
  $$ select id, done, done_at from public.skill_items order by id $$,
  $$ select id, done, done_at from checked order by id $$, '… et des choses cochées');

select * from finish();
rollback;
