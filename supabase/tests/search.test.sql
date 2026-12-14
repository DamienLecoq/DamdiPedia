-- Step 1, lot 4: full-text search for the search screen and the Ctrl+K palette.
-- Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(12);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Guitare'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'UE5');
insert into public.entry_types (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Morceau'),
  ('aaaaaaaa-0000-4000-8000-000000000020', 'Notion');
insert into public.entries (id, type_id, title, fields, content_text, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Wonderwall',
    '{}', 'Intro en mi mineur avec capo 2. Les événements du refrain sont plus forts.',
    now() - interval '3 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010',
    'Hotel California', '{"accordage": "standard"}', 'Capo 7, arpèges.',
    now() - interval '2 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000020', 'Événements',
    '{}', 'BeginPlay et Tick.', now() - interval '1 minute');
insert into public.entries (id, type_id, title, fields, content_text) values
  ('aaaaaaaa-0000-4000-8000-000000000015',
    (select id from public.entry_types where system_kind = 'session'), '',
    '{"date": "2026-12-14"}', 'Travaillé le capo sur Wonderwall, 30 min.');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000015', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000002');

select results_eq(
  $$ select title from public.search_all('wonderw') $$,
  $$ values ('Wonderwall'), ('') $$,
  'Un mot en train d’être tapé trouve le titre d’abord, puis la séance qui en parle');
select results_eq(
  $$ select title from public.search_all('cali') $$,
  $$ values ('Hotel California') $$,
  'Le début d’un mot ne trouve pas un autre mot de même racine');
select results_eq(
  $$ select title from public.search_all('evenement') $$,
  $$ values ('Événements'), ('Wonderwall') $$,
  'Sans les accents, au singulier : le titre d’abord, puis le texte');
select results_eq(
  $$ select title from public.search_all('capo refrain') $$,
  $$ values ('Wonderwall') $$,
  'Tous les mots doivent se trouver');
select is(
  (select excerpt from public.search_all('refrain')),
  'Intro en mi mineur avec capo 2. Les événements du ' || chr(57344) || 'refrain' || chr(57345)
    || ' sont plus forts',
  'L’extrait marque les mots trouvés');
select results_eq(
  $$ select title from public.search_all('standard') $$,
  $$ values ('Hotel California') $$,
  'Les champs texte sont cherchés aussi');
select set_eq(
  $$ select title from public.search_all('capo', p_space_id => 'aaaaaaaa-0000-4000-8000-000000000001',
       p_type_id => 'aaaaaaaa-0000-4000-8000-000000000010') $$,
  $$ values ('Hotel California'), ('Wonderwall') $$,
  'Filtrer par espace et par type');
select is(
  (select space_ids from public.search_all('beginplay')),
  array['aaaaaaaa-0000-4000-8000-000000000002']::uuid[],
  'Chaque résultat dit ses espaces');
select is((select count(*)::int from public.search_all('le de')), 0,
  'Des mots vides ne trouvent rien');
select lives_ok($$ update public.entries set deleted_at = now()
  where id = 'aaaaaaaa-0000-4000-8000-000000000021' $$, 'Une fiche part à la corbeille');
select results_eq(
  $$ select title from public.search_all('evenement') $$,
  $$ values ('Wonderwall') $$,
  'Une fiche à la corbeille n’est plus trouvée');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is((select count(*)::int from public.search_all('capo')), 0,
  'Un compte ne trouve rien d’un autre');

select * from finish();
rollback;
