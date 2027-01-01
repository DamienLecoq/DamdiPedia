-- The goals of a year (step 15): a goal may be for a year and in no space, several are added at
-- once in their order; every other entry still keeps a space, and another account sees none.
begin;
create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

-- Account B: a space, for what A must not reach.
set local role authenticated;
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
insert into public.spaces (id, name) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Chez B');

set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Japonais'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'Musique');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-0000-0000-000000000003', 'Note');

select results_eq(
  $$ select f ->> 'key', f ->> 'kind' from public.entry_types as t,
       jsonb_array_elements(t.fields) with ordinality as e (f, n)
     where t.system_kind = 'goal' order by n $$,
  $$ values ('year'::text, 'number'::text), ('target_date', 'date'), ('status', 'status') $$,
  'Un objectif a une année, une date visée et un statut');

-- Several at once ----------------------------------------------------------------------------------

select is(
  (select cardinality(public.create_goals(array['Passer le permis', '  Finir un jeu ', 'Aller au Japon'], 2027))),
  3, 'Trois objectifs ajoutés d''un coup');
select results_eq(
  $$ select title, fields, space_ids from public.list_goals() $$,
  $$ values ('Passer le permis'::text, '{"status": "open", "year": 2027}'::jsonb, '{}'::uuid[]),
            ('Finir un jeu', '{"status": "open", "year": 2027}', '{}'),
            ('Aller au Japon', '{"status": "open", "year": 2027}', '{}') $$,
  'Dans leur ordre, ouverts, pour 2027, sans espace');

select lives_ok(
  $$ select public.create_goals(array['Lire un manga'], null, 'aaaaaaaa-0000-0000-0000-000000000001') $$,
  'Un objectif dans un espace, sans année');
select results_eq(
  $$ select fields, space_ids from public.list_goals() where title = 'Lire un manga' $$,
  $$ values ('{"status": "open"}'::jsonb, array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[]) $$,
  'Son espace, et aucune année écrite');
create temporary table made on commit drop as
  select id, n from unnest(public.create_goals(array['Un', 'Deux'], 2028)) with ordinality as t (id, n);
select results_eq(
  $$ select e.title from made join public.entries as e using (id) order by made.n $$,
  $$ values ('Un'::text), ('Deux') $$,
  'Les ids reviennent dans l''ordre des titres');

select throws_ok($$ select public.create_goals('{}'::text[], 2027) $$, '22023', null, 'Aucun titre : refusé');
select throws_ok($$ select public.create_goals(null, 2027) $$, '22023', null, 'Pas de liste : refusé');
select throws_ok(
  $$ select public.create_goals(array['Bon', '  '], 2027) $$, '22023', null, 'Un titre vide : tout est refusé');
select throws_ok(
  $$ select public.create_goals(array['Bon'], 20270) $$, '22023', null, 'Ce n''est pas une année');
select throws_ok(
  $$ select public.create_goals(array['Chez B'], 2027, 'bbbbbbbb-0000-0000-0000-000000000001') $$,
  '23503', null, 'L''espace d''un autre compte est refusé');
select is(
  (select count(*)::int from public.entries where title in ('Bon', 'Chez B')), 0,
  'Ce qui est refusé ne laisse rien');

-- In no space --------------------------------------------------------------------------------------

select lives_ok(
  $$ select public.create_entry(
       (select id from public.entry_types where system_kind = 'goal'), '{}'::uuid[], 'Courir 10 km',
       '{"status": "open"}') $$,
  'Un objectif se crée sans espace');
select throws_ok(
  $$ select public.create_entry('aaaaaaaa-0000-0000-0000-000000000003', '{}'::uuid[], 'Note') $$,
  '23514', null, 'Une autre fiche, non');
select throws_ok(
  $$ select public.create_entry(
       (select id from public.entry_types where system_kind = 'session'), null, 'Séance') $$,
  '23514', null, 'Une séance non plus');
select throws_ok(
  $$ select public.create_entry('cccccccc-0000-0000-0000-000000000009', '{}'::uuid[], 'Type inconnu') $$,
  '23514', null, 'Ni une fiche d''un type inconnu');

-- From here on, the check runs after each statement instead of at commit.
set constraints all immediate;

select lives_ok(
  $$ select public.set_entry_spaces((select id from public.entries where title = 'Lire un manga'), '{}') $$,
  'Un objectif quitte son dernier espace');
select is(
  (select space_ids from public.list_goals() where title = 'Lire un manga'), '{}'::uuid[],
  'Il n''en a plus');

select public.create_entry(
  'aaaaaaaa-0000-0000-0000-000000000003', array['aaaaaaaa-0000-0000-0000-000000000001']::uuid[], 'Une note');
select throws_ok(
  $$ select public.set_entry_spaces((select id from public.entries where title = 'Une note'), '{}') $$,
  '23514', null, 'Une note garde son dernier espace');
select throws_ok(
  $$ select public.set_entry_spaces('cccccccc-0000-0000-0000-000000000009', '{}') $$,
  'P0002', null, 'Une fiche inconnue est dite introuvable');

select public.create_goals(array['Jouer un morceau'], 2027, 'aaaaaaaa-0000-0000-0000-000000000002');
select lives_ok(
  $$ delete from public.spaces where id = 'aaaaaaaa-0000-0000-0000-000000000002' $$,
  'Un espace qui n''a que des objectifs se supprime');
select is(
  (select space_ids from public.list_goals() where title = 'Jouer un morceau'), '{}'::uuid[],
  'Son objectif reste, sans espace');
select throws_ok(
  $$ delete from public.spaces where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23514', null, 'Un espace qui a une autre fiche, non');

-- Reached: the day keeps it, whatever its space.
update public.entries set fields = fields || '{"status": "reached"}' where title = 'Passer le permis';
select results_eq(
  $$ select c.value_before, c.value_after from public.entry_changes as c
     join public.entries as e on e.id = c.entry_id
     where e.title = 'Passer le permis' order by c.created_at desc limit 1 $$,
  $$ values ('"open"'::jsonb, '"reached"'::jsonb) $$,
  'Un objectif sans espace atteint est gardé à son jour');

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.list_goals()), 0, 'B ne voit aucun objectif de A');

select * from finish();
rollback;
