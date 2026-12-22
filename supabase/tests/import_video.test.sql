-- Lot added to step 4: one YouTube video imported as a « Leçon vidéo ». Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(8);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'Japonais'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Révisions');

create temp table imported (n integer, answer jsonb) on commit drop;
insert into imported values (1, public.import_video('aaaaaaaa-0000-4000-8000-000000000001',
  '{"video_id": "jNQXAC9IVRw", "title": "  Me at the zoo ", "content": {"type": "doc", "content": []},
    "content_text": "Une description"}'::jsonb));

select is(
  (select jsonb_build_object('title', e.title, 'fields', e.fields, 'notes', e.content_text,
     'type', t.name, 'added', i.answer -> 'added')
   from imported as i join public.entries as e on e.id = (i.answer ->> 'entry_id')::uuid
   join public.entry_types as t on t.id = e.type_id where i.n = 1),
  '{"title": "Me at the zoo", "fields": {"video": "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    "vue": false}, "notes": "Une description", "type": "Leçon vidéo", "added": true}'::jsonb,
  'La vidéo devient une leçon vidéo, avec sa description en notes');
select is(
  (select count(*)::integer from public.views as v
   where v.space_id = 'aaaaaaaa-0000-4000-8000-000000000001' and v.layout = 'gallery'
     and v.name = 'Leçons vidéo'),
  1, 'L’espace gagne la galerie des leçons vidéo');

insert into imported values (2, public.import_video('aaaaaaaa-0000-4000-8000-000000000001',
  '{"video_id": "jNQXAC9IVRw", "title": "Autre titre"}'::jsonb));
select is(
  (select jsonb_build_array(b.answer -> 'added', a.answer -> 'entry_id' = b.answer -> 'entry_id')
   from imported as a, imported as b where a.n = 1 and b.n = 2),
  '[false, true]'::jsonb, 'La même vidéo n’est pas importée deux fois');

insert into imported values (3, public.import_video('aaaaaaaa-0000-4000-8000-000000000002',
  '{"video_id": "jNQXAC9IVRw", "title": "Me at the zoo"}'::jsonb));
select is(
  (select count(*)::integer from public.entry_spaces as s, imported as i
   where i.n = 1 and s.entry_id = (i.answer ->> 'entry_id')::uuid),
  2, 'Importée dans un autre espace, la leçon y est aussi');
select is(
  (select count(*)::integer from public.entries where type_id = (
     select type_id from public.entries where id = (
       select (answer ->> 'entry_id')::uuid from imported where n = 1))),
  1, 'Une seule fiche pour la vidéo');

select throws_ok($$ select public.import_video('aaaaaaaa-0000-4000-8000-000000000001',
  '{"video_id": "pas-un-id"}'::jsonb) $$, '22023', null, 'Un id de vidéo invalide est refusé');
select throws_ok($$ select public.import_video('aaaaaaaa-0000-4000-8000-000000000009',
  '{"video_id": "jNQXAC9IVRw"}'::jsonb) $$, 'P0002', null, 'Un espace absent est refusé');

set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select throws_ok($$ select public.import_video('aaaaaaaa-0000-4000-8000-000000000001',
  '{"video_id": "dQw4w9WgXcQ"}'::jsonb) $$, 'P0002', null, 'Pas dans l’espace d’un autre');

select * from finish();
rollback;
