-- Photos and files joined to a capture (step 12 lot 1, plan line 57): saved with it in one call,
-- a capture of photos only, at most 10 files; filed, they follow its session, by hand or by the
-- AI; undone, they come back to the capture. Another account sees none of it. Run with
-- `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(32);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais');
insert into public.entry_types (id, name) values ('aaaaaaaa-0000-4000-8000-000000000010', 'Leçon');
insert into public.entries (id, type_id, title) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Hiragana');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001');

-- A capture of one photo, without a word ---------------------------------------------------------

select lives_ok(
  $$ select public.create_capture('cccccccc-0000-4000-8000-000000000001', '',
       '[{"id": "FFFFFFFF-0000-4000-8000-000000000001", "name": "  cahier.jpg ", "mime": "image/jpeg",
          "size_bytes": 120000, "kind": "image"}]'::jsonb) $$,
  'Un récit peut n''être qu''une photo');

select results_eq(
  $$ select c.status, c.raw_text, f.entry_id is null, f.name, f.kind, f.extract_status,
       f.path = '11111111-1111-4111-8111-111111111111/ffffffff-0000-4000-8000-000000000001'
     from public.captures as c join public.files as f on f.capture_id = c.id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('new'::text, ''::text, true, 'cahier.jpg'::text, 'image'::text, 'uploading'::text, true) $$,
  'La photo est gardée avec le récit, en attendant son contenu');

select throws_ok(
  $$ select public.create_capture('cccccccc-0000-4000-8000-000000000002', '  ', '[]') $$,
  '23514', null, 'Un récit sans texte ni fichier est refusé');

select throws_ok(
  $$ insert into public.captures (raw_text) values ('') $$,
  '23514', null, 'Une capture vide reste refusée, même écrite directement');

select is(
  (select raw_text from public.create_capture('cccccccc-0000-4000-8000-000000000001', 'Autre texte',
     '[{"id": "ffffffff-0000-4000-8000-000000000009", "name": "x.jpg", "kind": "image"}]')),
  '', 'Envoyé une seconde fois, le récit est rendu tel qu''il est');

select is(
  (select count(*)::int from public.files where capture_id = 'cccccccc-0000-4000-8000-000000000001'),
  1, 'Sans fichier en double');

-- Joined in one call, the files keep the order they were chosen in: not that of their ids.
select lives_ok(
  $$ select public.create_capture('cccccccc-0000-4000-8000-000000000003', '',
       '[{"id": "ffffffff-0000-4000-8000-0000000000e3", "name": "page 1.jpg", "kind": "image"},
         {"id": "ffffffff-0000-4000-8000-0000000000e2", "name": "page 2.jpg", "kind": "image"},
         {"id": "ffffffff-0000-4000-8000-0000000000e1", "name": "page 3.jpg", "kind": "image"}]') $$,
  'Trois pages jointes en un appel');

select results_eq(
  $$ select name from public.files where capture_id = 'cccccccc-0000-4000-8000-000000000003'
     order by created_at, id $$,
  $$ values ('page 1.jpg'::text), ('page 2.jpg'::text), ('page 3.jpg'::text) $$,
  'Elles gardent l''ordre choisi, pas celui de leurs identifiants');

-- Its text changes, files are added, ten at most ------------------------------------------------

select lives_ok(
  $$ select public.update_capture('cccccccc-0000-4000-8000-000000000001', 'Kana du soir',
       '[{"id": "ffffffff-0000-4000-8000-000000000002", "name": "notes.pdf", "mime": "application/pdf",
          "size_bytes": 900, "kind": "pdf"},
         {"id": "ffffffff-0000-4000-8000-000000000001", "name": "cahier.jpg", "kind": "image"}]') $$,
  'Le texte change et un fichier s''ajoute');

select results_eq(
  $$ select raw_text, (select count(*)::int from public.files
       where capture_id = 'cccccccc-0000-4000-8000-000000000001')
     from public.captures where id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('Kana du soir'::text, 2) $$,
  'Le récit a son texte et deux fichiers');

select throws_ok(
  $$ select public.update_capture('cccccccc-0000-4000-8000-000000000001', 'Kana du soir',
       (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'name', 'p' || n || '.jpg',
          'kind', 'image')) from generate_series(1, 9) as n)) $$,
  '23514', null, 'Dix fichiers au plus par récit');

select throws_ok(
  $$ update public.files set entry_id = null where id = 'ffffffff-0000-4000-8000-000000000001' $$,
  '42501', null, 'Un fichier ne change pas de fiche à la main');

-- Filed by hand: the files follow the session, and come back when undone -------------------------

select lives_ok(
  $$ select public.update_capture('cccccccc-0000-4000-8000-000000000001', '', '[]') $$,
  'Le texte peut redevenir vide : le récit a ses fichiers');

select lives_ok(
  $$ select public.file_capture_as_session('cccccccc-0000-4000-8000-000000000001',
       'aaaaaaaa-0000-4000-8000-000000000001', '2026-12-29') $$,
  'Le récit de photos est rangé à la main');

do $$
begin
  perform set_config('test.session', (select session_entry_id::text from public.captures
    where id = 'cccccccc-0000-4000-8000-000000000001'), true);
end
$$;

select results_eq(
  $$ select e.content is null, e.content_text from public.entries as e
     where e.id = current_setting('test.session')::uuid $$,
  $$ values (true, ''::text) $$,
  'La séance d''un récit de photos n''a pas de texte');

select results_eq(
  $$ select count(*)::int from public.files
     where capture_id = 'cccccccc-0000-4000-8000-000000000001'
       and entry_id = current_setting('test.session')::uuid $$,
  $$ values (2) $$,
  'Ses fichiers sont ceux de sa séance');

select throws_ok(
  $$ select private.move_capture_files('cccccccc-0000-4000-8000-000000000001',
       'aaaaaaaa-0000-4000-8000-000000000011') $$,
  '42501', null, 'Les fichiers d''un récit ne vont qu''à sa séance');

select lives_ok(
  $$ select public.unfile_capture('cccccccc-0000-4000-8000-000000000001') $$,
  'Le rangement est annulé');

select results_eq(
  $$ select c.status, (select count(*)::int from public.files as f
       where f.capture_id = c.id and f.entry_id is null)
     from public.captures as c where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('new'::text, 2) $$,
  'Les fichiers reviennent au récit, qui attend dans « À ranger »');

select is(
  (select count(*)::int from public.entries where id = current_setting('test.session')::uuid),
  0, 'La séance est partie, sans ses fichiers');

select is(
  (select count(*)::int from public.storage_cleanup),
  0, 'Rien n''est à effacer du stockage');

-- Filed by the AI: the same -------------------------------------------------------------------

select lives_ok(
  $$ select public.file_capture_with_ai('cccccccc-0000-4000-8000-000000000001', '',
       jsonb_build_object('space_id', 'aaaaaaaa-0000-4000-8000-000000000001', 'date', '2026-12-29',
         'content', '{"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Page de kana : あ à こ."}]}]}'::jsonb,
         'content_text', 'Page de kana : あ à こ.')) $$,
  'Le Bibliothécaire range le récit de photos');

select results_eq(
  $$ select e.content_text, (select count(*)::int from public.files as f
       where f.capture_id = c.id and f.entry_id = e.id)
     from public.captures as c join public.entries as e on e.id = c.session_entry_id
     where c.id = 'cccccccc-0000-4000-8000-000000000001' $$,
  $$ values ('Page de kana : あ à こ.'::text, 2) $$,
  'Sa séance dit ce que montre la photo et garde les fichiers');

select lives_ok(
  $$ select public.unfile_capture('cccccccc-0000-4000-8000-000000000001') $$,
  'Annuler le rangement par l''IA');

select is(
  (select count(*)::int from public.files
   where capture_id = 'cccccccc-0000-4000-8000-000000000001' and entry_id is null),
  2, 'Les fichiers reviennent encore au récit');

-- Another account -------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::int from public.files), 0, 'Un autre compte ne voit pas ces fichiers');

select throws_ok(
  $$ select public.update_capture('cccccccc-0000-4000-8000-000000000001', 'À moi', '[]') $$,
  'P0002', null, 'Ni ne change ce récit');

-- A backup of a capture of photos only comes back ------------------------------------------------

select lives_ok(
  $$ select public.import_backup('add', jsonb_build_object(
       'files', jsonb_build_array(jsonb_build_object(
         'id', 'ffffffff-0000-4000-8000-0000000000b1',
         'owner_id', '22222222-2222-4222-8222-222222222222',
         'capture_id', 'cccccccc-0000-4000-8000-0000000000b1', 'entry_id', null, 'bucket', 'files',
         'path', '22222222-2222-4222-8222-222222222222/ffffffff-0000-4000-8000-0000000000b1',
         'name', 'photo.jpg', 'kind', 'image', 'extract_status', 'skipped',
         'created_at', '2026-12-29T10:00:00Z', 'updated_at', '2026-12-29T10:00:00Z')),
       'captures', jsonb_build_array(jsonb_build_object(
         'id', 'cccccccc-0000-4000-8000-0000000000b1',
         'owner_id', '22222222-2222-4222-8222-222222222222', 'raw_text', '', 'status', 'new',
         'mode', 'manual', 'origin', 'app', 'created_at', '2026-12-29T10:00:00Z',
         'updated_at', '2026-12-29T10:00:00Z')))) $$,
  'Une sauvegarde rend un récit de photos');

select results_eq(
  $$ select c.raw_text, f.name from public.captures as c
     join public.files as f on f.capture_id = c.id $$,
  $$ values (''::text, 'photo.jpg'::text) $$,
  'Avec sa photo');

-- Thrown away, a capture takes its files ---------------------------------------------------------

select lives_ok(
  $$ update public.captures set status = 'discarded'
     where id = 'cccccccc-0000-4000-8000-0000000000b1' $$,
  'Jeter un récit de photos');

select is(
  (select count(*)::int from public.files
   where capture_id = 'cccccccc-0000-4000-8000-0000000000b1'),
  0, 'Ses fichiers partent avec lui');

select is(
  (select count(*)::int from public.storage_cleanup
   where path = '22222222-2222-4222-8222-222222222222/ffffffff-0000-4000-8000-0000000000b1'),
  1, 'Leur contenu stocké est à supprimer');

select * from finish();
rollback;
