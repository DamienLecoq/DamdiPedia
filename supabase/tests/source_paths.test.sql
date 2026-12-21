-- A path of skills built from a source (step 4, added lot): the descriptions of the lessons, the
-- resources of the things to know, the path the user kept. Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

create temporary table base on commit drop as
select public.create_space_with_types('{"name": "Japonais", "color": "teal"}'::jsonb) as space_id;
grant select on base to authenticated;

-- The descriptions of the lessons ------------------------------------------------------------------

create temporary table playlist on commit drop as
select public.import_playlist((select space_id from base), '{
  "id": "PLabcdefghij",
  "title": "Cours de japonais !",
  "videos": [
    {"video_id": "aaaaaaaaaa1", "title": "Leçon 1 : les hiragana", "position": 1,
     "content": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "あ い う え お"}]}]},
     "content_text": "あ い う え お"},
    {"video_id": "aaaaaaaaaa2", "title": "Leçon 2 : les katakana", "position": 2}
  ]
}'::jsonb) as result;
grant select on playlist to authenticated;

create temporary table lessons on commit drop as
select
  (select id from public.entries where title = 'Leçon 1 : les hiragana') as first,
  (select id from public.entries where title = 'Leçon 2 : les katakana') as second,
  (select (result ->> 'source_id')::uuid from playlist) as source;
grant select on lessons to authenticated;

select is(
  (select content_text from public.entries where id = (select first from lessons)),
  'あ い う え お', 'Une leçon garde la description de sa vidéo');

select public.import_playlist((select space_id from base), '{
  "id": "PLabcdefghij",
  "title": "Cours de japonais !",
  "videos": [
    {"video_id": "aaaaaaaaaa1", "title": "Leçon 1 : les hiragana", "position": 1,
     "content": {"type": "doc", "content": []}, "content_text": "autre"},
    {"video_id": "aaaaaaaaaa2", "title": "Leçon 2 : les katakana", "position": 2,
     "content": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "ア イ ウ"}]}]},
     "content_text": "ア イ ウ"}
  ]
}'::jsonb);

select is(
  (select string_agg(content_text, ' | ' order by title) from public.entries
   where id in ((select first from lessons), (select second from lessons))),
  'あ い う え お | ア イ ウ',
  'Importer de nouveau donne sa description à une leçon qui n''en avait pas, sans toucher aux autres');

-- The path kept ------------------------------------------------------------------------------------

-- A skill already there, with one thing to know; a file of the lesson with a page.
create temporary table existing on commit drop as
select public.create_entry(
  (select id from public.entry_types where system_kind = 'skill'),
  array[(select space_id from base)], 'Lecture', '{"level": 0}'::jsonb) as id;
grant select on existing to authenticated;
insert into public.skill_items (skill_id, label) values ((select id from existing), 'Lire あ');

insert into public.files (id, entry_id, bucket, path, name, kind) values (
  'ffffffff-0000-0000-0000-00000000000f', (select first from lessons), 'files',
  '11111111-1111-1111-1111-111111111111/ffffffff-0000-0000-0000-00000000000f', 'kana.pdf', 'pdf');

create temporary table path on commit drop as
select public.apply_source_path((select space_id from base), (select source from lessons), jsonb_build_array(
  jsonb_build_object('id', 'k1', 'existing_id', null, 'title', 'Kana', 'part_of', 'k2',
    'after', '[]'::jsonb, 'items', '[]'::jsonb),
  jsonb_build_object('id', 'k2', 'existing_id', null, 'title', 'Hiragana', 'part_of', 'k1',
    'after', '[]'::jsonb, 'items', jsonb_build_array(
      jsonb_build_object('label', 'La ligne あ', 'existing_item_id', null, 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', (select first from lessons), 'file_id', null, 'page', null),
        jsonb_build_object('entry_id', (select first from lessons),
          'file_id', 'ffffffff-0000-0000-0000-00000000000f', 'page', 3))),
      jsonb_build_object('label', 'Le tableau des kana', 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', (select first from lessons),
          'file_id', 'ffffffff-0000-0000-0000-00000000000f', 'page', 3))),
      jsonb_build_object('label', 'Les sons voisés', 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', '8d4f8c6e-0a6b-4f0e-9f53-2f1f9c1c0b7e', 'file_id', null,
          'page', null))),
      jsonb_build_object('label', ' ', 'resources', '[]'::jsonb))),
  jsonb_build_object('id', 'k3', 'existing_id', (select id from existing), 'title', 'ignoré',
    'part_of', null, 'after', '["k2"]'::jsonb, 'items', jsonb_build_array(
      -- The label of a thing to know already there: it gets the resource.
      jsonb_build_object('label', 'lire あ ', 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', (select second from lessons), 'file_id', null, 'page', null))),
      jsonb_build_object('label', 'Lire un mot', 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', (select second from lessons), 'file_id', null, 'page', null))),
      -- Named by its id: the resource it has already is left out.
      jsonb_build_object('label', 'ignoré', 'existing_item_id',
        (select id from public.skill_items where label = 'Lire あ'), 'resources', jsonb_build_array(
        jsonb_build_object('entry_id', (select second from lessons), 'file_id', null, 'page', null),
        jsonb_build_object('entry_id', (select first from lessons),
          'file_id', 'ffffffff-0000-0000-0000-00000000000f', 'page', 3)))))
)) as result;
grant select on path to authenticated;

