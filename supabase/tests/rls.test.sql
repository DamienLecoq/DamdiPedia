-- Row level security with two accounts (spec 12): the second account sees and changes nothing of
-- the first. Run with `npm run db:test` (local database started by `npm run db:start`).
begin;
create extension if not exists pgtap with schema extensions;

select plan(18);

-- Two accounts. The sign-up trigger gives each one a profile, settings and five system types.
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

select is(
  (select count(*)::int from public.entry_types
    where owner_id = '11111111-1111-1111-1111-111111111111' and system_kind is not null),
  5, 'Le compte A reçoit les cinq types système');
select is((select count(*)::int from public.profiles), 2, 'Chaque compte a un profil');
select is((select count(*)::int from public.user_settings), 2, 'Chaque compte a ses réglages');

-- Account A writes a space, an entry and its membership.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name)
  values ('aaaaaaaa-0000-0000-0000-000000000001', 'Guitare');
insert into public.entries (id, type_id, title)
  select 'aaaaaaaa-0000-0000-0000-000000000002', id, 'Séance du jour'
  from public.entry_types where system_kind = 'session';
insert into public.entry_spaces (entry_id, space_id)
  values ('aaaaaaaa-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001');

select is((select count(*)::int from public.spaces), 1, 'A voit son espace');
select is((select count(*)::int from public.entry_types), 5, 'A ne voit que ses propres types');
delete from public.entry_types where system_kind is not null;
select is(
  (select count(*)::int from public.entry_types where system_kind is not null),
  5, 'A ne peut pas supprimer ses types système');

-- Account B.
set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from public.spaces), 0, 'B ne voit aucun espace de A');
select is((select count(*)::int from public.entries), 0, 'B ne voit aucune fiche de A');
select is((select count(*)::int from public.entry_spaces), 0, 'B ne voit aucune appartenance de A');
select is((select count(*)::int from public.entry_types), 5, 'B ne voit que ses propres types');
select is((select count(*)::int from public.profiles), 1, 'B ne voit que son profil');

-- B tries to change A's rows: no error, but nothing happens (checked below).
update public.spaces set name = 'Piraté' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000002';

select throws_ok(
  $$ insert into public.spaces (owner_id, name)
     values ('11111111-1111-1111-1111-111111111111', 'Intrus') $$,
  '42501', null,
  'B ne peut pas écrire au nom de A');

insert into public.entries (id, type_id, title)
  select 'bbbbbbbb-0000-0000-0000-000000000002', id, 'Fiche de B'
  from public.entry_types where system_kind = 'session';
select throws_ok(
  $$ insert into public.entry_spaces (entry_id, space_id)
     values ('bbbbbbbb-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001') $$,
  '23503', null,
  'B ne peut pas rattacher sa fiche à un espace de A');

select throws_ok(
  $$ select public.bootstrap_account('22222222-2222-2222-2222-222222222222', 'b@example.test') $$,
  '42501', null,
  'Un compte ne peut pas lancer lui-même l''initialisation des comptes');

-- A visitor without an account has no access at all.
reset role;
set local role anon;
set local request.jwt.claims = '{"role": "anon"}';
select throws_ok(
  $$ select count(*) from public.spaces $$,
  '42501', null,
  'Un visiteur sans compte n''a aucun accès');

reset role;
select is(
  (select name from public.spaces where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'Guitare', 'L''espace de A est intact');
select is(
  (select count(*)::int from public.entries where id = 'aaaaaaaa-0000-0000-0000-000000000002'),
  1, 'La fiche de A est intacte');
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'La RLS est active sur toutes les tables publiques');

select * from finish();
rollback;
