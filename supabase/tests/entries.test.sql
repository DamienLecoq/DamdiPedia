-- Entries live in one or more spaces (spec 5): create_entry and set_entry_spaces keep at least one
-- space, never reach another account's spaces, types or entries, and nothing else can leave an
-- entry without a space.
begin;
create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: two spaces and a type.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Développement de jeux');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000003', 'Note');

select lives_ok(
  $$ select public.create_entry(
       'aaaaaaaa-0000-4000-8000-000000000003',
       array['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001']::uuid[],
       'Timelines', '{"niveau": "débutant"}') $$,
  'A crée une fiche dans un espace');

-- Keep the new entry's id for the checks below.
do $$
begin
  perform set_config('test.entry_a', (select id::text from public.entries where title = 'Timelines'), true);
end
$$;

select is(
  (select count(*)::int from public.entry_spaces where entry_id = current_setting('test.entry_a')::uuid),
  1, 'Un espace donné deux fois ne compte qu''une fois');
select is(
  (select fields ->> 'niveau' from public.entries where id = current_setting('test.entry_a')::uuid),
  'débutant', 'Les champs sont enregistrés avec la fiche');
select results_eq(
  $$ select type_id, space_id from public.type_spaces $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000003'::uuid, 'aaaaaaaa-0000-4000-8000-000000000001'::uuid) $$,
  'Le type utilisé est proposé dans l''espace');

select throws_ok(
  $$ select public.create_entry('aaaaaaaa-0000-4000-8000-000000000003', '{}'::uuid[]) $$,
  '23514', null,
  'Une fiche sans espace est refusée');
select is((select count(*)::int from public.entries), 1, 'La fiche refusée n''a rien laissé');

-- From here on, the "at least one space" check runs after each statement instead of at commit.
set constraints all immediate;

select lives_ok(
  $$ select public.set_entry_spaces(current_setting('test.entry_a')::uuid,
       array['aaaaaaaa-0000-4000-8000-000000000002']::uuid[]) $$,
  'A déplace sa fiche vers un autre espace');
select results_eq(
  $$ select space_id from public.entry_spaces $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000002'::uuid) $$,
  'La fiche n''est plus que dans le nouvel espace');
select lives_ok(
  $$ select public.set_entry_spaces(current_setting('test.entry_a')::uuid,
       array['aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000002']::uuid[]) $$,
  'A met sa fiche dans deux espaces');
select is((select count(*)::int from public.entry_spaces), 2, 'La fiche est dans les deux espaces');
select throws_ok(
  $$ select public.set_entry_spaces(current_setting('test.entry_a')::uuid, '{}'::uuid[]) $$,
  '23514', null,
  'Une fiche garde au moins un espace');

select lives_ok(
  $$ delete from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000001' $$,
  'Supprimer un espace est possible si ses fiches ont un autre espace');
select throws_ok(
  $$ delete from public.spaces where id = 'aaaaaaaa-0000-4000-8000-000000000002' $$,
  '23514', null,
  'Supprimer le dernier espace d''une fiche est refusé');
select throws_ok(
  $$ delete from public.entry_spaces where entry_id = current_setting('test.entry_a')::uuid $$,
  '23514', null,
  'Retirer directement le dernier espace d''une fiche est refusé');

-- Account B: its own space and type.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
insert into public.spaces (id, name) values ('bbbbbbbb-0000-4000-8000-000000000001', 'Espace de B');
insert into public.entry_types (id, name) values ('bbbbbbbb-0000-4000-8000-000000000002', 'Note de B');

select throws_ok(
  $$ select public.create_entry('aaaaaaaa-0000-4000-8000-000000000003',
       array['bbbbbbbb-0000-4000-8000-000000000001']::uuid[]) $$,
  '23503', null,
  'B ne peut pas utiliser un type de A');
select throws_ok(
  $$ select public.create_entry('bbbbbbbb-0000-4000-8000-000000000002',
       array['aaaaaaaa-0000-4000-8000-000000000002']::uuid[]) $$,
  '23503', null,
  'B ne peut pas ranger une fiche dans un espace de A');
select throws_ok(
  $$ select public.set_entry_spaces(current_setting('test.entry_a')::uuid,
       array['bbbbbbbb-0000-4000-8000-000000000001']::uuid[]) $$,
  'P0002', null,
  'B ne peut pas déplacer une fiche de A');

-- A visitor without an account cannot call them.
reset role;
set local role anon;
select throws_ok(
  $$ select public.create_entry('aaaaaaaa-0000-4000-8000-000000000003',
       array['aaaaaaaa-0000-4000-8000-000000000002']::uuid[]) $$,
  '42501', null,
  'Un visiteur sans compte ne peut pas créer de fiche');

select * from finish();
rollback;
