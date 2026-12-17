-- Sources (step 4 lot 3): PowerPoint files in the bucket, a YouTube playlist imported as a Source
-- and its lessons, the next lesson to watch. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

select ok(
  (select 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
     = any (allowed_mime_types) from storage.buckets where id = 'files'),
  'Le bucket des fichiers accepte les PowerPoint');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

create temporary table base on commit drop as
select public.create_space_with_types('{"name": "Japonais", "color": "teal"}'::jsonb) as space_id;
grant select on base to authenticated;

-- A first import ---------------------------------------------------------------------------------

create temporary table first_import on commit drop as
select public.import_playlist((select space_id from base), '{
  "id": "PLabcdefghij",
  "title": "Cours de japonais !",
  "videos": [
    {"video_id": "aaaaaaaaaa1", "title": "Leçon 1 : les hiragana", "position": 1},
    {"video_id": "aaaaaaaaaa2", "title": "Leçon 2 : les katakana", "position": 2},
    {"video_id": "bad", "title": "Pas une vidéo", "position": 3},
    {"video_id": "aaaaaaaaaa3", "title": "Leçon 3 : les particules", "position": 4}
  ]
}'::jsonb) as result;
grant select on first_import to authenticated;

select is(
  (select (result ->> 'added')::integer || '/' || (result ->> 'kept')::integer from first_import),
  '3/0', 'Chaque vidéo devient une leçon, une adresse invalide est ignorée');

select is(
  (select title || ' ' || (fields ->> 'source_kind') || ' ' || (fields ->> 'url')
   from public.entries where id = (select (result ->> 'source_id')::uuid from first_import)),
  'Cours de japonais ! playlist https://www.youtube.com/playlist?list=PLabcdefghij',
  'La playlist devient une Source, avec son adresse');

select is(
  (select name || ' ' || icon from public.entry_types
   where id = (select (result ->> 'type_id')::uuid from first_import)),
  'Leçon vidéo tv', 'Le type « Leçon vidéo » est créé');

select is(
  (select count(*)::integer from public.relations as r
   where r.to_id = (select (result ->> 'source_id')::uuid from first_import) and r.kind = 'part_of'),
  3, 'Chaque leçon fait partie de la playlist');

select is(
  (select fields from public.entries where title = 'Leçon 3 : les particules'),
  '{"video": "https://www.youtube.com/watch?v=aaaaaaaaaa3", "ordre": 4, "vue": false}'::jsonb,
  'Une leçon garde sa vidéo, son rang et n''est pas vue');

select is(
  (select count(*)::integer from public.entry_spaces
   where space_id = (select space_id from base)
     and entry_id in (select id from public.entries where title like 'Leçon %')),
  3, 'Les leçons sont dans l''espace');

select is(
  (select layout || ' ' || (config -> 'sort' ->> 'key') || ' ' || (config ->> 'cover') from public.views
   where space_id = (select space_id from base)
     and type_id = (select (result ->> 'type_id')::uuid from first_import)),
  'gallery ordre video', 'Une galerie montre les leçons dans l''ordre');

-- The next lesson --------------------------------------------------------------------------------

select is(
  (select lesson_title || ' / ' || remaining from public.next_lessons()),
  'Leçon 1 : les hiragana / 3', 'La prochaine leçon est la première non vue');

select is(
  (select array_length(space_ids, 1) from public.next_lessons()), 1,
  'Elle donne l''espace de la playlist');

update public.entries set fields = fields || '{"vue": true}'::jsonb
where title = 'Leçon 1 : les hiragana';

select is(
  (select lesson_title || ' / ' || remaining from public.next_lessons()),
  'Leçon 2 : les katakana / 2', 'Une leçon vue laisse la place à la suivante');

-- Importing again --------------------------------------------------------------------------------

create temporary table second_import on commit drop as
select public.import_playlist((select space_id from base), '{
  "id": "PLabcdefghij",
  "title": "Cours de japonais !",
  "videos": [
    {"video_id": "aaaaaaaaa0z", "title": "Leçon 0 : avant de commencer", "position": 1},
    {"video_id": "aaaaaaaaaa1", "title": "Leçon 1 : les hiragana", "position": 2},
    {"video_id": "aaaaaaaaaa2", "title": "Leçon 2 : les katakana", "position": 3},
    {"video_id": "aaaaaaaaaa3", "title": "Leçon 3 : les particules", "position": 4}
  ]
}'::jsonb) as result;
grant select on second_import to authenticated;

select is(
  (select (result ->> 'added')::integer || '/' || (result ->> 'kept')::integer
     || ' ' || ((result ->> 'source_id') = (select result ->> 'source_id' from first_import))::text
   from second_import),
  '1/3 true', 'Importer de nouveau n''ajoute que les nouvelles vidéos, dans la même Source');

select is(
  (select (fields ->> 'ordre') || ' ' || (fields ->> 'vue') from public.entries
   where title = 'Leçon 1 : les hiragana'),
  '2 true', 'Une leçon déjà importée prend son nouveau rang et reste vue');

select is(
  (select count(*)::integer from public.views where space_id = (select space_id from base)
     and type_id = (select (result ->> 'type_id')::uuid from first_import)),
  1, 'La galerie n''est pas créée deux fois');

select is(
  (select lesson_title from public.next_lessons()), 'Leçon 0 : avant de commencer',
  'La nouvelle première vidéo devient la prochaine leçon');

select throws_ok(
  $$select public.import_playlist((select space_id from base), '{"id": "x", "videos": []}'::jsonb)$$,
  '22023', 'Invalid playlist', 'Une playlist sans identifiant valide est refusée');

-- Another account --------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select is(
  (select count(*)::integer from public.next_lessons()), 0,
  'Un autre compte ne voit pas ces leçons');

select * from finish();
rollback;
