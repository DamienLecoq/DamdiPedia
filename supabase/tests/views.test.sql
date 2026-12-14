-- Step 1, lot 3: views of a space, finding the entries of one type, and the "mentions" links that
-- follow the entry_ref fields. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: lessons that point to their chapter.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
insert into public.entry_types (id, name, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Chapitre', '[]'),
  ('aaaaaaaa-0000-4000-8000-000000000020', 'Leçon', '[
    {"key": "chapitre", "label": "Chapitre", "kind": "entry_ref",
     "ref_type_id": "aaaaaaaa-0000-4000-8000-000000000010"},
    {"key": "voir_aussi", "label": "Voir aussi", "kind": "entry_ref"},
    {"key": "note", "label": "Note", "kind": "text"}
  ]');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Les kana'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Les kanji'),
  ('aaaaaaaa-0000-4000-8000-000000000021', 'aaaaaaaa-0000-4000-8000-000000000020', 'Hiragana');
insert into public.entry_spaces (entry_id, space_id)
  select id, 'aaaaaaaa-0000-4000-8000-000000000001' from public.entries;

create view pg_temp.mentions as
  select to_id from public.relations
  where from_id = 'aaaaaaaa-0000-4000-8000-000000000021' and kind = 'mentions';
grant select on pg_temp.mentions to authenticated;

-- Views --------------------------------------------------------------------------------------------

select lives_ok($$ insert into public.views (space_id, type_id, name, layout, config) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000020', 'Leçons',
   'table', '{"sort": {"key": "$title", "dir": "asc"}}') $$, 'Une vue tableau des leçons');
select throws_ok($$ insert into public.views (space_id, name, layout, config) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Liste', 'table', '[]') $$, '23514', null,
  'Les réglages d’une vue sont un objet');
select throws_ok($$ insert into public.views (space_id, name, layout) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Liste', 'list') $$, '23514', null,
  'Une disposition inconnue est refusée');

-- Finding the entries of one type ------------------------------------------------------------------

select results_eq(
  $$ select title from public.find_entries('les', 8, null, 'aaaaaaaa-0000-4000-8000-000000000010')
     order by title $$,
  $$ values ('Les kana'), ('Les kanji') $$,
  'Seules les fiches du type demandé');
select is(
  (select count(*)::int from public.find_entries('', 20)), 3,
  'Sans type, toutes les fiches');

-- Links of the entry_ref fields --------------------------------------------------------------------

update public.entries set fields = '{"chapitre": "aaaaaaaa-0000-4000-8000-000000000011"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select results_eq(
  $$ select to_id from pg_temp.mentions $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000011'::uuid) $$,
  'Un champ qui pointe vers une fiche la relie');

update public.entries set fields = '{"chapitre": "aaaaaaaa-0000-4000-8000-000000000012"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select results_eq(
  $$ select to_id from pg_temp.mentions $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000012'::uuid) $$,
  'Changer de fiche déplace le lien');

update public.entries set content = '{"type": "doc", "content": [{"type": "paragraph",
    "content": [{"type": "mention", "attrs": {"id": "aaaaaaaa-0000-4000-8000-000000000012"}}]}]}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
update public.entries set fields = '{}' where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select results_eq(
  $$ select to_id from pg_temp.mentions $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000012'::uuid) $$,
  'Vidé, le champ laisse le lien que le texte mentionne encore');

update public.entries set fields = '{"voir_aussi": "aaaaaaaa-0000-4000-8000-000000000012"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
update public.entries set content = null where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select results_eq(
  $$ select to_id from pg_temp.mentions $$,
  $$ values ('aaaaaaaa-0000-4000-8000-000000000012'::uuid) $$,
  'Retirée du texte, la mention garde le lien qu’un champ fait encore');

update public.entries set fields = '{}' where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select is((select count(*)::int from pg_temp.mentions), 0, 'Plus rien n’y pointe : plus de lien');

update public.entries set fields = '{"note": "aaaaaaaa-0000-4000-8000-000000000011"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select is((select count(*)::int from pg_temp.mentions), 0,
  'Un champ texte ne relie pas, même s’il ressemble à un identifiant');

update public.entries set fields = '{"chapitre": "pas un identifiant"}'
  where id = 'aaaaaaaa-0000-4000-8000-000000000021';
select is((select count(*)::int from pg_temp.mentions), 0,
  'Une valeur qui n’est pas un identifiant est ignorée');

insert into public.entries (id, type_id, title, fields) values
  ('aaaaaaaa-0000-4000-8000-000000000022', 'aaaaaaaa-0000-4000-8000-000000000020', 'Katakana',
   '{"chapitre": "aaaaaaaa-0000-4000-8000-000000000011"}');
select is(
  (select count(*)::int from public.relations
   where from_id = 'aaaaaaaa-0000-4000-8000-000000000022' and kind = 'mentions'), 1,
  'Une fiche créée avec le champ rempli est reliée');

-- Account B ---------------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

insert into public.entry_types (id, name, fields) values
  ('bbbbbbbb-0000-4000-8000-000000000020', 'Leçon', '[
    {"key": "chapitre", "label": "Chapitre", "kind": "entry_ref"}]');
select lives_ok($$ insert into public.entries (id, type_id, title, fields) values
  ('bbbbbbbb-0000-4000-8000-000000000021', 'bbbbbbbb-0000-4000-8000-000000000020', 'Leçon 1',
   '{"chapitre": "aaaaaaaa-0000-4000-8000-000000000011"}') $$,
  'Une fiche peut garder l’identifiant d’une fiche d’un autre compte…');
select is((select count(*)::int from public.relations), 0, '… sans jamais y être reliée');
select is((select count(*)::int from public.views), 0, 'Un compte ne voit pas les vues d’un autre');
select throws_ok($$ insert into public.views (space_id, name, layout) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Intrus', 'table') $$, '23503', null,
  'Ni n’en crée dans un espace d’un autre');

select * from finish();
rollback;
