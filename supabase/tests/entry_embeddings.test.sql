-- Step 11, lot 1: the meaning prints of the entries. The entries to read again (missing, changed,
-- another model), the closest entries to a print, and each account alone with its own.
-- Run with `npm run db:test`.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

-- A print of 768 numbers pointing at `axis` (1, 2 or 3), leaning towards `lean` by `weight`.
create function pg_temp.print(axis integer, lean integer default 1, weight real default 0)
returns extensions.vector
language sql
as $$
  select array(
    select case when i = axis then 1 when i = lean then weight else 0 end::real
    from generate_series(1, 768) as i
  )::extensions.vector;
$$;

insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'a@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'b@example.test');

set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-4111-8111-111111111111", "role": "authenticated"}';

insert into public.spaces (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'UE5'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'Guitare');
insert into public.entry_types (id, name) values
  ('aaaaaaaa-0000-4000-8000-000000000010', 'Notion'),
  ('aaaaaaaa-0000-4000-8000-000000000020', 'Morceau');
insert into public.entries (id, type_id, title, fields, content_text, updated_at) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000010', 'Spring Arm',
    '{"moteur": "Unreal 5", "lien": "bbbbbbbb-0000-4000-8000-000000000099", "tags": ["caméra", 3, {"x": 1}], "_sources": {"moteur": "IA"}}',
    'Le bras qui tient la caméra derrière le personnage.', now() - interval '3 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000020', 'Wonderwall',
    '{}', 'Capo 2.', now() - interval '2 minutes'),
  ('aaaaaaaa-0000-4000-8000-000000000013', 'aaaaaaaa-0000-4000-8000-000000000010', 'Jetée',
    '{}', 'À la corbeille.', now() - interval '1 minute');
insert into public.entry_spaces (entry_id, space_id) values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'aaaaaaaa-0000-4000-8000-000000000002');
update public.entries set deleted_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000013';

select results_eq(
  $$ select title, body from public.entries_to_embed('gemini-embedding-2') $$,
  $$ values
    ('Wonderwall'::text, E'Morceau\nCapo 2.'::text),
    ('Spring Arm'::text,
      E'Notion\nmoteur : Unreal 5\ntags : caméra, 3\nLe bras qui tient la caméra derrière le personnage.'::text) $$,
  'Les fiches sans empreinte, la plus récente d’abord : type, champs (sans liens ni sources), contenu');
select is(
  (select text_hash from public.entries_to_embed('gemini-embedding-2') where title = 'Wonderwall'),
  md5(E'Wonderwall\nMorceau\nCapo 2.'),
  'L’empreinte se garde avec le hash de son titre et de son texte');

insert into public.entry_embeddings (entry_id, model, text_hash, embedding)
select entry_id, 'gemini-embedding-2', text_hash,
  case title when 'Spring Arm' then pg_temp.print(1) else pg_temp.print(2) end
from public.entries_to_embed('gemini-embedding-2');
insert into public.entry_embeddings (entry_id, model, text_hash, embedding) values
  ('aaaaaaaa-0000-4000-8000-000000000013', 'gemini-embedding-2', md5('x'), pg_temp.print(1, 2, 0.1));

select is_empty(
  $$ select * from public.entries_to_embed('gemini-embedding-2') $$,
  'Une fiche dont l’empreinte est à jour n’est pas relue');
select results_eq(
  $$ select title from public.entries_to_embed('gemini-embedding-3') $$,
  $$ values ('Wonderwall'::text), ('Spring Arm'::text) $$,
  'Avec un autre modèle, toutes les fiches sont relues');

update public.entries set content_text = 'Capo 2, puis 4.'
  where id = 'aaaaaaaa-0000-4000-8000-000000000012';
select results_eq(
  $$ select title from public.entries_to_embed('gemini-embedding-2') $$,
  $$ values ('Wonderwall'::text) $$,
  'Une fiche changée est relue');

-- The things to know of a skill are part of its text.
insert into public.entries (id, type_id, title, fields, content_text) values
  ('aaaaaaaa-0000-4000-8000-000000000014',
    (select id from public.entry_types where system_kind = 'skill'), 'Katakana', '{}', '');
insert into public.skill_items (skill_id, label, position) values
  ('aaaaaaaa-0000-4000-8000-000000000014', 'Les sons doubles', 2),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'Les voyelles', 1);
select is(
  (select body from public.entries_to_embed('gemini-embedding-2') where title = 'Katakana'),
  (select name from public.entry_types where system_kind = 'skill') || E'\nLes voyelles\nLes sons doubles',
  'Les choses à savoir d’une compétence font partie de son texte');

select results_eq(
  $$ select title, round(similarity::numeric, 2)
     from public.search_meaning(pg_temp.print(1, 2, 0.5), 'gemini-embedding-2') $$,
  $$ values ('Spring Arm'::text, 0.89::numeric), ('Wonderwall'::text, 0.45::numeric) $$,
  'Les fiches les plus proches d’abord, sans la corbeille');
select results_eq(
  $$ select title, space_ids, excerpt
     from public.search_meaning(pg_temp.print(1), 'gemini-embedding-2',
       p_space_id => 'aaaaaaaa-0000-4000-8000-000000000001') $$,
  $$ values ('Spring Arm'::text, array['aaaaaaaa-0000-4000-8000-000000000001'::uuid],
       'Le bras qui tient la caméra derrière le personnage.'::text) $$,
  'Filtrées par espace, avec leurs espaces et le début de leur contenu');
select results_eq(
  $$ select title from public.search_meaning(pg_temp.print(1), 'gemini-embedding-2',
       p_type_id => 'aaaaaaaa-0000-4000-8000-000000000020') $$,
  $$ values ('Wonderwall'::text) $$,
  'Filtrées par type');
select is_empty(
  $$ select * from public.search_meaning(pg_temp.print(1), 'gemini-embedding-3') $$,
  'Une empreinte d’un autre modèle ne se compare pas');

-- Account B sees nothing of A's, and cannot keep a print for one of A's entries.
set local request.jwt.claims = '{"sub": "22222222-2222-4222-8222-222222222222", "role": "authenticated"}';
select is_empty(
  $$ select * from public.search_meaning(pg_temp.print(1), 'gemini-embedding-2') $$,
  'Le compte B ne trouve pas les fiches de A');
select throws_ok(
  $$ insert into public.entry_embeddings (entry_id, model, text_hash, embedding)
     values ('aaaaaaaa-0000-4000-8000-000000000014', 'gemini-embedding-2', md5('y'),
       pg_temp.print(3)) $$,
  '23503', null, 'Le compte B ne garde pas d’empreinte pour une fiche de A');

reset role;
select ok(
  not has_function_privilege('anon', 'public.search_meaning(extensions.vector, text, uuid, uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.entries_to_embed(text, integer)', 'execute'),
  'Un visiteur sans compte ne peut rien chercher');

-- A deleted entry takes its print with it.
delete from public.entries where id = 'aaaaaaaa-0000-4000-8000-000000000011';
select is(
  (select count(*)::int from public.entry_embeddings
    where entry_id = 'aaaaaaaa-0000-4000-8000-000000000011'),
  0,
  'Une fiche supprimée pour de bon emporte son empreinte');

select * from finish();
rollback;
