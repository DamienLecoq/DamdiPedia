-- Step 1, lot 2: finding an entry by its title, linking two entries by hand, and the "mentions"
-- links that follow the @ mentions of the content. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(25);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: the type Notion, four entries, one session.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Notion');
insert into public.entries (id, type_id, title, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Blueprints',
    now() - interval '4 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010',
    'Les Blueprints de classe', now() - interval '3 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000013', 'aaaaaaaa-0000-4000-8000-000000000010', 'Événements',
    now() - interval '2 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'aaaaaaaa-0000-4000-8000-000000000010', 'Variables',
    now() - interval '1 minute');
insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000015',
    (select id from public.entry_types where system_kind = 'session'), '', '{"date": "2026-12-14"}');
insert into public.entry_spaces (entry_id, space_id)
  select id, 'aaaaaaaa-0000-4000-8000-000000000001' from public.entries;

-- Finding an entry --------------------------------------------------------------------------------

select results_eq(
  $$ select title from public.find_entries('blueprint') $$,
  $$ values ('Blueprints'), ('Les Blueprints de classe') $$,
  'Le titre qui commence par les mots tapés vient d’abord, la casse à part');
select results_eq(
  $$ select title from public.find_entries('evene') $$,
  $$ values ('Événements') $$,
  'Les accents ne comptent pas');
select results_eq(
  $$ select title from public.find_entries('', 2) $$,
  $$ values ('Variables'), ('Événements') $$,
  'Sans rien taper, les fiches modifiées en dernier');
select is(
  (select count(*)::int from public.find_entries('', 20, 'aaaaaaaa-0000-4000-8000-000000000014')
   where id = 'aaaaaaaa-0000-4000-8000-000000000014'), 0,
  'La fiche ouverte n’est pas proposée');
select is((select count(*)::int from public.find_entries('', 20)), 4,
  'Les séances ne sont pas proposées');

-- Linking by hand ---------------------------------------------------------------------------------

select lives_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000012',
  'aaaaaaaa-0000-4000-8000-000000000011', 'part_of') $$, 'Une fiche fait partie d’une autre');
select is(
  public.link_entries('aaaaaaaa-0000-4000-8000-000000000012',
    'aaaaaaaa-0000-4000-8000-000000000011', 'part_of'),
  (select id from public.relations where kind = 'part_of'),
  'Relier deux fois rend le même lien');
select throws_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000011',
  'aaaaaaaa-0000-4000-8000-000000000012', 'part_of') $$, '23514', null,
  'Une fiche ne fait pas partie de ce qui fait partie d’elle');
select lives_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000014',
  'aaaaaaaa-0000-4000-8000-000000000013', 'prerequisite_of') $$, 'Un prérequis');
select lives_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000013',
  'aaaaaaaa-0000-4000-8000-000000000012', 'prerequisite_of') $$, 'Un prérequis du suivant');
select throws_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000012',
  'aaaaaaaa-0000-4000-8000-000000000014', 'prerequisite_of') $$, '23514', null,
  'Les prérequis ne tournent pas en rond, même de loin');
select throws_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000011',
  'aaaaaaaa-0000-4000-8000-000000000011', 'related_to') $$, '23514', null,
  'Une fiche n’est pas reliée à elle-même');
select lives_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000011',
  'aaaaaaaa-0000-4000-8000-000000000014', 'related_to') $$, 'Une fiche en rapport avec une autre');
select is(
  public.link_entries('aaaaaaaa-0000-4000-8000-000000000014',
    'aaaaaaaa-0000-4000-8000-000000000011', 'related_to'),
  (select id from public.relations where kind = 'related_to'),
  '« En rapport avec » va dans les deux sens');
select throws_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000011',
  'aaaaaaaa-0000-4000-8000-000000000013', 'mentions') $$, '22023', null,
  'Les liens du système ne se font pas à la main');

-- @ mentions --------------------------------------------------------------------------------------

select lives_ok($$ update public.entries set content = '{"type": "doc", "content": [
    {"type": "paragraph", "content": [{"type": "text", "text": "Voir "},
      {"type": "mention", "attrs": {"id": "aaaaaaaa-0000-4000-8000-000000000013", "label": "Événements"}}]},
    {"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "paragraph",
      "content": [{"type": "mention", "attrs": {"id": "aaaaaaaa-0000-4000-8000-000000000014"}}]}]}]}]}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$, 'Une fiche en mentionne deux autres');
select results_eq(
  $$ select to_id from public.relations
     where from_id = 'aaaaaaaa-0000-4000-8000-000000000011' and kind = 'mentions' order by to_id $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000013'::uuid), ('aaaaaaaa-0000-4000-8000-000000000014'::uuid) $$,
  'Chaque mention devient un lien, même dans une liste');
select lives_ok($$ update public.entries set content = '{"type": "doc", "content": [
    {"type": "paragraph", "content": [
      {"type": "mention", "attrs": {"id": "aaaaaaaa-0000-4000-8000-000000000014"}},
      {"type": "mention", "attrs": {"id": "aaaaaaaa-0000-4000-8000-000000000011"}},
      {"type": "mention", "attrs": {"id": "99999999-0000-4000-8000-000000000099"}}]}]}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  'Une mention retirée, une vers soi-même et une vers une fiche inconnue');
select results_eq(
  $$ select to_id from public.relations
     where from_id = 'aaaaaaaa-0000-4000-8000-000000000011' and kind = 'mentions' $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000014'::uuid) $$,
  'La mention retirée perd son lien ; les autres n’en font pas');
select lives_ok($$ insert into public.relations (from_id, to_id, kind) values
  ('aaaaaaaa-0000-4000-8000-000000000015', 'aaaaaaaa-0000-4000-8000-000000000013', 'mentions') $$,
  'Le Bibliothécaire relie la séance à une fiche');
select lives_ok($$ update public.entries set content = '{"type": "doc", "content": [
    {"type": "paragraph", "content": [{"type": "text", "text": "Révisé les événements."}]}]}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000015' $$, 'Le texte de la séance change');
select is(
  (select count(*)::int from public.relations
   where from_id = 'aaaaaaaa-0000-4000-8000-000000000015'), 1,
  'Un lien qui ne vient pas d’une mention reste');

-- Account B sees and links nothing of A's ---------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is((select count(*)::int from public.find_entries('')), 0,
  'Un compte ne trouve pas les fiches d’un autre');
select throws_ok($$ select public.link_entries('aaaaaaaa-0000-4000-8000-000000000011',
  'aaaaaaaa-0000-4000-8000-000000000013', 'related_to') $$, 'P0002', null,
  'Un compte ne relie pas les fiches d’un autre');
select is(
  (select count(*)::int from public.relations), 0, 'Un compte ne voit pas les liens d’un autre');

select * from finish();
rollback;
