-- Step 1, lot 5: files of an entry, their pages in the search, the objects to delete, and the
-- details of links. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(27);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

-- Account A: a course with its PDF.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Cours');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Blueprints'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000010', 'Matériaux');
insert into public.entry_spaces (entry_id, space_id)
  select id, 'aaaaaaaa-0000-4000-8000-000000000001' from public.entries;

-- Rows of the files --------------------------------------------------------------------------------

select lives_ok($$ insert into public.files (id, entry_id, bucket, path, name, mime, size_bytes, kind)
  values ('aaaaaaaa-0000-4000-8000-0000000000f1', 'aaaaaaaa-0000-4000-8000-000000000011', 'files',
    '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f1', 'Cours 3.pdf',
    'application/pdf', 1000, 'pdf') $$, 'Un fichier s’ajoute à une fiche');
select is(
  (select extract_status from public.files where id = 'aaaaaaaa-0000-4000-8000-0000000000f1'),
  'uploading', 'Il est d’abord « en cours d’envoi »');
select throws_ok($$ insert into public.files (id, entry_id, bucket, path, name, kind)
  values ('aaaaaaaa-0000-4000-8000-0000000000f2', 'aaaaaaaa-0000-4000-8000-000000000011', 'files',
    '22222222-2222-4222-8222-222222222222/aaaaaaaa-0000-4000-8000-0000000000f2', 'x.pdf', 'pdf') $$,
  '23514', null, 'Son chemin est dans le dossier du compte, à son id');
select throws_ok($$ insert into public.files (id, entry_id, bucket, path, name, kind)
  values ('aaaaaaaa-0000-4000-8000-0000000000f2', 'aaaaaaaa-0000-4000-8000-000000000011', 'avatars',
    '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f2', 'x.pdf', 'pdf') $$,
  '23514', null, 'Seul le bucket « files » est permis');
select throws_ok($$ insert into public.files (id, entry_id, bucket, path, name, kind)
  values ('aaaaaaaa-0000-4000-8000-0000000000f2', 'aaaaaaaa-0000-4000-8000-000000000011', 'files',
    '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f2', '  ', 'pdf') $$,
  '23514', null, 'Un fichier a un nom');
select throws_ok($$ update public.files set entry_id = 'aaaaaaaa-0000-4000-8000-000000000012'
  where id = 'aaaaaaaa-0000-4000-8000-0000000000f1' $$,
  '42501', null, 'Un fichier ne change pas de fiche');
select lives_ok($$ update public.files set name = 'Cours 3 — Blueprints.pdf', extract_status = 'pending'
  where id = 'aaaaaaaa-0000-4000-8000-0000000000f1' $$, 'Il change de nom et d’état');

-- Pages ------------------------------------------------------------------------------------------

select lives_ok($$ select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f1', 1,
  array['Introduction aux Blueprints', 'Les variables et les fonctions'], false) $$,
  'Une première partie des pages');
select is(
  (select extract_status from public.files where id = 'aaaaaaaa-0000-4000-8000-0000000000f1'),
  'pending', 'L’extraction n’est pas finie');
select lives_ok($$ select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f1', 3,
  array['Les événements : BeginPlay et Tick', '', 'Annexe : raccourcis clavier'], true) $$,
  'La dernière partie');
select results_eq(
  $$ select extract_status, page_count from public.files
     where id = 'aaaaaaaa-0000-4000-8000-0000000000f1' $$,
  $$ values ('done'::text, 5) $$,
  'Extraction finie : 5 pages');
select results_eq(
  $$ select page from public.file_pages where file_id = 'aaaaaaaa-0000-4000-8000-0000000000f1'
     and "text" like '%BeginPlay%' $$,
  $$ values (3) $$,
  'Chaque page garde son numéro');
select lives_ok($$ select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f1', 1,
  array['Introduction aux Blueprints', 'Les variables et les fonctions',
    'Les événements : BeginPlay et Tick', 'Annexe : raccourcis clavier'], true) $$,
  'Une nouvelle extraction');
