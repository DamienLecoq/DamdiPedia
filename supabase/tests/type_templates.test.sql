-- Step 6, lot 3: templates of entries (spec 10.1, 10.4). Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Cuisine');
insert into public.entry_types (id, name, fields, template) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Recette', '[]',
   '{"type": "doc", "content": [{"type": "configBlock", "attrs": {"kind": "steps",
     "config": {"title": "Préparation", "durations": true}, "data": {"steps": []}}},
     {"type": "paragraph"}]}'),
  ('aaaaaaaa-0000-4000-8000-000000000011', 'Astuce', '[]', null);

select throws_ok(
  $$ update public.entry_types set template = '[1, 2]'
     where id = 'aaaaaaaa-0000-4000-8000-000000000011' $$,
  '23514', null, 'Un modèle de fiche est un document');

select public.create_entry('aaaaaaaa-0000-4000-8000-000000000010',
  array['aaaaaaaa-0000-4000-8000-000000000001'::uuid], 'Crêpes');
select public.create_entry('aaaaaaaa-0000-4000-8000-000000000011',
  array['aaaaaaaa-0000-4000-8000-000000000001'::uuid], 'Sel');
select is(
  (select content -> 'content' -> 0 -> 'attrs' -> 'config' ->> 'title' from public.entries
   where title = 'Crêpes'),
  'Préparation',
  'Une nouvelle fiche part du modèle de son type');
select is(
  (select content from public.entries where title = 'Sel'),
  null,
  'Sans modèle, elle part vide');

-- The guided creation gives its new types their template.
select lives_ok(
  $$ select public.create_space_with_types(
       '{"name": "Sport"}',
       '[{"id": "aaaaaaaa-0000-4000-8000-000000000020", "name": "Séance type", "icon": null, "fields": [],
          "template": {"type": "doc", "content": [{"type": "configBlock", "attrs": {"kind": "table",
            "config": {"title": "Exercices", "columns": [{"id": "exercice", "label": "Exercice",
              "kind": "text", "unit": null}]}, "data": {"rows": []}}}]}},
         {"id": "aaaaaaaa-0000-4000-8000-000000000021", "name": "Lieu", "icon": null, "fields": []}]') $$,
  'La création guidée crée deux types');
select results_eq(
  $$ select name, template -> 'content' -> 0 -> 'attrs' ->> 'kind' from public.entry_types
     where id in ('aaaaaaaa-0000-4000-8000-000000000020', 'aaaaaaaa-0000-4000-8000-000000000021')
     order by name $$,
  $$ values ('Lieu', null::text), ('Séance type', 'table') $$,
  'Chacun avec son modèle, s’il en a un');

-- A capture filed by the Librarian: the captured text first, then the template's blocks.
insert into public.captures (id, raw_text) values ('aaaaaaaa-0000-4000-8000-000000000030',
  'Recette des crêpes de mamie.');
select public.file_capture_with_ai(
  'aaaaaaaa-0000-4000-8000-000000000030', 'Recette des crêpes de mamie.',
  '{"space_id": "aaaaaaaa-0000-4000-8000-000000000001", "date": "2026-12-23"}',
  '[{"id": "aaaaaaaa-0000-4000-8000-000000000031", "op": "create_entry", "reason": "Recette",
     "payload": {"type_id": "aaaaaaaa-0000-4000-8000-000000000010",
       "space_ids": ["aaaaaaaa-0000-4000-8000-000000000001"], "title": "Crêpes de mamie",
       "content": {"type": "doc", "content": [{"type": "paragraph", "content": [
         {"type": "text", "text": "De mamie."}]}]},
       "content_text": "De mamie."}}]');
select public.decide_proposals('aaaaaaaa-0000-4000-8000-000000000030',
  array['aaaaaaaa-0000-4000-8000-000000000031']::uuid[]);
select results_eq(
  $$ select jsonb_path_query_array(content, '$.content[*].type'), content_text
     from public.entries where title = 'Crêpes de mamie' $$,
  $$ values ('["paragraph", "configBlock", "paragraph"]'::jsonb, 'De mamie.') $$,
  'Une fiche rangée par l’IA garde son texte, puis les blocs du modèle');

select * from finish();