create function pg_temp.resources_of(p_label text) returns text[] language sql as $$
  select coalesce(array_agg(
    coalesce(e.title, '?') || coalesce(' / ' || f.name || ' p. ' || r.page, '') order by r.position),
    '{}'::text[])
  from public.skill_items as i
  join public.skill_item_resources as r on r.item_id = i.id
  left join public.entries as e on e.id = r.entry_id
  left join public.files as f on f.id = r.file_id
  where i.label = p_label
$$;

select is(
  (select (result ->> 'created') || '/' || (result ->> 'items') || '/' || (result ->> 'resources')
     || '/' || jsonb_array_length(result -> 'skill_ids') from path),
  '2/4/6/3',
  'Deux compétences créées, quatre choses à savoir, six ressources, trois compétences touchées');

select is(
  (select array_agg(e.title order by e.created_at) from public.entries as e
   where e.id in (select jsonb_array_elements_text(result -> 'skill_ids')::uuid from path)),
  array['Lecture', 'Kana', 'Hiragana'], 'Une compétence déjà là garde son titre');

select is(
  (select array_agg(label order by position) from public.skill_items
   where skill_id = (select id from public.entries where title = 'Hiragana')),
  array['La ligne あ', 'Le tableau des kana', 'Les sons voisés'],
  'Les choses à savoir gardent leur ordre, une chose vide est laissée de côté');

select is(
  pg_temp.resources_of('La ligne あ'),
  array['Leçon 1 : les hiragana', 'Leçon 1 : les hiragana / kana.pdf p. 3'],
  'Une chose à savoir renvoie à la leçon qui l''enseigne et à une page d''un fichier, dans l''ordre');

select is(pg_temp.resources_of('Les sons voisés'), '{}'::text[],
  'Une ressource qui n''existe pas est laissée de côté');

select is(
  (select array_agg(label order by position) from public.skill_items
   where skill_id = (select id from existing)),
  array['Lire あ', 'Lire un mot'],
  'Une compétence déjà là reçoit les nouvelles choses à savoir, sans doublon');

select is(
  pg_temp.resources_of('Lire あ'),
  array['Leçon 2 : les katakana', 'Leçon 1 : les hiragana / kana.pdf p. 3'],
  'Une chose à savoir déjà là reçoit les nouvelles ressources, chacune une fois');

select is(
  (select count(*)::integer from public.relations
   where from_id = (select source from lessons) and kind = 'related_to'),
  2, 'Les nouvelles compétences sont liées à la source');

select is(
  (select count(*)::integer from public.relations as r
   join public.entries as a on a.id = r.from_id
   join public.entries as b on b.id = r.to_id
   where r.kind = 'part_of' and a.title in ('Kana', 'Hiragana') and b.title in ('Kana', 'Hiragana')),
  1, 'Une partie qui ferait une boucle est laissée de côté');

select is(
  (select count(*)::integer from public.relations as r
   where r.kind = 'prerequisite_of'
     and r.from_id = (select id from public.entries where title = 'Hiragana')
     and r.to_id = (select id from existing)),
  1, 'Les prérequis relient aussi une compétence déjà là');

-- A lesson or a file deleted for good leaves its things to know, without the resource.
reset role;
delete from public.entries where id = (select second from lessons);
delete from public.files where id = 'ffffffff-0000-0000-0000-00000000000f';
set local role authenticated;

select is(pg_temp.resources_of('Lire un mot'), '{}'::text[],
  'Une leçon supprimée pour de bon laisse la chose à savoir, sans cette ressource');

select is(pg_temp.resources_of('La ligne あ'), array['Leçon 1 : les hiragana'],
  'Un fichier supprimé pour de bon retire ses pages des ressources');

select throws_ok(
  $$select public.apply_source_path((select space_id from base), (select first from lessons), '{}'::jsonb)$$,
  '22023', 'The skills are a list', 'Les compétences sont une liste');

-- Another account ---------------------------------------------------------------------------------

set local request.jwt.claims = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

select throws_ok(
  $$select public.apply_source_path((select space_id from base), (select source from lessons), '[]'::jsonb)$$,
  'P0002', 'Space not found', 'Un autre compte ne construit rien dans cet espace');

select is((select count(*)::integer from public.skill_item_resources), 0,
  'Un autre compte ne voit pas les ressources');

select * from finish();
rollback;