select is(
  (select page_count from public.files where id = 'aaaaaaaa-0000-4000-8000-0000000000f1'), 4,
  'Elle remplace les pages d’avant');
select throws_ok($$ select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f1', 0,
  array['x'], true) $$, '22023', null, 'Les pages commencent à 1');

-- Search -----------------------------------------------------------------------------------------

select results_eq(
  $$ select title, file_name, file_kind, page from public.search_all('beginplay') $$,
  $$ values ('Blueprints'::text, 'Cours 3 — Blueprints.pdf'::text, 'pdf'::text, 3) $$,
  'La recherche trouve la page d’un fichier, avec sa fiche');
select results_eq(
  $$ select file_id is null, page from public.search_all('blueprints') $$,
  $$ values (true, null::integer), (false, 1) $$,
  'La fiche d’abord (titre), puis la page du fichier');

select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f1', 1,
  array['tick', 'tick', 'tick tick', 'tick', 'tick'], true);
select is(
  (select count(*)::int from public.search_all('tick')), 3,
  'Trois pages au plus par fichier');

update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is(
  (select count(*)::int from public.search_all('tick')), 0,
  'Les fichiers d’une fiche à la corbeille ne sont pas trouvés');
update public.entries set deleted_at = null where id = 'aaaaaaaa-0000-4000-8000-000000000011';

-- Objects to delete --------------------------------------------------------------------------------

insert into public.files (id, entry_id, bucket, path, name, kind) values
  ('aaaaaaaa-0000-4000-8000-0000000000f3', 'aaaaaaaa-0000-4000-8000-000000000012', 'files',
   '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f3', 'mat.png', 'image');
delete from public.files where id = 'aaaaaaaa-0000-4000-8000-0000000000f1';
select results_eq(
  $$ select path from public.storage_cleanup $$,
  $$ values ('11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f1'::text) $$,
  'Un fichier supprimé laisse son objet à supprimer');
delete from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000012';
select is(
  (select count(*)::int from public.storage_cleanup), 2,
  'Les fichiers d’une fiche supprimée aussi');
select throws_ok($$ insert into public.storage_cleanup (owner_id, bucket, path)
  values (auth.uid(), 'files', 'x') $$, '42501', null, 'Seule la base ajoute des objets à supprimer');

-- Storage objects ----------------------------------------------------------------------------------

select lives_ok($$ insert into storage.objects (bucket_id, name)
  values ('files', '11111111-1111-4111-8111-111111111111/aaaaaaaa-0000-4000-8000-0000000000f9') $$,
  'Un compte envoie dans son dossier');
select throws_ok($$ insert into storage.objects (bucket_id, name)
  values ('files', '22222222-2222-4222-8222-222222222222/aaaaaaaa-0000-4000-8000-0000000000f9') $$,
  '42501', null, 'Pas dans le dossier d’un autre');

-- Link details -------------------------------------------------------------------------------------

insert into public.link_previews (kind, ref, data)
  values ('youtube', 'uHGShqcAHlQ', '{"status": "ok", "title": "Bande-annonce"}');
select throws_ok($$ insert into public.link_previews (kind, ref, data)
  values ('youtube', 'uHGShqcAHlQ', '{}') $$, '23505', null, 'Un seul aperçu par lien');

-- Account B sees none of it ------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::int from public.files) + (select count(*)::int from public.file_pages)
    + (select count(*)::int from public.storage_cleanup)
    + (select count(*)::int from public.link_previews)
    + (select count(*)::int from storage.objects where bucket_id = 'files'),
  0, 'B ne voit ni les fichiers, ni les pages, ni les objets, ni les aperçus de A');
select throws_ok($$ select public.save_file_pages('aaaaaaaa-0000-4000-8000-0000000000f3', 1,
  array['x'], true) $$, 'P0002', null, 'B n’écrit pas les pages d’un fichier de A');

select * from finish();
rollback;
